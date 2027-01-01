import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  assessCodRisk,
  calculateLocalDeliveryEstimate,
  calculateOrderPricing,
  computeAverageRating,
  filterAndSortProducts,
  maskPhoneNumber,
  searchProductsBanglish,
  validateAndNormalizeBdPhone,
} from './src/shared/bd';
import {
  buildPublicZoneSummary,
  DEFAULT_STORE_SETTINGS,
  resolveDeliveryRate,
  sanitizeStoreSettings,
} from './src/shared/settings';
import type {
  ApiEnvelope,
  AvailabilityMode,
  CartItem,
  ContactInquiry,
  CouponItem,
  CourierProvider,
  DocEntry,
  IncompleteCheckoutRecord,
  OrderChannel,
  OrderRecord,
  OrderStatus,
  OverviewMetrics,
  PaymentMethod,
  Product,
  ProductReview,
  PublicOrderTrackingRecord,
  ReturnReason,
  SavedAddress,
  StockMovementReason,
  StockMovementRecord,
  StoreSettings,
  SupportTicket,
  UserAccount,
  VisualPreset,
} from './src/shared/types';
import {
  buildDeliveryQuote,
  dispatchSmsOtp,
  getIntegrationReadiness,
  getSecretStatusChecklist,
  isCourierConfigured,
  resolveInitialPaymentState,
} from './server/integrations';
import {
  HERO_BANNER_URL,
  SEED_CATEGORIES,
  SEED_COUPONS,
  SEED_HERO_SLIDES,
  SEED_INCOMPLETE,
  SEED_INQUIRIES,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_SETTLEMENTS,
  SEED_STOCK_MOVEMENTS,
  SEED_TICKETS,
  SEED_USERS,
  SEED_VIDEO_REELS,
} from './server/seed';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SNAPSHOT_FILE = path.join(DATA_DIR, 'store-snapshot.json');

const ALLOWED_PAYMENT_METHODS: PaymentMethod[] = ['cod', 'partial_cod', 'bkash', 'nagad', 'sslcommerz'];
const ALLOWED_ORDER_CHANNELS: OrderChannel[] = [
  'storefront',
  'landing_page',
  'pos_phone',
  'messenger',
  'whatsapp',
  'mobile_app',
];
const ALLOWED_COURIERS: CourierProvider[] = ['steadfast', 'pathao', 'redx', 'own_rider'];
const ALLOWED_TICKET_CATEGORIES: SupportTicket['category'][] = [
  'order',
  'delivery',
  'exchange',
  'refund',
  'general',
];
const ALLOWED_RETURN_REASONS: ReturnReason[] = [
  'size_mismatch',
  'customer_refused',
  'wrong_number',
  'damaged',
  'late_delivery',
  'fake_order',
];

interface StoreState {
  schemaVersion: number;
  products: Product[];
  orders: OrderRecord[];
  incomplete: IncompleteCheckoutRecord[];
  movements: StockMovementRecord[];
  settlements: typeof SEED_SETTLEMENTS;
  users: UserAccount[];
  tickets: SupportTicket[];
  inquiries: ContactInquiry[];
  coupons: CouponItem[];
  wishlists: Record<string, string[]>;
  sessions: Record<string, string>;
  adminSessions: Record<string, { role: 'admin'; createdAt: number }>;
  adminCredentialHash?: string;
  settings: StoreSettings;
  orderSeq: number;
  ticketSeq: number;
}

const CURRENT_SCHEMA_VERSION = 3;

function createInitialState(): StoreState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    products: structuredClone(SEED_PRODUCTS),
    orders: structuredClone(SEED_ORDERS),
    incomplete: structuredClone(SEED_INCOMPLETE),
    movements: structuredClone(SEED_STOCK_MOVEMENTS),
    settlements: structuredClone(SEED_SETTLEMENTS),
    users: structuredClone(SEED_USERS),
    tickets: structuredClone(SEED_TICKETS),
    inquiries: structuredClone(SEED_INQUIRIES),
    coupons: structuredClone(SEED_COUPONS),
    wishlists: {},
    sessions: {},
    adminSessions: {},
    settings: structuredClone(DEFAULT_STORE_SETTINGS),
    orderSeq: 1045,
    ticketSeq: 103,
  };
}

function loadState(): StoreState {
  const base = createInitialState();
  try {
    if (fs.existsSync(SNAPSHOT_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8')) as Partial<StoreState>;
      const migratedSettings = raw.settings
        ? sanitizeStoreSettings(raw.settings, base.settings)
        : base.settings;
      if (raw.schemaVersion !== CURRENT_SCHEMA_VERSION) {
        return {
          ...base,
          settings: migratedSettings,
          adminCredentialHash:
            typeof raw.adminCredentialHash === 'string' ? raw.adminCredentialHash : undefined,
        };
      }
      return {
        ...base,
        ...raw,
        products: Array.isArray(raw.products) && raw.products.length > 0 ? raw.products : base.products,
        orders: Array.isArray(raw.orders) ? raw.orders : base.orders,
        incomplete: Array.isArray(raw.incomplete) ? raw.incomplete : base.incomplete,
        movements: Array.isArray(raw.movements) ? raw.movements : base.movements,
        settlements: Array.isArray(raw.settlements) ? raw.settlements : base.settlements,
        users: Array.isArray(raw.users) ? raw.users : base.users,
        tickets: Array.isArray(raw.tickets) ? raw.tickets : base.tickets,
        inquiries: Array.isArray(raw.inquiries) ? raw.inquiries : base.inquiries,
        coupons: Array.isArray(raw.coupons) ? raw.coupons : base.coupons,
        wishlists: raw.wishlists && typeof raw.wishlists === 'object' ? raw.wishlists : {},
        sessions: raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
        adminSessions: raw.adminSessions && typeof raw.adminSessions === 'object' ? raw.adminSessions : {},
        settings: migratedSettings,
        orderSeq: typeof raw.orderSeq === 'number' ? raw.orderSeq : base.orderSeq,
        ticketSeq: typeof raw.ticketSeq === 'number' ? raw.ticketSeq : base.ticketSeq,
      };
    }
  } catch (err) {
    console.warn('Could not load store snapshot, starting from seed:', err);
  }
  return base;
}

const state: StoreState = loadState();
const idempotencyMap = new Map<string, OrderRecord>();
for (const order of state.orders) {
  idempotencyMap.set(order.idempotencyKey, order);
}

const pendingOtps = new Map<string, { code: string; expiresAt: number; attempts: number }>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(bucketKey: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getAdminAuthConfig() {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    return { configured: true, source: 'env' as const, needsSetup: false, envPasscode };
  }
  if (state.adminCredentialHash) {
    return { configured: true, source: 'setup' as const, needsSetup: false, envPasscode: '' };
  }
  return { configured: false, source: 'none' as const, needsSetup: true, envPasscode: '' };
}

function isValidAdminRequest(req: Request): boolean {
  const auth = String(req.headers.authorization ?? '');
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  if (!token) return false;
  const session = state.adminSessions[token];
  if (!session) return false;
  // 12-hour sliding TTL
  if (Date.now() - session.createdAt > 12 * 60 * 60 * 1000) {
    delete state.adminSessions[token];
    return false;
  }
  return true;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!isValidAdminRequest(req)) {
    return sendErr(res, 'ADMIN_UNAUTHORIZED', 'Admin sign-in required.', 401);
  }
  return next();
}

function persistState() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${SNAPSHOT_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, SNAPSHOT_FILE);
  } catch (err) {
    console.warn('Failed to persist store snapshot:', err);
  }
}

function sendOk<T>(
  res: Response,
  data: T,
  meta?: ApiEnvelope<T>['meta'],
  status = 200
) {
  const payload: ApiEnvelope<T> = { success: true, data, meta, error: null };
  return res.status(status).json(payload);
}

function sendErr(
  res: Response,
  code: string,
  message: string,
  status = 400,
  details?: unknown
) {
  const payload: ApiEnvelope<null> = {
    success: false,
    data: null,
    error: { code, message, details },
  };
  return res.status(status).json(payload);
}

