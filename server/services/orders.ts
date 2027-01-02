import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { getDb, getPool, withTransaction, type Database } from '../db/client';
import {
  contactInquiries,
  idempotencyKeys,
  incompleteCheckouts,
  orderCallLogs,
  orderItems,
  orders,
  products,
  productVariants,
  stockMovements,
  supportTickets,
  customers,
} from '../db/schema';
import {
  calculateOrderPricing,
  computeComboDiscountForQty,
  getZoneForDistrict,
  maskPhoneNumber,
  validateAndNormalizeBdPhone,
} from '../../src/shared/bd';
import { AppError } from '../middleware/errorHandler';
import { getStoreSettings, listCoupons } from './catalog';
import { evaluateCustomerRisk } from './risk';
import { enqueueOutboxEvent } from './meilisearch';
import type {
  CallLogEntry,
  CartItem,
  OrderChannel,
  OrderRecord,
  OrderStatus,
  OverviewMetrics,
  PaymentMethod,
  PublicOrderTrackingRecord,
  ReturnReason,
  VisualPreset,
} from '../../src/shared/types';

export interface CreateOrderInput {
  idempotencyKey?: string;
  customerId?: string;
  channel?: OrderChannel;
  customerName: string;
  phone: string;
  district: string;
  upazila: string;
  address: string;
  paymentMethod?: PaymentMethod;
  couponCode?: string;
  items: Array<{ variantId: string; qty: number }>;
  paymentGatewayNote?: string;
  actor?: string;
  bypassCooldown?: boolean;
  zeroDeliveryFee?: boolean;
  isShipping?: boolean;
}

function buildCartHash(aggregated: Array<{ variantId: string; qty: number }>): string {
  const canonical = [...aggregated]
    .sort((a, b) => a.variantId.localeCompare(b.variantId))
    .map((i) => `${i.variantId}:${i.qty}`)
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
}

export async function hydrateOrdersByIds(
  orderIds: string[],
  dbArg?: Database
): Promise<OrderRecord[]> {
  if (orderIds.length === 0) return [];
  const db = dbArg ?? getDb();

  let orderRows: (typeof orders.$inferSelect)[];
  let itemRows: (typeof orderItems.$inferSelect)[];
  let logRows: (typeof orderCallLogs.$inferSelect)[];

  if (dbArg) {
    // Transaction-scoped Drizzle instances share a single pg PoolClient;
    // run queries sequentially to avoid concurrent queries on one client.
    orderRows = await db.select().from(orders).where(inArray(orders.id, orderIds));
    itemRows = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));
    logRows = await db
      .select()
      .from(orderCallLogs)
      .where(inArray(orderCallLogs.orderId, orderIds))
      .orderBy(desc(orderCallLogs.createdAt));
  } else {
    [orderRows, itemRows, logRows] = await Promise.all([
      db.select().from(orders).where(inArray(orders.id, orderIds)),
      db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      db
        .select()
        .from(orderCallLogs)
        .where(inArray(orderCallLogs.orderId, orderIds))
        .orderBy(desc(orderCallLogs.createdAt)),
    ]);
  }

  const itemsByOrder = new Map<string, CartItem[]>();
  for (const it of itemRows) {
    const arr = itemsByOrder.get(it.orderId) ?? [];
    arr.push({
      productId: it.productId,
      productSlug: it.productSlug,
      titleEn: it.titleEn,
      titleBn: it.titleBn,
      variantId: it.variantId,
      variantLabel: it.variantLabel,
      imageUrl: it.imageUrl ?? undefined,
      visualPreset: it.visualPreset as VisualPreset,
      unitPriceBdt: it.unitPriceBdt,
      costPriceBdt: it.costPriceBdt,
      qty: it.qty,
      weightGrams: it.weightGrams,
      availability: (it.availability ?? undefined) as CartItem['availability'],
      freeDelivery: it.freeDelivery,
      comboTierId: it.comboTierId ?? undefined,
      comboDiscountBdt: it.comboDiscountBdt,
    });
    itemsByOrder.set(it.orderId, arr);
  }

  const logsByOrder = new Map<string, CallLogEntry[]>();
  for (const l of logRows) {
    const arr = logsByOrder.get(l.orderId) ?? [];
    arr.push({
      id: l.id,
      actor: l.actor,
      outcome: l.outcome as CallLogEntry['outcome'],
      note: l.note,
      createdAt: l.createdAt.toISOString(),
    });
    logsByOrder.set(l.orderId, arr);
  }

  const byId = new Map<string, OrderRecord>();
  for (const o of orderRows) {
    byId.set(o.id, {
      id: o.id,
      orderNo: o.orderNo,
      idempotencyKey: o.idempotencyKey,
      channel: o.channel as OrderChannel,
      customerName: o.customerName,
      phone: o.phone,
      phoneE164: o.phoneE164,
      district: o.district,
      upazila: o.upazila,
      address: o.address,
      deliveryZone: o.deliveryZone as OrderRecord['deliveryZone'],
      items: itemsByOrder.get(o.id) ?? [],
      subtotalBdt: o.subtotalBdt,
      comboDiscountBdt: o.comboDiscountBdt,
      couponDiscountBdt: o.couponDiscountBdt,
      prepaidDiscountBdt: o.prepaidDiscountBdt,
      deliveryFeeBdt: o.deliveryFeeBdt,
      totalBdt: o.totalBdt,
      advanceRequiredBdt: o.advanceRequiredBdt,
      paymentMethod: o.paymentMethod as PaymentMethod,
      paymentStatus: o.paymentStatus as OrderRecord['paymentStatus'],
      paymentGatewayNote: o.paymentGatewayNote ?? undefined,
      status: o.status as OrderStatus,
      riskScore: o.riskScore,
      riskLevel: o.riskLevel as OrderRecord['riskLevel'],
      courierSuccessRatePct: o.courierSuccessRatePct,
      courierProvider: (o.courierProvider ?? undefined) as OrderRecord['courierProvider'],
      consignmentId: o.consignmentId ?? undefined,
      returnReason: (o.returnReason ?? undefined) as ReturnReason | undefined,
      rtoLossBdt: o.rtoLossBdt ?? undefined,
      callLogs: logsByOrder.get(o.id) ?? [],
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
    });
  }

  return orderIds.map((id) => byId.get(id)).filter((o): o is OrderRecord => Boolean(o));
}

export async function getOrderByIdOrNo(idOrNo: string): Promise<OrderRecord | null> {
  const db = getDb();
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(or(eq(orders.id, idOrNo), eq(orders.orderNo, idOrNo)))
    .limit(1);
  if (!row) return null;
  const list = await hydrateOrdersByIds([row.id]);
  return list[0] ?? null;
}

export function toPublicOrderTracking(order: OrderRecord): PublicOrderTrackingRecord {
  return {
    id: order.id,
    orderNo: order.orderNo,
    customerName: order.customerName,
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

/**
 * Atomic Order Creation:
 * 1. Aggregates duplicate variantId line items before locking (prevents bypass).
 * 2. Locks variants in deterministic ORDER BY id ASC FOR UPDATE inside a single PG transaction.
 * 3. Persists idempotency_keys atomically + enforces 3-minute duplicate phone+cart cooldown.
 * 4. Evaluates unified COD risk against store_settings.payments + fraud_blocklist.
 * 5. Decrements stock_qty and appends immutable stock_movements ledger entries.
 */
export async function createOrderAtomic(
  input: CreateOrderInput
): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
  const phoneCheck = validateAndNormalizeBdPhone(input.phone);
  if (!phoneCheck.valid) {
    throw new AppError(
      400,
      'INVALID_PHONE',
      'Valid 11-digit Bangladesh mobile number is required (013–019).'
    );
  }

  // Step 1: Aggregate quantities by variantId BEFORE locking
  const qtyByVariant = new Map<string, number>();
  for (const rawItem of input.items) {
    const qty = Math.floor(Number(rawItem.qty));
    if (!rawItem.variantId || !Number.isFinite(qty) || qty < 1 || qty > 50) {
      throw new AppError(400, 'INVALID_QUANTITY', 'Each item quantity must be between 1 and 50.');
    }
    qtyByVariant.set(rawItem.variantId, (qtyByVariant.get(rawItem.variantId) ?? 0) + qty);
  }

  if (qtyByVariant.size === 0) {
    throw new AppError(400, 'EMPTY_CART', 'At least one item is required to place an order.');
  }

  const aggregated = Array.from(qtyByVariant.entries()).map(([variantId, qty]) => ({
    variantId,
    qty,
  }));
  const sortedVariantIds = aggregated.map((a) => a.variantId).sort();
  const cartHash = buildCartHash(aggregated);
  const idemKey =
    input.idempotencyKey?.trim() ||
    `auto-${phoneCheck.local}-${cartHash}-${Math.floor(Date.now() / 180_000)}`;

  const [settings, activeCoupons] = await Promise.all([getStoreSettings(), listCoupons(true)]);

  const result = await withTransaction(async (tx, client) => {
    // Step 2: Check idempotency_keys inside transaction
    const [existingIdem] = await tx
      .select()
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, idemKey))
      .limit(1);

    if (existingIdem) {
      const replayed = await hydrateOrdersByIds([existingIdem.resourceId], tx);
      if (replayed[0]) {
        return { order: replayed[0], idempotentReplay: true, affectedProductIds: [] as string[] };
      }
    }

    // Step 3: Duplicate-order cooldown (identical normalized BD phone + identical cart hash within 3 minutes)
    if (!input.bypassCooldown) {
      const cooldownSince = new Date(Date.now() - 3 * 60 * 1000);
      const [recentDup] = await tx
        .select({ id: orders.id, orderNo: orders.orderNo })
        .from(orders)
        .where(
          and(
            eq(orders.phone, phoneCheck.local),
            eq(orders.cartHash, cartHash),
            gte(orders.createdAt, cooldownSince)
          )
        )
        .orderBy(desc(orders.createdAt))
        .limit(1);

      if (recentDup) {
        throw new AppError(
          409,
          'DUPLICATE_ORDER_COOLDOWN',
          `An identical order (${recentDup.orderNo}) was placed within the last 3 minutes. Please wait before placing another identical order.`,
          { existingOrderNo: recentDup.orderNo }
        );
      }
    }

    // Step 4: Row-level lock in deterministic ORDER BY id ASC FOR UPDATE (deadlock-free)
    const lockedRes = await client.query<{
      id: string;
      product_id: string;
      sku: string;
      label: string;
      price_bdt: number;
      cost_price_bdt: number;
      stock_qty: number;
      weight_grams: number;
      product_slug: string;
      title_en: string;
      title_bn: string;
      image_url: string | null;
      visual_preset: string;
      availability: string;
      free_delivery: boolean;
      status: string;
    }>(
      `
      SELECT
        pv.id, pv.product_id, pv.sku, pv.label, pv.price_bdt, pv.cost_price_bdt,
        pv.stock_qty, pv.weight_grams,
        p.slug AS product_slug, p.title_en, p.title_bn, p.image_url,
        p.visual_preset, p.availability, p.free_delivery, p.status
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
      WHERE pv.id = ANY($1::text[])
      ORDER BY pv.id ASC
      FOR UPDATE OF pv
      `,
      [sortedVariantIds]
    );

    if (lockedRes.rows.length !== sortedVariantIds.length) {
      const foundIds = new Set(lockedRes.rows.map((r) => r.id));
      const missing = sortedVariantIds.filter((id) => !foundIds.has(id));
      throw new AppError(404, 'VARIANT_NOT_FOUND', `Variant not found: ${missing.join(', ')}`);
    }

    // Load combo tiers for locked products
    const productIds = Array.from(new Set(lockedRes.rows.map((r) => r.product_id)));
    const tiersRes = await client.query<{
      id: string;
      product_id: string;
      qty: number;
      discount_bdt: number;
      free_delivery: boolean;
    }>(`SELECT id, product_id, qty, discount_bdt, free_delivery FROM combo_tiers WHERE product_id = ANY($1::text[])`, [
      productIds,
    ]);

    const tiersByProd = new Map<
      string,
      Array<{ id: string; qty: number; discountBdt: number; freeDelivery: boolean }>
    >();
    for (const t of tiersRes.rows) {
      const arr = tiersByProd.get(t.product_id) ?? [];
      arr.push({
        id: t.id,
        qty: t.qty,
        discountBdt: t.discount_bdt,
        freeDelivery: t.free_delivery,
      });
      tiersByProd.set(t.product_id, arr);
    }

    // Validate stock availability for EVERY aggregated variant
    const cartItems: CartItem[] = [];
    for (const row of lockedRes.rows) {
      const requestedQty = qtyByVariant.get(row.id) ?? 0;
      if (row.status !== 'active' && input.channel !== 'pos_phone') {
        throw new AppError(409, 'PRODUCT_UNAVAILABLE', `${row.title_en} is currently unavailable.`);
      }
      if (row.stock_qty < requestedQty) {
        throw new AppError(
          409,
          'OUT_OF_STOCK',
          `Insufficient stock for ${row.title_en} (${row.label}). Requested ${requestedQty}, available ${row.stock_qty}.`,
          { variantId: row.id, available: row.stock_qty, requested: requestedQty }
        );
      }

      const combo = computeComboDiscountForQty(tiersByProd.get(row.product_id), requestedQty);

      cartItems.push({
        productId: row.product_id,
        productSlug: row.product_slug,
        titleEn: row.title_en,
        titleBn: row.title_bn,
        variantId: row.id,
        variantLabel: row.label,
        imageUrl: row.image_url ?? undefined,
        visualPreset: row.visual_preset as VisualPreset,
        unitPriceBdt: row.price_bdt,
        costPriceBdt: row.cost_price_bdt,
        qty: requestedQty,
        weightGrams: row.weight_grams,
        availability: row.availability as CartItem['availability'],
        freeDelivery: row.free_delivery || Boolean(combo.freeDelivery),
        comboTierId: combo.comboTierId,
        comboDiscountBdt: combo.comboDiscountBdt,
      });
    }

    // Pricing calculation
    const zone = getZoneForDistrict(input.district);
    const requestedPayment: PaymentMethod = input.paymentMethod ?? 'cod';

    const prelimPricing = calculateOrderPricing({
      items: cartItems,
      zone,
      district: input.district,
      paymentMethod: requestedPayment,
      couponCode: input.couponCode,
      dynamicCoupons: activeCoupons,
      settings,
    });

    if (settings.payments.minOrderBdt > 0 && prelimPricing.subtotalBdt < settings.payments.minOrderBdt) {
      throw new AppError(
        400,
        'MIN_ORDER_NOT_MET',
        `Minimum order value is ৳${settings.payments.minOrderBdt}.`
      );
    }

    // Unified COD risk assessment
    const risk = await evaluateCustomerRisk({
      phoneLocal: phoneCheck.local,
      orderTotalBdt: prelimPricing.totalBdt,
      settings,
      db: tx,
    });

    let effectivePayment = requestedPayment;
    if (
      effectivePayment === 'cod' &&
      settings.payments.maxCodOrderBdt > 0 &&
      prelimPricing.totalBdt > settings.payments.maxCodOrderBdt
    ) {
      effectivePayment = 'partial_cod';
    }
    if (effectivePayment === 'cod' && risk.requirePartialAdvance && settings.payments.partialCodEnabled) {
      effectivePayment = 'partial_cod';
    }

    const finalPricing = calculateOrderPricing({
      items: cartItems,
      zone,
      district: input.district,
      paymentMethod: effectivePayment,
      couponCode: input.couponCode,
      requirePartialAdvance: risk.requirePartialAdvance,
      dynamicCoupons: activeCoupons,
      settings,
    });

    // Generate unique order number
    const year = new Date().getFullYear();
    const seqSuffix = `${Date.now().toString().slice(-5)}${crypto.randomInt(10, 99)}`;
    const orderNo = `FSM-${year}-${seqSuffix}`;
    const orderId = `ord-${crypto.randomUUID()}`;
    const now = new Date();

    const isPosCash = effectivePayment === 'pos_cash';
    const waiveDelivery = isPosCash || Boolean(input.zeroDeliveryFee);
    const effectiveDeliveryFeeBdt = waiveDelivery ? 0 : finalPricing.deliveryFeeBdt;
    const effectiveTotalBdt = waiveDelivery
      ? Math.max(
          0,
          finalPricing.subtotalBdt -
            finalPricing.comboDiscountBdt -
            finalPricing.couponDiscountBdt -
            finalPricing.prepaidDiscountBdt
        )
      : finalPricing.totalBdt;

    const paymentStatus: OrderRecord['paymentStatus'] = isPosCash
      ? 'paid'
      : effectivePayment === 'cod'
        ? 'unpaid'
        : 'pending_verification';

    const initialStatus: OrderStatus = isPosCash
      ? input.isShipping
        ? 'call_confirmed'
        : 'delivered'
      : input.channel === 'pos_phone'
        ? 'call_confirmed'
        : 'pending';

    await tx.insert(orders).values({
      id: orderId,
      orderNo,
      customerId: input.customerId ?? null,
      idempotencyKey: idemKey,
      cartHash,
      channel: input.channel ?? 'storefront',
      customerName: input.customerName.trim(),
      phone: phoneCheck.local,
      phoneE164: phoneCheck.e164,
      district: input.district.trim(),
      upazila: input.upazila.trim(),
      address: input.address.trim(),
      deliveryZone: finalPricing.resolvedZone,
      subtotalBdt: finalPricing.subtotalBdt,
      comboDiscountBdt: finalPricing.comboDiscountBdt,
      couponDiscountBdt: finalPricing.couponDiscountBdt,
      prepaidDiscountBdt: finalPricing.prepaidDiscountBdt,
      deliveryFeeBdt: effectiveDeliveryFeeBdt,
      totalBdt: effectiveTotalBdt,
      advanceRequiredBdt: isPosCash ? 0 : finalPricing.advanceRequiredBdt,
      paymentMethod: effectivePayment,
      paymentStatus,
      paymentGatewayNote: input.paymentGatewayNote ?? null,
      status: initialStatus,
      riskScore: risk.score,
      riskLevel: risk.level,
      courierSuccessRatePct: risk.courierSuccessRatePct,
      createdAt: now,
      updatedAt: now,
    });

    // Insert order_items + deduct stock + append stock_movements + increment sold_count
    const soldByProduct = new Map<string, number>();
    for (const item of cartItems) {
      await tx.insert(orderItems).values({
        id: `oi-${crypto.randomUUID()}`,
        orderId,
        productId: item.productId,
        productSlug: item.productSlug,
        titleEn: item.titleEn,
        titleBn: item.titleBn,
        variantId: item.variantId,
        variantLabel: item.variantLabel,
        imageUrl: item.imageUrl ?? null,
        visualPreset: item.visualPreset,
        unitPriceBdt: item.unitPriceBdt,
        costPriceBdt: item.costPriceBdt,
        qty: item.qty,
        weightGrams: item.weightGrams,
        availability: item.availability ?? null,
        freeDelivery: Boolean(item.freeDelivery),
        comboTierId: item.comboTierId ?? null,
        comboDiscountBdt: item.comboDiscountBdt ?? 0,
      });

      const lockedRow = lockedRes.rows.find((r) => r.id === item.variantId)!;
      const newBalance = lockedRow.stock_qty - item.qty;

      await tx
        .update(productVariants)
        .set({ stockQty: newBalance, updatedAt: now })
        .where(eq(productVariants.id, item.variantId));

      await tx.insert(stockMovements).values({
        id: `mov-${crypto.randomUUID()}`,
        productId: item.productId,
        productTitle: item.titleEn,
        variantId: item.variantId,
        variantSku: lockedRow.sku,
        deltaQty: -item.qty,
        balanceAfter: newBalance,
        reason: input.channel === 'pos_phone' ? 'pos_sale' : 'online_sale',
        refOrderNo: orderNo,
        actor: input.actor || 'customer',
        note: `Order ${orderNo} stock reservation`,
        createdAt: now,
      });

      soldByProduct.set(item.productId, (soldByProduct.get(item.productId) ?? 0) + item.qty);
    }

    for (const [prodId, soldDelta] of soldByProduct.entries()) {
      await tx
        .update(products)
        .set({
          soldCount: sql`${products.soldCount} + ${soldDelta}`,
          updatedAt: now,
        })
        .where(eq(products.id, prodId));
    }

    // Persist idempotency key atomically (24h TTL)
    await tx.insert(idempotencyKeys).values({
      key: idemKey,
      scope: 'order',
      resourceId: orderId,
      responseBody: { orderId, orderNo },
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    // Mark matching incomplete checkout as converted
    await tx
      .update(incompleteCheckouts)
      .set({ convertedOrderNo: orderNo, updatedAt: now })
      .where(eq(incompleteCheckouts.phone, phoneCheck.local));

    const hydrated = await hydrateOrdersByIds([orderId], tx);
    return { order: hydrated[0], idempotentReplay: false, affectedProductIds: productIds };
  });

  // Enqueue Meilisearch outbox sync for affected products (non-blocking)
  for (const prodId of result.affectedProductIds) {
    await enqueueOutboxEvent('product.upserted', prodId).catch(() => {});
  }

  return { order: result.order, idempotentReplay: result.idempotentReplay };
}

/**
 * Idempotent Auto-Restock:
 * Restocks all order_items exactly once when an order transitions to 'cancelled' or 'returned'.
 * Uses `orders.stock_restocked_at IS NULL` + row lock so double-toggling status NEVER double-restocks.
 */
export async function updateOrderStatusTransactional(params: {
  orderId: string;
  status: OrderStatus;
  returnReason?: ReturnReason;
  rtoLossBdt?: number;
  paymentStatus?: OrderRecord['paymentStatus'];
  actor: string;
  note?: string;
}): Promise<{ order: OrderRecord; restocked: boolean }> {
  const result = await withTransaction(async (tx, client) => {
    const orderLockRes = await client.query<{
      id: string;
      order_no: string;
      status: string;
      stock_restocked_at: Date | null;
      delivery_fee_bdt: number;
    }>(`SELECT id, order_no, status, stock_restocked_at, delivery_fee_bdt FROM orders WHERE id = $1 FOR UPDATE`, [
      params.orderId,
    ]);

    const lockedOrder = orderLockRes.rows[0];
    if (!lockedOrder) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }

    const now = new Date();
    const isTerminalRestockStatus = params.status === 'cancelled' || params.status === 'returned';
    const shouldRestock = isTerminalRestockStatus && lockedOrder.stock_restocked_at === null;
    const shouldRededuct = !isTerminalRestockStatus && lockedOrder.stock_restocked_at !== null;

    const affectedProductIds: string[] = [];

    if (shouldRestock || shouldRededuct) {
      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, lockedOrder.id));

      // Aggregate by variantId so duplicate line items lock & check total qty atomically
      const qtyByVariant = new Map<
        string,
        { variantId: string; productId: string; titleEn: string; qty: number }
      >();
      for (const item of items) {
        const existing = qtyByVariant.get(item.variantId);
        if (existing) {
          existing.qty += item.qty;
        } else {
          qtyByVariant.set(item.variantId, {
            variantId: item.variantId,
            productId: item.productId,
            titleEn: item.titleEn,
            qty: item.qty,
          });
        }
      }

      const variantIds = Array.from(qtyByVariant.keys()).sort();
      if (variantIds.length > 0) {
        const lockedVars = await client.query<{ id: string; sku: string; stock_qty: number }>(
          `SELECT id, sku, stock_qty FROM product_variants WHERE id = ANY($1::text[]) ORDER BY id ASC FOR UPDATE`,
          [variantIds]
        );
        const varMap = new Map(lockedVars.rows.map((v) => [v.id, v]));

        if (shouldRededuct) {
          for (const agg of qtyByVariant.values()) {
            const v = varMap.get(agg.variantId);
            if (!v || v.stock_qty < agg.qty) {
              throw new AppError(
                409,
                'OUT_OF_STOCK',
                `Cannot reactivate order ${lockedOrder.order_no}: insufficient stock for ${agg.titleEn} (need ${agg.qty}, available ${v?.stock_qty ?? 0}).`
              );
            }
          }
        }

        for (const agg of qtyByVariant.values()) {
          const v = varMap.get(agg.variantId);
          if (!v) continue;
          const deltaQty = shouldRestock ? agg.qty : -agg.qty;
          const nextQty = v.stock_qty + deltaQty;
          v.stock_qty = nextQty;

          await tx
            .update(productVariants)
            .set({ stockQty: nextQty, updatedAt: now })
            .where(eq(productVariants.id, agg.variantId));

          await tx.insert(stockMovements).values({
            id: `mov-${crypto.randomUUID()}`,
            productId: agg.productId,
            productTitle: agg.titleEn,
            variantId: agg.variantId,
            variantSku: v.sku,
            deltaQty,
            balanceAfter: nextQty,
            reason: shouldRestock ? 'return_restock' : 'online_sale',
            refOrderNo: lockedOrder.order_no,
            actor: params.actor,
            note:
              params.note ||
              (shouldRestock
                ? `Auto-restock on order ${params.status}`
                : `Auto re-deduct on order reactivated to ${params.status}`),
            createdAt: now,
          });

          affectedProductIds.push(agg.productId);
        }
      }
    }

    const updatePayload: Record<string, unknown> = {
      status: params.status,
      updatedAt: now,
    };
    if (shouldRestock) {
      updatePayload.stockRestockedAt = now;
    } else if (shouldRededuct) {
      updatePayload.stockRestockedAt = null;
    }
    if (params.returnReason) {
      updatePayload.returnReason = params.returnReason;
    }
    if (typeof params.rtoLossBdt === 'number') {
      updatePayload.rtoLossBdt = Math.max(0, Math.round(params.rtoLossBdt));
    } else if (params.status === 'returned') {
      updatePayload.rtoLossBdt = Math.max(lockedOrder.delivery_fee_bdt, 100);
    }
    if (params.paymentStatus) {
      updatePayload.paymentStatus = params.paymentStatus;
    } else if (params.status === 'delivered') {
      updatePayload.paymentStatus = 'paid';
    }

    await tx.update(orders).set(updatePayload).where(eq(orders.id, lockedOrder.id));

    const [updated] = await hydrateOrdersByIds([lockedOrder.id], tx);
    return { order: updated, restocked: shouldRestock, affectedProductIds };
  });

  for (const prodId of Array.from(new Set(result.affectedProductIds))) {
    await enqueueOutboxEvent('product.upserted', prodId).catch(() => {});
  }

  return { order: result.order, restocked: result.restocked };
}