function getAuthenticatedUser(req: Request): UserAccount | null {
  const auth = String(req.headers.authorization ?? '');
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const userId = state.sessions[token];
  if (!userId) return null;
  return state.users.find((u) => u.id === userId) ?? null;
}

function getWishlistOwnerKey(req: Request): string {
  const user = getAuthenticatedUser(req);
  if (user) return `user:${user.phone}`;
  const clientId = String(req.headers['x-client-id'] ?? req.query.clientId ?? '').trim();
  if (clientId && /^[a-zA-Z0-9_-]{6,64}$/.test(clientId)) return `client:${clientId}`;
  return 'client:guest-default';
}

function toPublicTracking(order: OrderRecord): PublicOrderTrackingRecord {
  return {
    id: order.id,
    orderNo: order.orderNo,
    customerName: order.customerName.split(' ')[0] ?? 'Customer',
    maskedPhone: maskPhoneNumber(order.phone),
    district: order.district,
    upazila: order.upazila,
    deliveryZone: order.deliveryZone,
    items: order.items.map((item) => ({
      variantId: item.variantId,
      titleEn: item.titleEn,
      titleBn: item.titleBn,
      variantLabel: item.variantLabel,
      qty: item.qty,
      unitPriceBdt: item.unitPriceBdt,
      comboDiscountBdt: item.comboDiscountBdt,
    })),
    totalBdt: order.totalBdt,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    courierProvider: order.courierProvider,
    consignmentId: order.consignmentId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function computeOverview(): OverviewMetrics {
  let grossRevenueBdt = 0;
  let cogsBdt = 0;
  let courierFeeBdt = 0;
  let rtoLossBdt = 0;
  let deliveredOrders = 0;
  let returnedOrders = 0;
  let pendingConfirmation = 0;

  const rtoMap = new Map<ReturnReason, { count: number; lossBdt: number }>();
  const channelMap = new Map<OrderChannel, { orders: number; revenueBdt: number }>();

  for (const order of state.orders) {
    const ch = channelMap.get(order.channel) ?? { orders: 0, revenueBdt: 0 };
    ch.orders += 1;
    ch.revenueBdt += order.status !== 'cancelled' ? order.totalBdt : 0;
    channelMap.set(order.channel, ch);

    if (order.status === 'pending' || order.status === 'no_answer' || order.status === 'hold') {
      pendingConfirmation += 1;
    }

    if (order.status === 'delivered' || order.status === 'partial_delivered') {
      deliveredOrders += 1;
      grossRevenueBdt += order.totalBdt;
      courierFeeBdt += order.deliveryFeeBdt;
      for (const item of order.items) cogsBdt += item.costPriceBdt * item.qty;
    } else if (order.status === 'returned') {
      returnedOrders += 1;
      const loss = order.rtoLossBdt ?? order.deliveryFeeBdt * 2;
      rtoLossBdt += loss;
      const reason = order.returnReason ?? 'customer_refused';
      const entry = rtoMap.get(reason) ?? { count: 0, lossBdt: 0 };
      entry.count += 1;
      entry.lossBdt += loss;
      rtoMap.set(reason, entry);
    } else if (order.status !== 'cancelled') {
      grossRevenueBdt += order.totalBdt;
      courierFeeBdt += order.deliveryFeeBdt;
      for (const item of order.items) cogsBdt += item.costPriceBdt * item.qty;
    }
  }

  const returnLabels: Record<ReturnReason, string> = {
    size_mismatch: 'Size Mismatch',
    customer_refused: 'Customer Refused',
    wrong_number: 'Wrong Number',
    damaged: 'Damaged in Transit',
    late_delivery: 'Late Delivery',
    fake_order: 'Fake Order',
  };

  return {
    grossRevenueBdt,
    cogsBdt,
    courierFeeBdt,
    rtoLossBdt,
    netProfitBdt: grossRevenueBdt - cogsBdt - courierFeeBdt - rtoLossBdt,
    totalOrders: state.orders.length,
    deliveredOrders,
    returnedOrders,
    pendingConfirmation,
    incompleteLeads: state.incomplete.filter((i) => !i.convertedOrderNo).length,
    openTickets: state.tickets.filter((t) => t.status !== 'resolved').length,
    totalCustomers: state.users.length,
    rtoByReason: Array.from(rtoMap.entries()).map(([reason, stats]) => ({
      reason,
      label: returnLabels[reason],
      count: stats.count,
      lossBdt: stats.lossBdt,
    })),
    channelBreakdown: Array.from(channelMap.entries()).map(([channel, stats]) => ({
      channel,
      orders: stats.orders,
      revenueBdt: stats.revenueBdt,
    })),
  };
}

function getCustomerHistory(phoneLocal: string): { delivered: number; returned: number } {
  let delivered = 0;
  let returned = 0;
  for (const order of state.orders) {
    if (order.phone === phoneLocal) {
      if (order.status === 'delivered' || order.status === 'partial_delivered') delivered += 1;
      if (order.status === 'returned') returned += 1;
    }
  }
  return { delivered, returned };
}

function loadEngineeringDocs(): DocEntry[] {
  const entries: DocEntry[] = [];
  const root = process.cwd();
  const docsDir = path.join(root, 'docs');
  if (fs.existsSync(docsDir)) {
    const files = fs
      .readdirSync(docsDir)
      .filter((f) => f.endsWith('.md'))
      .sort();
    for (const filename of files) {
      const content = fs.readFileSync(path.join(docsDir, filename), 'utf8');
      const firstLine = content.split('\n')[0] ?? filename;
      entries.push({
        id: filename,
        filename,
        title: firstLine.replace(/^#\s*/, ''),
        category: 'spec',
        content,
      });
    }
  }

  const infraFiles = [
    { rel: 'infra/docker-compose.yml', title: 'Docker Compose — Singapore VPS (PG19 + Meilisearch + cloudflared)' },
    { rel: 'infra/postgres.conf', title: 'PostgreSQL 18/19 TLS 1.3 & io_uring Tuning' },
    { rel: 'infra/wrangler.api.example.jsonc', title: 'Cloudflare Worker API Binding Blueprint (2026)' },
    { rel: 'infra/scripts/backup-to-r2.sh', title: 'Automated Encrypted Backup → R2_PRIVATE' },
    { rel: 'infra/scripts/restore-from-r2.sh', title: 'Verified Restore Drill Script' },
  ];
  for (const item of infraFiles) {
    const full = path.join(root, item.rel);
    if (fs.existsSync(full)) {
      entries.push({
        id: item.rel,
        filename: item.rel,
        title: item.title,
        category: 'infra',
        content: '```\n' + fs.readFileSync(full, 'utf8') + '\n```',
      });
    }
  }
  return entries;
}

function createOrderAtomic(params: {
  idempotencyKey: string;
  channel: OrderChannel;
  customerName: string;
  phoneRaw: string;
  district: string;
  upazila: string;
  address: string;
  paymentMethod: PaymentMethod;
  couponCode?: string;
  items: CartItem[];
  actorLabel: string;
}): { ok: true; order: OrderRecord; replayed: boolean } | { ok: false; code: string; message: string; status: number } {
  const existing = idempotencyMap.get(params.idempotencyKey);
  if (existing) return { ok: true, order: existing, replayed: true };

  const name = params.customerName.trim().slice(0, 120);
  const address = params.address.trim().slice(0, 320);
  const district = params.district.trim().slice(0, 80);
  const upazila = params.upazila.trim().slice(0, 80);
  if (name.length < 2) {
    return { ok: false, code: 'INVALID_NAME', message: 'Please enter the customer full name.', status: 400 };
  }
  if (address.length < 5) {
    return { ok: false, code: 'INVALID_ADDRESS', message: 'Please enter a complete delivery address.', status: 400 };
  }

  const phone = validateAndNormalizeBdPhone(params.phoneRaw);
  if (!phone.valid) {
    return {
      ok: false,
      code: 'INVALID_BD_PHONE',
      message: 'Enter a valid 11-digit Bangladesh mobile number (013–019).',
      status: 400,
    };
  }

  if (!Array.isArray(params.items) || params.items.length === 0 || params.items.length > 50) {
    return { ok: false, code: 'EMPTY_CART', message: 'Cart cannot be empty.', status: 400 };
  }

  const sortedItems = [...params.items].sort((a, b) => String(a.variantId).localeCompare(String(b.variantId)));
  const verifiedItems: CartItem[] = [];

  for (const reqItem of sortedItems) {
    if (!Number.isInteger(reqItem.qty) || reqItem.qty <= 0 || reqItem.qty > 100) {
      return { ok: false, code: 'INVALID_QTY', message: 'Invalid item quantity.', status: 400 };
    }
    const product = state.products.find((p) => p.id === reqItem.productId);
    const variant = product?.variants.find((v) => v.id === reqItem.variantId);
    if (!product || !variant) {
      return { ok: false, code: 'VARIANT_NOT_FOUND', message: 'Selected product variant does not exist.', status: 404 };
    }
    if (variant.stockQty < reqItem.qty) {
      return {
        ok: false,
        code: 'INSUFFICIENT_STOCK',
        message: `Only ${variant.stockQty} left for ${product.titleEn} (${variant.label}).`,
        status: 409,
      };
    }

    const tier = reqItem.comboTierId
      ? product.comboTiers.find((t) => t.id === reqItem.comboTierId && reqItem.qty >= t.qty)
      : undefined;

    verifiedItems.push({
      productId: product.id,
      productSlug: product.slug,
      titleEn: product.titleEn,
      titleBn: product.titleBn,
      variantId: variant.id,
      variantLabel: variant.label,
      imageUrl: product.imageUrl,
      visualPreset: product.visualPreset,
      unitPriceBdt: variant.priceBdt,
      costPriceBdt: variant.costPriceBdt,
      qty: reqItem.qty,
      weightGrams: variant.weightGrams,
      availability: product.availability,
      freeDelivery: Boolean(product.freeDelivery || tier?.freeDelivery),
      comboTierId: tier?.id,
      comboDiscountBdt: tier?.discountBdt ?? 0,
    });
  }

  const resolvedRate = resolveDeliveryRate({
    district,
    weightKg: Math.max(0.1, verifiedItems.reduce((sum, i) => sum + i.weightGrams * i.qty, 0) / 1000),
    subtotalBdt: verifiedItems.reduce((sum, i) => sum + i.unitPriceBdt * i.qty, 0),
    freeDeliveryFlag: verifiedItems.some((i) => i.freeDelivery),
    settings: state.settings,
  });
  const zone = resolvedRate.zone;
  const rawSubtotal = verifiedItems.reduce((sum, i) => sum + i.unitPriceBdt * i.qty, 0);
  const payCfg = state.settings.payments;

  if (payCfg.minOrderBdt > 0 && rawSubtotal < payCfg.minOrderBdt) {
    return {
      ok: false,
      code: 'BELOW_MIN_ORDER',
      message: `Minimum order amount is ৳${payCfg.minOrderBdt.toLocaleString()}.`,
      status: 400,
    };
  }

  const history = getCustomerHistory(phone.local);
  const baseRisk = assessCodRisk({
    phoneLocal: phone.local,
    pastDeliveredCount: history.delivered,
    pastReturnedCount: history.returned,
    orderTotalBdt: rawSubtotal,
  });
  const risk = payCfg.codRiskCheckEnabled
    ? {
        ...baseRisk,
        requirePartialAdvance:
          baseRisk.requirePartialAdvance ||
          (payCfg.riskAutoPartialAboveBdt > 0 && rawSubtotal >= payCfg.riskAutoPartialAboveBdt) ||
          (history.delivered + history.returned >= 2 &&
            baseRisk.courierSuccessRatePct < payCfg.riskSuccessRateThresholdPct),
      }
    : { ...baseRisk, requirePartialAdvance: false };

  const safeMethod: PaymentMethod = ALLOWED_PAYMENT_METHODS.includes(params.paymentMethod)
    ? params.paymentMethod
    : 'cod';

  const methodAllowedMap: Record<PaymentMethod, boolean> = {
    cod: payCfg.codEnabled,
    partial_cod: payCfg.partialCodEnabled,
    bkash: payCfg.bkashEnabled,
    nagad: payCfg.nagadEnabled,
    sslcommerz: payCfg.sslcommerzEnabled,
  };
  if (!methodAllowedMap[safeMethod]) {
    return {
      ok: false,
      code: 'PAYMENT_METHOD_DISABLED',
      message: `${safeMethod.toUpperCase()} payment is currently disabled by store settings.`,
      status: 400,
    };
  }
  if (safeMethod === 'cod' && !resolvedRate.codAvailable) {
    return {
      ok: false,
      code: 'COD_UNAVAILABLE_ZONE',
      message: `Cash on Delivery is unavailable for ${district}. Please choose a prepaid payment method.`,
      status: 400,
    };
  }
  if (safeMethod === 'cod' && payCfg.maxCodOrderBdt > 0 && rawSubtotal > payCfg.maxCodOrderBdt) {
    return {
      ok: false,
      code: 'MAX_COD_EXCEEDED',
      message: `COD orders are limited to ৳${payCfg.maxCodOrderBdt.toLocaleString()}. Please use bKash, Nagad, SSLCommerz, or Partial COD.`,
      status: 400,
    };
  }

  const effectivePaymentMethod: PaymentMethod =
    risk.requirePartialAdvance && safeMethod === 'cod' && payCfg.partialCodEnabled
      ? 'partial_cod'
      : safeMethod;

  const pricing = calculateOrderPricing({
    items: verifiedItems,
    zone,
    district,
    paymentMethod: effectivePaymentMethod,
    couponCode: params.couponCode,
    requirePartialAdvance: risk.requirePartialAdvance,
    dynamicCoupons: state.coupons,
    settings: state.settings,
  });

  const initialPayment = resolveInitialPaymentState(effectivePaymentMethod);
  const orderNo = `FSM-2026-${state.orderSeq++}`;
  const now = new Date().toISOString();

  for (const item of verifiedItems) {
    const product = state.products.find((p) => p.id === item.productId)!;
    const variant = product.variants.find((v) => v.id === item.variantId)!;
    variant.stockQty -= item.qty;
    product.soldCount += item.qty;
    state.movements.unshift({
      id: `sm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      productId: product.id,
      productTitle: product.titleEn,
      variantId: variant.id,
      variantSku: variant.sku,
      deltaQty: -item.qty,
      balanceAfter: variant.stockQty,
      reason: params.channel === 'pos_phone' || params.channel === 'messenger' ? 'pos_sale' : 'online_sale',
      refOrderNo: orderNo,
      actor: params.actorLabel,
      note: 'Stock reserved at order creation',
      createdAt: now,
    });
  }

  const order: OrderRecord = {
    id: `ord-${Date.now()}`,
    orderNo,
    idempotencyKey: params.idempotencyKey,
    channel: ALLOWED_ORDER_CHANNELS.includes(params.channel) ? params.channel : 'storefront',
    customerName: name,
    phone: phone.local,
    phoneE164: phone.e164,
    district,
    upazila,
    address,
    deliveryZone: zone,
    items: verifiedItems,
    subtotalBdt: pricing.subtotalBdt,
    comboDiscountBdt: pricing.comboDiscountBdt,
    couponDiscountBdt: pricing.couponDiscountBdt,
    prepaidDiscountBdt: pricing.prepaidDiscountBdt,
    deliveryFeeBdt: pricing.deliveryFeeBdt,
    totalBdt: pricing.totalBdt,
    advanceRequiredBdt: pricing.advanceRequiredBdt,
    paymentMethod: effectivePaymentMethod,
    paymentStatus: initialPayment.paymentStatus,
    paymentGatewayNote: initialPayment.gatewayNote,
    status: 'pending',
    riskScore: risk.score,
    riskLevel: risk.level,
    courierSuccessRatePct: risk.courierSuccessRatePct,
    callLogs: [],
    createdAt: now,
    updatedAt: now,
  };

  state.orders.unshift(order);
  idempotencyMap.set(params.idempotencyKey, order);

  for (const lead of state.incomplete) {
    if (lead.phone === phone.local && !lead.convertedOrderNo) {
      lead.convertedOrderNo = orderNo;
      lead.updatedAt = now;
    }
  }

  persistState();
  return { ok: true, order, replayed: false };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Baseline security response headers (no X-Frame-Options so preview iframe continues working).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.get('/api/v1/readyz', (_req: Request, res: Response) => {
    return sendOk(res, {
      status: 'ready',
      catalogCount: state.products.length,
      ordersCount: state.orders.length,
      persistence: process.env.DATABASE_URL ? 'postgres-configured' : 'local-json-sandbox',
      integrations: getIntegrationReadiness(),
    });
  });

  app.get('/api/v1/settings/public', (_req: Request, res: Response) => {
    return sendOk(res, {
      settings: state.settings,
      zoneSummary: buildPublicZoneSummary(state.settings),
      integrations: getIntegrationReadiness(),
    });
  });

  app.get('/api/v1/storefront/bootstrap', (_req: Request, res: Response) => {
    const start = performance.now();
    return sendOk(
      res,
      {
        heroBannerUrl: HERO_BANNER_URL,
        heroSlides: SEED_HERO_SLIDES,
        videoReels: SEED_VIDEO_REELS,
        categories: SEED_CATEGORIES,
        products: state.products,
        deliveryZones: buildPublicZoneSummary(state.settings),
        settings: state.settings,
        coupons: state.coupons.filter((c) => c.active),
        featuredFunnelSlug: 'royal-cotton-panjabi',
      },
      {
        total: state.products.length,
        latencyMs: Math.round((performance.now() - start) * 100) / 100,
      }
    );
  });

  app.get('/api/v1/products', (req: Request, res: Response) => {
    const start = performance.now();
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const subcategory = typeof req.query.subcategory === 'string' ? req.query.subcategory : undefined;
    const brand = typeof req.query.brand === 'string' ? req.query.brand : undefined;
    const availability = typeof req.query.availability === 'string'
      ? (req.query.availability as AvailabilityMode | 'all')
      : undefined;
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const inStockOnly = req.query.inStock === 'true';
    const flashSaleOnly = req.query.flashSale === 'true';
    const freeDeliveryOnly = req.query.freeDelivery === 'true';
    const sort = typeof req.query.sort === 'string'
      ? (req.query.sort as 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest')
      : 'popular';
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = Math.min(48, Math.max(1, Number(req.query.limit ?? 16) || 16));

    const filtered = filterAndSortProducts(state.products, {
      q,
      category,
      subcategory,
      minPrice,
      maxPrice,
      brand,
      availability,
      inStockOnly,
      flashSaleOnly,
      freeDeliveryOnly,
      sort,
    });

    const sliceStart = (page - 1) * limit;
    const paged = filtered.slice(sliceStart, sliceStart + limit);

    return sendOk(res, paged, {
      total: filtered.length,
      page,
      limit,
      hasMore: sliceStart + limit < filtered.length,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    });
  });

  app.get('/api/v1/search', (req: Request, res: Response) => {
    const start = performance.now();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    let results = searchProductsBanglish(state.products, q);
    if (category && category !== 'all') {
      results = results.filter((p) => p.categorySlug === category);
    }
    return sendOk(res, results, {
      total: results.length,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    });
  });

  // Style/keyword hint visual search helper
  app.post('/api/v1/search/image', (req: Request, res: Response) => {
    const filename = String(req.body?.filename ?? '').toLowerCase().slice(0, 120);
    const hint = String(req.body?.hint ?? '').toLowerCase().slice(0, 120);
    const combined = `${filename} ${hint}`.trim();

    let matches: Product[] = [];
    if (combined) {
      matches = searchProductsBanglish(state.products, combined);
    }
    if (matches.length === 0) {
      const presetKeywords: Array<{ keys: string[]; slug: string }> = [
        { keys: ['shoe', 'sneaker', 'heel', 'boot', 'juta'], slug: 'shoes' },
        { keys: ['bag', 'tote', 'purse', 'backpack', 'wallet'], slug: 'bags' },
        { keys: ['watch', 'chrono', 'smartwatch', 'ghori'], slug: 'watches' },
        { keys: ['ring', 'necklace', 'gold', 'pearl', 'earring', 'jewelry'], slug: 'jewelry' },
        { keys: ['panjabi', 'shirt', 'polo', 'kurta', 'mens'], slug: 'mens-wear' },
        { keys: ['serum', 'cream', 'beauty', 'cosmetic'], slug: 'beauty' },
        { keys: ['earbud', 'headphone', 'charger', 'power', 'gadget'], slug: 'gadgets' },
        { keys: ['glass', 'sunglass', 'eyewear'], slug: 'eyewear' },
        { keys: ['baby', 'feeding', 'kid'], slug: 'baby-items' },
      ];
      const hit = presetKeywords.find((k) => k.keys.some((w) => combined.includes(w)));
      matches = hit
        ? state.products.filter((p) => p.categorySlug === hit.slug)
        : state.products.slice(0, 6);
    }

    return sendOk(res, matches.slice(0, 8), { total: matches.length });
  });

  app.get('/api/v1/products/:slug', (req: Request, res: Response) => {
    const product = state.products.find((p) => p.slug === req.params.slug);
    if (!product) return sendErr(res, 'NOT_FOUND', 'Product not found', 404);
    const related = state.products
      .filter((p) => p.id !== product.id && p.categorySlug === product.categorySlug)
      .slice(0, 4);
    return sendOk(res, {
      ...product,
      reviews: product.reviews ?? [],
      relatedProducts: related.length > 0 ? related : state.products.filter((p) => p.id !== product.id).slice(0, 4),
    });
  });

  app.post('/api/v1/products/:slug/reviews', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`review:${ip}`, 10, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many review submissions. Please wait a few minutes.', 429);
    }
    const product = state.products.find((p) => p.slug === req.params.slug);
    if (!product) return sendErr(res, 'NOT_FOUND', 'Product not found', 404);
    const authorName = String(req.body?.authorName ?? '').trim().slice(0, 80);
    const comment = String(req.body?.comment ?? '').trim().slice(0, 1000);
    const rating = Math.min(5, Math.max(1, Number(req.body?.rating ?? 5) || 5));
    if (authorName.length < 2 || comment.length < 5) {
      return sendErr(res, 'INVALID_REVIEW', 'Enter your name and a brief review (5+ characters).', 400);
    }
    const review: ProductReview = {
      id: `rev-${Date.now()}`,
      productId: product.id,
      authorName,
      rating,
      comment,
      verifiedPurchase: Boolean(getAuthenticatedUser(req)),
      createdAt: new Date().toISOString(),
    };
    product.reviews = [review, ...(product.reviews ?? [])];
    product.reviewCount = product.reviews.length;
    product.ratingAvg = computeAverageRating(product.reviews, product.ratingAvg);
    persistState();
    return sendOk(res, { review, ratingAvg: product.ratingAvg, reviewCount: product.reviewCount }, undefined, 201);
  });

  // Local Bangladesh Delivery Charge Estimator (uses live Store Settings + optional courier quotes)
  const handleDeliveryEstimate = (req: Request, res: Response) => {
    const district = String(req.query.district ?? state.settings.delivery.homeDistrict ?? 'Dhaka');
    const weightKg = Number(req.query.weightKg ?? 0.5);
    const orderSubtotalBdt = Number(req.query.subtotalBdt ?? 0);
    return sendOk(res, {
      ...calculateLocalDeliveryEstimate({
        district,
        weightKg,
        orderSubtotalBdt,
        settings: state.settings,
      }),
      zones: buildPublicZoneSummary(state.settings),
    });
  };
  app.get('/api/v1/delivery/estimate', handleDeliveryEstimate);
  app.get('/api/v1/shipping/estimate', handleDeliveryEstimate);

  const handleDeliveryQuote = async (req: Request, res: Response) => {
    const src = req.method === 'POST' ? req.body ?? {} : req.query;
    const district = String(src.district ?? state.settings.delivery.homeDistrict ?? 'Dhaka').trim().slice(0, 60);
    const weightKg = Math.max(0.1, Number(src.weightKg ?? 0.5) || 0.5);
    const subtotalBdt = Math.max(0, Number(src.subtotalBdt ?? 0) || 0);
    const quote = await buildDeliveryQuote({
      district,
      weightKg,
      subtotalBdt,
      freeDeliveryFlag: src.freeDelivery === true || src.freeDelivery === 'true',
      pathaoCityId: src.pathaoCityId ? String(src.pathaoCityId).slice(0, 20) : undefined,
      pathaoZoneId: src.pathaoZoneId ? String(src.pathaoZoneId).slice(0, 20) : undefined,
      redxDeliveryAreaId: src.redxDeliveryAreaId ? String(src.redxDeliveryAreaId).slice(0, 20) : undefined,
      settings: state.settings,
    });
    return sendOk(res, quote);
  };
  app.get('/api/v1/delivery/quote', handleDeliveryQuote);
  app.post('/api/v1/delivery/quote', handleDeliveryQuote);

  // Wishlist persistence
  app.get('/api/v1/wishlist', (req: Request, res: Response) => {
    const key = getWishlistOwnerKey(req);
    const ids = state.wishlists[key] ?? [];
    const products = ids
      .map((id) => state.products.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p));
    return sendOk(res, { productIds: ids, products });
  });

  app.post('/api/v1/wishlist/toggle', (req: Request, res: Response) => {
    const productId = String(req.body?.productId ?? '').trim();
    if (!productId || !state.products.some((p) => p.id === productId)) {
      return sendErr(res, 'NOT_FOUND', 'Product not found', 404);
    }
    const key = getWishlistOwnerKey(req);
    const current = state.wishlists[key] ?? [];
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [...current, productId];
    state.wishlists[key] = next;
    persistState();
    return sendOk(res, { productIds: next, added: !exists });
  });

  // Hardened Customer OTP Auth (never leaks OTP codes in API responses)
  app.post('/api/v1/auth/request-otp', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const phone = validateAndNormalizeBdPhone(String(req.body?.phone ?? ''));
    if (!phone.valid) {
      return sendErr(res, 'INVALID_BD_PHONE', 'Enter a valid 11-digit BD mobile number (013–019).', 400);
    }
    if (!checkRateLimit(`otp-req:${ip}:${phone.local}`, 5, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many OTP requests. Please wait 15 minutes and try again.', 429);
    }

    const code = String(crypto.randomInt(100000, 1000000));
    pendingOtps.set(phone.local, {
      code,
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
    });

    const smsResult = await dispatchSmsOtp(phone.e164, code);
    if (!smsResult.sent) {
      pendingOtps.delete(phone.local);
      return sendErr(res, 'SMS_GATEWAY_NOT_CONFIGURED', smsResult.message, 503);
    }
    return sendOk(res, { phone: phone.local, expiresInSec: 300, smsSent: true });
  });

  app.post('/api/v1/auth/verify-otp', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const phone = validateAndNormalizeBdPhone(String(req.body?.phone ?? ''));
    const code = String(req.body?.code ?? '').trim();
    if (!phone.valid) {
      return sendErr(res, 'INVALID_BD_PHONE', 'Invalid Bangladesh mobile number.', 400);
    }
    if (!checkRateLimit(`otp-verify:${ip}:${phone.local}`, 10, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many verification attempts. Please request a new OTP later.', 429);
    }
    const entry = pendingOtps.get(phone.local);
    if (!entry || entry.expiresAt < Date.now()) {
      pendingOtps.delete(phone.local);
      return sendErr(res, 'INVALID_OTP', 'OTP code is invalid or expired. Request a new code.', 401);
    }
    entry.attempts += 1;
    if (entry.attempts > 5) {
      pendingOtps.delete(phone.local);
      return sendErr(res, 'OTP_LOCKED', 'Too many incorrect attempts. Please request a new OTP.', 429);
    }
    if (!safeCompareStrings(entry.code, code)) {
      return sendErr(res, 'INVALID_OTP', 'OTP code is incorrect.', 401);
    }
    pendingOtps.delete(phone.local);

    let user = state.users.find((u) => u.phone === phone.local);
    if (!user) {
      user = {
        id: `usr-${Date.now()}`,
        phone: phone.local,
        name: String(req.body?.name ?? `Customer ${phone.local.slice(-4)}`).trim().slice(0, 80),
        email: '',
        walletBalanceBdt: 0,
        addresses: [],
        createdAt: new Date().toISOString(),
      };
      state.users.push(user);
    }
    const token = crypto.randomBytes(32).toString('hex');
    state.sessions[token] = user.id;
    persistState();
    return sendOk(res, { token, user });
  });

  app.post('/api/v1/auth/logout', (req: Request, res: Response) => {
    const auth = String(req.headers.authorization ?? '');
    if (auth.startsWith('Bearer ')) {
      delete state.sessions[auth.slice(7).trim()];
      persistState();
    }
    return sendOk(res, { loggedOut: true });
  });

  app.get('/api/v1/account', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Please sign in with your mobile number.', 401);
    const orders = state.orders.filter((o) => o.phone === user.phone);
    const tickets = state.tickets.filter((t) => t.userPhone === user.phone);
    return sendOk(res, { user, orders, tickets });
  });

  app.patch('/api/v1/account/profile', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Sign in required.', 401);
    const name = String(req.body?.name ?? user.name).trim().slice(0, 80);
    const email = String(req.body?.email ?? user.email).trim().slice(0, 120);
    if (name.length < 2) return sendErr(res, 'INVALID_NAME', 'Name must be at least 2 characters.', 400);
    user.name = name;
    user.email = email;
    persistState();
    return sendOk(res, user);
  });

  app.post('/api/v1/account/addresses', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Sign in required.', 401);
    const label = String(req.body?.label ?? 'Home').trim().slice(0, 40);
    const recipientName = String(req.body?.recipientName ?? user.name).trim().slice(0, 80);
    const phone = validateAndNormalizeBdPhone(String(req.body?.phone ?? user.phone));
    const district = String(req.body?.district ?? 'Dhaka').trim().slice(0, 60);
    const upazila = String(req.body?.upazila ?? 'Dhanmondi').trim().slice(0, 60);
    const address = String(req.body?.address ?? '').trim().slice(0, 300);
    if (!phone.valid || address.length < 5) {
      return sendErr(res, 'INVALID_ADDRESS', 'Provide a valid BD phone and full address.', 400);
    }
    const isDefault = Boolean(req.body?.isDefault) || user.addresses.length === 0;
    if (isDefault) user.addresses.forEach((a) => (a.isDefault = false));
    const entry: SavedAddress = {
      id: `addr-${Date.now()}`,
      label,
      recipientName,
      phone: phone.local,
      district,
      upazila,
      address,
      isDefault,
    };
    user.addresses.unshift(entry);
    persistState();
    return sendOk(res, user.addresses, undefined, 201);
  });

  app.delete('/api/v1/account/addresses/:id', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Sign in required.', 401);
    user.addresses = user.addresses.filter((a) => a.id !== req.params.id);
    persistState();
    return sendOk(res, user.addresses);
  });

  app.get('/api/v1/account/orders', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Sign in required.', 401);
    return sendOk(res, state.orders.filter((o) => o.phone === user.phone));
  });

  // Support Tickets (authenticated users only for listing history)
  app.get('/api/v1/support/tickets', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) return sendErr(res, 'UNAUTHORIZED', 'Sign in to view ticket history.', 401);
    return sendOk(res, state.tickets.filter((t) => t.userPhone === user.phone));
  });

  app.post('/api/v1/support/tickets', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`ticket:${ip}`, 8, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many tickets submitted. Please wait a few minutes.', 429);
    }
    const user = getAuthenticatedUser(req);
    const phoneInput = validateAndNormalizeBdPhone(String(req.body?.phone ?? user?.phone ?? ''));
    if (!phoneInput.valid) {
      return sendErr(res, 'INVALID_BD_PHONE', 'Valid Bangladesh mobile number required.', 400);
    }
    const customerName = String(req.body?.customerName ?? user?.name ?? '').trim().slice(0, 80);
    const subject = String(req.body?.subject ?? '').trim().slice(0, 140);
    const message = String(req.body?.message ?? '').trim().slice(0, 1500);
    const orderNo = String(req.body?.orderNo ?? '').trim().slice(0, 40) || undefined;
    const rawCategory = String(req.body?.category ?? 'general') as SupportTicket['category'];
    const category = ALLOWED_TICKET_CATEGORIES.includes(rawCategory) ? rawCategory : 'general';
    if (subject.length < 3 || message.length < 8) {
      return sendErr(res, 'INVALID_TICKET', 'Enter a subject and clear issue description (8+ characters).', 400);
    }
    const now = new Date().toISOString();
    const ticket: SupportTicket = {
      id: `tkt-${Date.now()}`,
      ticketNo: `SUP-2026-${state.ticketSeq++}`,
      userPhone: phoneInput.local,
      customerName: customerName || `Customer ${phoneInput.local.slice(-4)}`,
      subject,
      orderNo,
      category,
      message,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    state.tickets.unshift(ticket);
    persistState();
    return sendOk(res, ticket, undefined, 201);
  });

  // Contact Inquiry Form
  app.post('/api/v1/contact', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`contact:${ip}`, 8, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many messages sent. Please wait a few minutes.', 429);
    }
    const name = String(req.body?.name ?? '').trim().slice(0, 80);
    const phone = String(req.body?.phone ?? '').trim().slice(0, 24);
    const email = String(req.body?.email ?? '').trim().slice(0, 120);
    const subject = String(req.body?.subject ?? 'General Inquiry').trim().slice(0, 120);
    const message = String(req.body?.message ?? '').trim().slice(0, 1500);
    if (name.length < 2 || message.length < 8) {
      return sendErr(res, 'INVALID_INQUIRY', 'Please fill your name and message (8+ characters).', 400);
    }
    const inquiry: ContactInquiry = {
      id: `inq-${Date.now()}`,
      name,
      phone,
      email,
      subject,
      message,
      createdAt: new Date().toISOString(),
    };
    state.inquiries.unshift(inquiry);
    persistState();
    return sendOk(res, { id: inquiry.id, received: true }, undefined, 201);
  });

  app.post('/api/v1/risk-check', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`risk:${ip}`, 30, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many requests. Please slow down.', 429);
    }
    const phoneRaw = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const orderTotalBdt = Math.max(0, Number(req.body?.orderTotalBdt ?? 0) || 0);
    const phone = validateAndNormalizeBdPhone(phoneRaw);
    if (!phone.valid) {
      return sendErr(res, 'INVALID_BD_PHONE', 'Invalid Bangladesh phone number', 400);
    }
    const history = getCustomerHistory(phone.local);
    const assessment = assessCodRisk({
      phoneLocal: phone.local,
      pastDeliveredCount: history.delivered,
      pastReturnedCount: history.returned,
      orderTotalBdt,
    });
    return sendOk(res, assessment);
  });

  app.post('/api/v1/checkout/incomplete', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`draft:${ip}`, 30, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many draft updates.', 429);
    }
    const phone = validateAndNormalizeBdPhone(String(req.body?.phone ?? ''));
    if (!phone.valid) {
      return sendErr(res, 'INVALID_BD_PHONE', 'Valid BD phone required for draft capture', 400);
    }
    const sessionId = String(req.body?.sessionId ?? `sess-${phone.local}`).slice(0, 80);
    const items = Array.isArray(req.body?.items) ? (req.body.items as CartItem[]).slice(0, 30) : [];
    const existing = state.incomplete.find((lead) => lead.sessionId === sessionId);
    const now = new Date().toISOString();
    const record: IncompleteCheckoutRecord = {
      id: existing?.id ?? `inc-${Date.now()}`,
      sessionId,
      phone: phone.local,
      customerName: String(req.body?.customerName ?? existing?.customerName ?? 'Guest Shopper').slice(0, 80),
      district: String(req.body?.district ?? existing?.district ?? 'Dhaka').slice(0, 60),
      upazila: String(req.body?.upazila ?? existing?.upazila ?? 'Dhanmondi').slice(0, 60),
      address: String(req.body?.address ?? existing?.address ?? '').slice(0, 300),
      items,
      estimatedTotalBdt: Math.max(0, Number(req.body?.estimatedTotalBdt ?? 0) || 0),
      convertedOrderNo: existing?.convertedOrderNo,
      updatedAt: now,
    };
    if (existing) Object.assign(existing, record);
    else state.incomplete.unshift(record);
    persistState();
    return sendOk(res, { id: record.id, saved: true });
  });

  app.post('/api/v1/checkout', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`checkout:${ip}`, 15, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many order attempts. Please wait a few minutes.', 429);
    }
    const requestedChannel = String(req.body?.channel ?? 'storefront') as OrderChannel;
    // Prevent unauthenticated clients from spoofing internal POS channel tags.
    const isAdmin = isValidAdminRequest(req);
    const channel: OrderChannel =
      !isAdmin && requestedChannel === 'pos_phone' ? 'storefront' : requestedChannel;

    const idemKey =
      String(req.headers['idempotency-key'] ?? req.body?.idempotencyKey ?? '').slice(0, 120) ||
      `auto-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

    const result = createOrderAtomic({
      idempotencyKey: idemKey,
      channel,
      customerName: String(req.body?.customerName ?? ''),
      phoneRaw: String(req.body?.phone ?? ''),
      district: String(req.body?.district ?? state.settings.delivery.homeDistrict ?? 'Dhaka'),
      upazila: String(req.body?.upazila ?? ''),
      address: String(req.body?.address ?? ''),
      paymentMethod: (String(req.body?.paymentMethod ?? 'cod') as PaymentMethod),
      couponCode: typeof req.body?.couponCode === 'string' ? req.body.couponCode : undefined,
      items: Array.isArray(req.body?.items) ? (req.body.items as CartItem[]) : [],
      actorLabel: isAdmin && channel === 'pos_phone' ? 'Admin POS' : 'Storefront Checkout',
    });

    if (!result.ok) return sendErr(res, result.code, result.message, result.status);
    return sendOk(res, { order: result.order, replayed: result.replayed }, undefined, result.replayed ? 200 : 201);
  });

  // Public Order Tracking (returns masked phone & hides street address)
  app.get('/api/v1/orders/track', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`track:${ip}`, 25, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many tracking lookups. Please wait a few minutes.', 429);
    }
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!query) return sendErr(res, 'MISSING_QUERY', 'Enter an Order No or BD phone number', 400);
    const normalizedPhone = validateAndNormalizeBdPhone(query);
    const matches = state.orders
      .filter(
        (o) =>
          o.orderNo.toLowerCase() === query.toLowerCase() ||
          (normalizedPhone.valid && o.phone === normalizedPhone.local)
      )
      .map(toPublicTracking);
    return sendOk(res, matches, { total: matches.length });
  });

  // Admin Authentication Endpoints (First-Run Claim + ENV Passcode Override)
  app.get('/api/v1/admin/auth/status', (req: Request, res: Response) => {
    const cfg = getAdminAuthConfig();
    return sendOk(res, {
      configured: cfg.configured,
      needsSetup: cfg.needsSetup,
      source: cfg.source,
      authenticated: isValidAdminRequest(req),
      integrations: getIntegrationReadiness(),
    });
  });

  app.post('/api/v1/admin/auth/setup', (req: Request, res: Response) => {
    const cfg = getAdminAuthConfig();
    if (!cfg.needsSetup) {
      return sendErr(res, 'SETUP_LOCKED', 'Admin credentials are already configured.', 403);
    }
    const password = String(req.body?.password ?? '');
    if (password.length < 8) {
      return sendErr(res, 'WEAK_PASSWORD', 'Choose an admin password with at least 8 characters.', 400);
    }
    state.adminCredentialHash = hashPassword(password);
    const token = crypto.randomBytes(32).toString('hex');
    state.adminSessions[token] = { role: 'admin', createdAt: Date.now() };
    persistState();
    return sendOk(res, { token, configured: true }, undefined, 201);
  });

  app.post('/api/v1/admin/auth/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`admin-login:${ip}`, 8, 15 * 60 * 1000)) {
      return sendErr(res, 'RATE_LIMITED', 'Too many login attempts. Try again in 15 minutes.', 429);
    }
    const cfg = getAdminAuthConfig();
    if (cfg.needsSetup) {
      return sendErr(res, 'SETUP_REQUIRED', 'Complete first-run admin password setup first.', 409);
    }
    const password = String(req.body?.password ?? '');
    const valid =
      cfg.source === 'env'
        ? safeCompareStrings(password, cfg.envPasscode)
        : Boolean(state.adminCredentialHash && verifyPasswordHash(password, state.adminCredentialHash));
    if (!valid) {
      return sendErr(res, 'INVALID_CREDENTIALS', 'Incorrect admin password.', 401);
    }
    const token = crypto.randomBytes(32).toString('hex');
    state.adminSessions[token] = { role: 'admin', createdAt: Date.now() };
    persistState();
    return sendOk(res, { token });
  });

  app.post('/api/v1/admin/auth/logout', (req: Request, res: Response) => {
    const auth = String(req.headers.authorization ?? '');
    if (auth.startsWith('Bearer ')) {
      delete state.adminSessions[auth.slice(7).trim()];
      persistState();
    }
    return sendOk(res, { loggedOut: true });
  });

  // Protected Admin Operations Routes
  app.get('/api/v1/admin/settings', requireAdmin, (_req: Request, res: Response) => {
    return sendOk(res, {
      settings: state.settings,
      zoneSummary: buildPublicZoneSummary(state.settings),
      integrations: getIntegrationReadiness(),
      secrets: getSecretStatusChecklist(),
    });
  });

  app.put('/api/v1/admin/settings', requireAdmin, (req: Request, res: Response) => {
    state.settings = sanitizeStoreSettings(req.body, state.settings);
    persistState();
    return sendOk(res, {
      settings: state.settings,
      zoneSummary: buildPublicZoneSummary(state.settings),
      integrations: getIntegrationReadiness(),
      secrets: getSecretStatusChecklist(),
    });
  });

  app.get('/api/v1/admin/snapshot', requireAdmin, (_req: Request, res: Response) => {
    return sendOk(res, {
      overview: computeOverview(),
      orders: state.orders,
      incomplete: state.incomplete,
      products: state.products,
      movements: state.movements,
      settlements: state.settlements,
      tickets: state.tickets,
      inquiries: state.inquiries,
      coupons: state.coupons,
      customers: state.users,
      settings: state.settings,
      secrets: getSecretStatusChecklist(),
      integrations: getIntegrationReadiness(),
    });
  });

  app.post('/api/v1/admin/products', requireAdmin, (req: Request, res: Response) => {
    const titleEn = String(req.body?.titleEn ?? '').trim().slice(0, 140);
    const categorySlug = String(req.body?.categorySlug ?? 'bags');
    const priceBdt = Number(req.body?.priceBdt ?? 0);
    const stockQty = Math.max(0, Math.floor(Number(req.body?.stockQty ?? 10) || 0));
    if (titleEn.length < 3 || !Number.isFinite(priceBdt) || priceBdt <= 0) {
      return sendErr(res, 'INVALID_PRODUCT', 'Provide a product title and positive BDT price.', 400);
    }
    const category = SEED_CATEGORIES.find((c) => c.slug === categorySlug) ?? SEED_CATEGORIES[0]!;
    const presetMap: Record<string, VisualPreset> = {
      bags: 'bag',
      jewelry: 'jewelry',
      shoes: 'sneaker',
      beauty: 'beauty',
      'mens-wear': 'panjabi',
      'women-wear': 'women',
      eyewear: 'eyewear',
      'baby-items': 'baby',
      watches: 'watch',
      gadgets: 'gadget',
    };
    const slug = `${titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
    const availability: AvailabilityMode =
      req.body?.availability === 'pre_order' ? 'pre_order' : 'ready_stock';
    const product: Product = {
      id: `prod-${Date.now()}`,
      slug,
      titleEn,
      titleBn: String(req.body?.titleBn ?? titleEn).trim().slice(0, 140),
      categorySlug: category.slug,
      categoryName: category.nameEn,
      brand: String(req.body?.brand ?? 'FS Global').trim().slice(0, 60),
      visualPreset: presetMap[category.slug] ?? 'bag',
      priceBdt,
      compareAtBdt: Math.round(priceBdt * 1.25),
      ratingAvg: 5.0,
      soldCount: 0,
      repurchasePct: 0,
      originTag: availability === 'ready_stock' ? 'Dhaka Ready Stock' : 'Pre-Order (Local)',
      leadTimeDays: availability === 'ready_stock' ? '24–48h' : '3–5 Days',
      availability,
      isNew: true,
      freeDelivery: Boolean(req.body?.freeDelivery),
      descriptionEn: String(req.body?.descriptionEn ?? 'Quality product stocked for fast delivery across Bangladesh.').trim().slice(0, 1200),
      descriptionBn: String(req.body?.descriptionBn ?? 'সারা বাংলাদেশে দ্রুত ডেলিভারির জন্য প্রস্তুত মানসম্মত পণ্য।').trim().slice(0, 1200),
      banglishTokens: titleEn.toLowerCase().split(/\s+/),
      variants: [
        {
          id: `var-${Date.now()}`,
          sku: `FS-${slug.slice(0, 6).toUpperCase()}-STD`,
          label: 'Standard',
          priceBdt,
          costPriceBdt: Math.round(priceBdt * 0.58),
          stockQty,
          weightGrams: Math.max(50, Number(req.body?.weightGrams ?? 400) || 400),
        },
      ],
      comboTiers: [{ id: 't1', qty: 1, titleEn: 'Single Unit', titleBn: '১ পিস', discountBdt: 0 }],
      specs: { Category: category.nameEn, Availability: availability === 'ready_stock' ? 'Dhaka Ready Stock' : 'Local Pre-Order' },
    };
    state.products.unshift(product);
    persistState();
    return sendOk(res, product, undefined, 201);
  });

  app.patch('/api/v1/admin/products/:id', requireAdmin, (req: Request, res: Response) => {
    const product = state.products.find((p) => p.id === req.params.id);
    if (!product) return sendErr(res, 'NOT_FOUND', 'Product not found', 404);
    if (typeof req.body?.priceBdt === 'number' && req.body.priceBdt > 0) {
      product.priceBdt = req.body.priceBdt;
      if (product.variants[0]) product.variants[0].priceBdt = req.body.priceBdt;
    }
    if (typeof req.body?.flashSale === 'boolean') product.flashSale = req.body.flashSale;
    if (typeof req.body?.freeDelivery === 'boolean') product.freeDelivery = req.body.freeDelivery;
    if (req.body?.availability === 'ready_stock' || req.body?.availability === 'pre_order') {
      product.availability = req.body.availability;
      product.originTag = product.availability === 'ready_stock' ? 'Dhaka Ready Stock' : 'Pre-Order (Local)';
      product.leadTimeDays = product.availability === 'ready_stock' ? '24–48h' : '3–5 Days';
    }
    if (typeof req.body?.titleEn === 'string' && req.body.titleEn.trim().length >= 3) {
      product.titleEn = req.body.titleEn.trim().slice(0, 140);
    }
    persistState();
    return sendOk(res, product);
  });

  app.post('/api/v1/admin/tickets/:id/reply', requireAdmin, (req: Request, res: Response) => {
    const ticket = state.tickets.find((t) => t.id === req.params.id);
    if (!ticket) return sendErr(res, 'NOT_FOUND', 'Ticket not found', 404);
    const reply = String(req.body?.reply ?? '').trim().slice(0, 1500);
    const status = String(req.body?.status ?? 'resolved') as SupportTicket['status'];
    if (!['open', 'in_review', 'resolved'].includes(status)) {
      return sendErr(res, 'INVALID_STATUS', 'Invalid ticket status', 400);
    }
    if (reply) ticket.adminReply = reply;
    ticket.status = status;
    ticket.updatedAt = new Date().toISOString();
    persistState();
    return sendOk(res, ticket);
  });

  app.post('/api/v1/admin/coupons', requireAdmin, (req: Request, res: Response) => {
    const code = String(req.body?.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    const discountBdt = Number(req.body?.discountBdt ?? 0);
    const minSubtotalBdt = Math.max(0, Number(req.body?.minSubtotalBdt ?? 0) || 0);
    if (!code || discountBdt <= 0) {
      return sendErr(res, 'INVALID_COUPON', 'Provide coupon code and discount amount.', 400);
    }
    const existing = state.coupons.find((c) => c.code === code);
    if (existing) {
      existing.discountBdt = discountBdt;
      existing.minSubtotalBdt = minSubtotalBdt;
      existing.active = req.body?.active !== undefined ? Boolean(req.body.active) : existing.active;
      existing.label = `৳${discountBdt} off orders above ৳${minSubtotalBdt.toLocaleString()}`;
    } else {
      state.coupons.push({
        code,
        discountBdt,
        minSubtotalBdt,
        label: `৳${discountBdt} off orders above ৳${minSubtotalBdt.toLocaleString()}`,
        active: true,
      });
    }
    persistState();
    return sendOk(res, state.coupons);
  });

  app.post('/api/v1/admin/orders/:id/status', requireAdmin, (req: Request, res: Response) => {
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) return sendErr(res, 'NOT_FOUND', 'Order not found', 404);
    const nextStatus = String(req.body?.status ?? '') as OrderStatus;
    const validStatuses: OrderStatus[] = [
      'pending',
      'call_confirmed',
      'no_answer',
      'hold',
      'processing',
      'packed',
      'handed_to_courier',
      'in_transit',
      'delivered',
      'partial_delivered',
      'returned',
      'cancelled',
    ];
    if (!validStatuses.includes(nextStatus)) {
      return sendErr(res, 'INVALID_STATUS', 'Unsupported order status', 400);
    }
    order.status = nextStatus;
    order.updatedAt = new Date().toISOString();
    if (nextStatus === 'returned') {
      const rr = String(req.body?.returnReason ?? 'customer_refused') as ReturnReason;
      order.returnReason = ALLOWED_RETURN_REASONS.includes(rr) ? rr : 'customer_refused';
      order.rtoLossBdt = order.deliveryFeeBdt * 2;
    }
    persistState();
    return sendOk(res, order);
  });

  app.post('/api/v1/admin/orders/:id/payment-status', requireAdmin, (req: Request, res: Response) => {
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) return sendErr(res, 'NOT_FOUND', 'Order not found', 404);
    const nextPay = String(req.body?.paymentStatus ?? '') as OrderRecord['paymentStatus'];
    if (!['unpaid', 'pending_verification', 'partial_paid', 'paid'].includes(nextPay)) {
      return sendErr(res, 'INVALID_PAYMENT_STATUS', 'Unsupported payment status', 400);
    }
    order.paymentStatus = nextPay;
    order.paymentGatewayNote = String(req.body?.note ?? `Manually updated by admin to ${nextPay}`).slice(0, 200);
    order.updatedAt = new Date().toISOString();
    persistState();
    return sendOk(res, order);
  });

  app.post('/api/v1/admin/orders/:id/call-logs', requireAdmin, (req: Request, res: Response) => {
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) return sendErr(res, 'NOT_FOUND', 'Order not found', 404);
    const outcome = String(req.body?.outcome ?? 'confirmed') as OrderRecord['callLogs'][number]['outcome'];
    if (!['confirmed', 'no_answer', 'wrong_number', 'hold', 'cancelled'].includes(outcome)) {
      return sendErr(res, 'INVALID_OUTCOME', 'Invalid call outcome', 400);
    }
    const note = String(req.body?.note ?? '').trim().slice(0, 500) || `Marked as ${outcome}`;
    const entry = {
      id: `cl-${Date.now()}`,
      actor: String(req.body?.actor ?? 'Call-Center Operator').slice(0, 60),
      outcome,
      note,
      createdAt: new Date().toISOString(),
    };
    order.callLogs.unshift(entry);
    if (outcome === 'confirmed') order.status = 'call_confirmed';
    if (outcome === 'no_answer') order.status = 'no_answer';
    if (outcome === 'hold') order.status = 'hold';
    if (outcome === 'cancelled') order.status = 'cancelled';
    order.updatedAt = entry.createdAt;
    persistState();
    return sendOk(res, order);
  });

  app.post('/api/v1/admin/orders/dispatch', requireAdmin, (req: Request, res: Response) => {
    const orderIds = Array.isArray(req.body?.orderIds) ? (req.body.orderIds as string[]) : [];
    const requestedProvider = String(req.body?.provider ?? 'steadfast') as CourierProvider;
    const provider: CourierProvider = ALLOWED_COURIERS.includes(requestedProvider)
      ? requestedProvider
      : 'steadfast';
    const manualConsignmentId = String(req.body?.consignmentId ?? '').trim().slice(0, 64);
    const liveConfigured = isCourierConfigured(provider);

    if (!liveConfigured && !manualConsignmentId) {
      return sendErr(
        res,
        'COURIER_API_NOT_CONFIGURED',
        `${provider.toUpperCase()} API keys are not set yet. Enter a real consignment/tracking code manually or configure ${provider.toUpperCase()} keys in Settings -> Secrets.`,
        409
      );
    }

    const updated: OrderRecord[] = [];
    for (const id of orderIds) {
      const order = state.orders.find((o) => o.id === id);
      if (order) {
        order.courierProvider = provider;
        if (manualConsignmentId) {
          order.consignmentId = manualConsignmentId;
        } else if (provider === 'own_rider' && !order.consignmentId) {
          order.consignmentId = `LOCAL-${order.orderNo.slice(-4)}`;
        }
        order.status = 'handed_to_courier';
        order.updatedAt = new Date().toISOString();
        updated.push(order);
      }
    }
    persistState();
    return sendOk(res, updated, { total: updated.length });
  });

  app.post('/api/v1/admin/incomplete/:id/convert', requireAdmin, (req: Request, res: Response) => {
    const lead = state.incomplete.find((l) => l.id === req.params.id);
    if (!lead) return sendErr(res, 'NOT_FOUND', 'Incomplete lead not found', 404);
    if (lead.convertedOrderNo) {
      return sendErr(res, 'ALREADY_CONVERTED', `Already converted to ${lead.convertedOrderNo}`, 409);
    }
    const result = createOrderAtomic({
      idempotencyKey: `recover-${lead.id}`,
      channel: 'pos_phone',
      customerName: lead.customerName,
      phoneRaw: lead.phone,
      district: lead.district,
      upazila: lead.upazila,
      address: lead.address || 'Confirmed via phone call',
      paymentMethod: 'cod',
      items: lead.items,
      actorLabel: 'Recovery Desk',
    });
    if (!result.ok) return sendErr(res, result.code, result.message, result.status);
    return sendOk(res, result.order, undefined, 201);
  });

  app.post('/api/v1/admin/inventory/adjust', requireAdmin, (req: Request, res: Response) => {
    const productId = String(req.body?.productId ?? '');
    const variantId = String(req.body?.variantId ?? '');
    const deltaQty = Number(req.body?.deltaQty ?? 0);
    const reason = (req.body?.reason as StockMovementReason) || 'manual_adjust';
    const note = String(req.body?.note ?? 'Manual warehouse adjustment').trim().slice(0, 240);

    if (!Number.isInteger(deltaQty) || deltaQty === 0) {
      return sendErr(res, 'INVALID_DELTA', 'Stock adjustment must be a non-zero integer.', 400);
    }
    const product = state.products.find((p) => p.id === productId);
    const variant = product?.variants.find((v) => v.id === variantId);
    if (!product || !variant) return sendErr(res, 'NOT_FOUND', 'Variant not found', 404);
    if (variant.stockQty + deltaQty < 0) {
      return sendErr(res, 'NEGATIVE_STOCK', 'Adjustment cannot make stock negative.', 400);
    }

    variant.stockQty += deltaQty;
    const movement: StockMovementRecord = {
      id: `sm-${Date.now()}`,
      productId: product.id,
      productTitle: product.titleEn,
      variantId: variant.id,
      variantSku: variant.sku,
      deltaQty,
      balanceAfter: variant.stockQty,
      reason,
      actor: 'Warehouse Admin',
      note,
      createdAt: new Date().toISOString(),
    };
    state.movements.unshift(movement);
    persistState();
    return sendOk(res, { variant, movement });
  });

  app.get('/api/v1/docs', (_req: Request, res: Response) => {
    return sendOk(res, loadEngineeringDocs());
  });

  // Mount Vite middleware in dev; serve built dist in production.
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`FS Global Mart server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FS Global Mart server:', err);
  process.exit(1);
});