export async function listOrdersPaginated(params: {
  page?: number;
  limit?: number;
  status?: string;
  q?: string;
}): Promise<{ items: OrderRecord[]; total: number; page: number; limit: number; hasMore: boolean }> {
  const db = getDb();
  const limit = Math.min(100, Math.max(1, params.limit ?? 25));
  const page = Math.max(1, params.page ?? 1);

  const conds = [];
  if (params.status && params.status !== 'all') {
    conds.push(eq(orders.status, params.status));
  }
  if (params.q && params.q.trim()) {
    const pattern = `%${params.q.trim()}%`;
    conds.push(
      or(
        sql`${orders.orderNo} ILIKE ${pattern}`,
        sql`${orders.phone} ILIKE ${pattern}`,
        sql`${orders.customerName} ILIKE ${pattern}`,
        sql`${orders.consignmentId} ILIKE ${pattern}`
      )
    );
  }

  const whereClause = conds.length > 0 ? and(...conds) : undefined;
  const [countRes, idRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(orders)
      .where(whereClause),
    db
      .select({ id: orders.id })
      .from(orders)
      .where(whereClause)
      .orderBy(desc(orders.createdAt))
      .limit(limit)
      .offset((page - 1) * limit),
  ]);

  const total = countRes[0]?.total ?? 0;
  const items = await hydrateOrdersByIds(idRows.map((r) => r.id));
  return {
    items,
    total,
    page,
    limit,
    hasMore: page * limit < total,
  };
}

export async function computeAdminOverview(): Promise<OverviewMetrics> {
  const pool = getPool();

  const [
    orderAggRes,
    deliveredCogsRes,
    channelRes,
    rtoRes,
    stockAggRes,
    auxCountsRes,
  ] = await Promise.all([
    pool.query<{
      total_orders: number;
      delivered_orders: number;
      returned_orders: number;
      pending_confirmation: number;
      gross_revenue_bdt: string;
      courier_fee_bdt: string;
      rto_loss_bdt: string;
    }>(`
      SELECT
        COUNT(*)::int AS total_orders,
        COUNT(*) FILTER (WHERE status IN ('delivered', 'partial_delivered'))::int AS delivered_orders,
        COUNT(*) FILTER (WHERE status = 'returned')::int AS returned_orders,
        COUNT(*) FILTER (WHERE status IN ('pending', 'no_answer'))::int AS pending_confirmation,
        COALESCE(SUM(total_bdt) FILTER (WHERE status IN ('delivered', 'partial_delivered')), 0)::bigint AS gross_revenue_bdt,
        COALESCE(SUM(delivery_fee_bdt) FILTER (WHERE status IN ('delivered', 'partial_delivered')), 0)::bigint AS courier_fee_bdt,
        COALESCE(SUM(COALESCE(rto_loss_bdt, GREATEST(delivery_fee_bdt, 100))) FILTER (WHERE status = 'returned'), 0)::bigint AS rto_loss_bdt
      FROM orders
    `),
    pool.query<{ cogs_bdt: string; has_delivered_cogs: boolean }>(`
      SELECT
        COALESCE(SUM(oi.cost_price_bdt::bigint * oi.qty::bigint), 0)::bigint AS cogs_bdt,
        COALESCE(BOOL_OR(oi.cost_price_bdt > 0), false) AS has_delivered_cogs
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      WHERE o.status IN ('delivered', 'partial_delivered')
    `),
    pool.query<{ channel: string; orders: number; revenue_bdt: string }>(`
      SELECT
        channel,
        COUNT(*)::int AS orders,
        COALESCE(SUM(total_bdt) FILTER (WHERE status NOT IN ('cancelled', 'returned')), 0)::bigint AS revenue_bdt
      FROM orders
      GROUP BY channel
      ORDER BY orders DESC
    `),
    pool.query<{ reason: string; count: number; loss_bdt: string }>(`
      SELECT
        COALESCE(return_reason, 'customer_refused') AS reason,
        COUNT(*)::int AS count,
        COALESCE(SUM(COALESCE(rto_loss_bdt, GREATEST(delivery_fee_bdt, 100))), 0)::bigint AS loss_bdt
      FROM orders
      WHERE status = 'returned'
      GROUP BY COALESCE(return_reason, 'customer_refused')
      ORDER BY count DESC
    `),
    pool.query<{ low_stock_count: number; out_of_stock_count: number }>(`
      SELECT
        COUNT(*) FILTER (WHERE pv.stock_qty > 0 AND pv.stock_qty <= 5)::int AS low_stock_count,
        COUNT(*) FILTER (WHERE pv.stock_qty <= 0)::int AS out_of_stock_count
      FROM product_variants pv
      INNER JOIN products p ON p.id = pv.product_id
      WHERE p.status <> 'archived'
    `),
    pool.query<{
      incomplete_leads: number;
      open_tickets: number;
      total_customers: number;
      unread_inquiries: number;
    }>(`
      SELECT
        (SELECT COUNT(*)::int FROM incomplete_checkouts WHERE converted_order_no IS NULL) AS incomplete_leads,
        (SELECT COUNT(*)::int FROM support_tickets WHERE status <> 'resolved') AS open_tickets,
        (SELECT COUNT(*)::int FROM customers) AS total_customers,
        (SELECT COUNT(*)::int FROM contact_inquiries WHERE COALESCE(status, 'open') <> 'resolved') AS unread_inquiries
    `),
  ]);

  const agg = orderAggRes.rows[0];
  const cogsRow = deliveredCogsRes.rows[0];
  const stockRow = stockAggRes.rows[0];
  const auxRow = auxCountsRes.rows[0];

  const grossRevenueBdt = Number(agg?.gross_revenue_bdt ?? 0);
  const cogsBdt = Number(cogsRow?.cogs_bdt ?? 0);
  const courierFeeBdt = Number(agg?.courier_fee_bdt ?? 0);
  const rtoLossBdt = Number(agg?.rto_loss_bdt ?? 0);
  const hasDeliveredCogs = Boolean(cogsRow?.has_delivered_cogs);

  const rtoLabels: Record<ReturnReason, string> = {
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
    hasDeliveredCogs,
    totalOrders: Number(agg?.total_orders ?? 0),
    deliveredOrders: Number(agg?.delivered_orders ?? 0),
    returnedOrders: Number(agg?.returned_orders ?? 0),
    pendingConfirmation: Number(agg?.pending_confirmation ?? 0),
    lowStockCount: Number(stockRow?.low_stock_count ?? 0),
    outOfStockCount: Number(stockRow?.out_of_stock_count ?? 0),
    unreadInquiries: Number(auxRow?.unread_inquiries ?? 0),
    incompleteLeads: Number(auxRow?.incomplete_leads ?? 0),
    openTickets: Number(auxRow?.open_tickets ?? 0),
    totalCustomers: Number(auxRow?.total_customers ?? 0),
    rtoByReason: rtoRes.rows.map((r) => {
      const reason = r.reason as ReturnReason;
      return {
        reason,
        label: rtoLabels[reason] ?? r.reason,
        count: Number(r.count),
        lossBdt: Number(r.loss_bdt),
      };
    }),
    channelBreakdown: channelRes.rows.map((c) => ({
      channel: c.channel as OrderChannel,
      orders: Number(c.orders),
      revenueBdt: Number(c.revenue_bdt),
    })),
  };
}
