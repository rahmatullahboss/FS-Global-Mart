import type { AdminPermission, AdminRole } from './permissions';

export type Locale = 'en' | 'bn';

export type DeliveryZone =
  | 'own_rider'
  | 'home_district'
  | 'nearby_district'
  | 'inside_dhaka'
  | 'sub_dhaka'
  | 'outside_dhaka'
  | 'custom_override';

export type AvailabilityMode = 'ready_stock' | 'pre_order';

export type PaymentMethod = 'cod' | 'partial_cod' | 'bkash' | 'nagad' | 'sslcommerz' | 'card' | 'pos_cash';

export type OrderChannel =
  | 'storefront'
  | 'landing_page'
  | 'pos_phone'
  | 'messenger'
  | 'whatsapp'
  | 'mobile_app';

export type OrderStatus =
  | 'pending'
  | 'call_confirmed'
  | 'no_answer'
  | 'hold'
  | 'processing'
  | 'packed'
  | 'handed_to_courier'
  | 'in_transit'
  | 'delivered'
  | 'partial_delivered'
  | 'returned'
  | 'cancelled';

export type RiskLevel = 'low' | 'medium' | 'high' | 'blocked';

export type ReturnReason =
  | 'size_mismatch'
  | 'customer_refused'
  | 'wrong_number'
  | 'damaged'
  | 'late_delivery'
  | 'fake_order';

export type CourierProvider = 'steadfast' | 'pathao' | 'redx' | 'own_rider';

export type StockMovementReason =
  | 'online_sale'
  | 'pos_sale'
  | 'return_restock'
  | 'damage'
  | 'purchase_in'
  | 'manual_adjust';

export type VisualPreset =
  | 'sneaker'
  | 'bag'
  | 'watch'
  | 'jewelry'
  | 'panjabi'
  | 'beauty'
  | 'eyewear'
  | 'gadget'
  | 'baby'
  | 'women';

export interface ProductVariant {
  id: string;
  sku: string;
  barcode?: string;
  label: string;
  size?: string;
  color?: string;
  priceBdt: number;
  compareAtBdt?: number;
  costPriceBdt: number;
  stockQty: number;
  weightGrams: number;
}

export interface ComboTier {
  id: string;
  qty: number;
  titleEn: string;
  titleBn: string;
  discountBdt: number;
  freeDelivery?: boolean;
}

export interface SizeChartRow {
  size: string;
  chestCm: string;
  lengthCm: string;
  chestIn: string;
  lengthIn: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export interface SellerInfo {
  name: string;
  badge: string;
  responsePct: number;
  onTimePct: number;
  city: string;
  yearsActive: number;
}

export interface ProductMediaItem {
  id: string;
  url: string;
  thumbUrl?: string;
  altText?: string;
  sortOrder: number;
  isPrimary?: boolean;
}

export interface BrandItem {
  id: string;
  slug: string;
  name: string;
  logoUrl?: string;
}

export interface Product {
  id: string;
  slug: string;
  titleEn: string;
  titleBn: string;
  categorySlug: string;
  categoryName: string;
  subcategorySlug?: string;
  subcategoryName?: string;
  brand: string;
  imageUrl?: string;
  media?: ProductMediaItem[];
  visualPreset: VisualPreset;
  priceBdt: number;
  compareAtBdt?: number;
  ratingAvg: number;
  reviewCount?: number;
  soldCount: number;
  repurchasePct: number;
  originTag: string;
  leadTimeDays: string;
  availability: AvailabilityMode;
  status?: 'active' | 'draft' | 'archived';
  isPremiumSeller?: boolean;
  isNew?: boolean;
  freeDelivery?: boolean;
  flashSale?: boolean;
  descriptionEn: string;
  descriptionBn: string;
  banglishTokens: string[];
  variants: ProductVariant[];
  comboTiers: ComboTier[];
  sizeChart?: SizeChartRow[];
  specs: Record<string, string>;
  seller?: SellerInfo;
  reviews?: ProductReview[];
}

export interface SubCategoryItem {
  id?: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  imageUrl?: string;
  visualPreset: VisualPreset;
}

export interface CategoryItem {
  id?: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  iconKey:
    | 'bags'
    | 'jewelry'
    | 'shoes'
    | 'beauty'
    | 'mens'
    | 'women'
    | 'eyewear'
    | 'baby'
    | 'watches'
    | 'gadgets';
  sortOrder?: number;
  subCategories: SubCategoryItem[];
}

export interface HeroSlide {
  id: string;
  eyebrowEn: string;
  eyebrowBn: string;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  ctaLabelEn: string;
  ctaLabelBn: string;
  ctaPath: string;
  secondaryLabelEn: string;
  secondaryLabelBn: string;
  secondaryPath: string;
  imageUrl?: string;
  bgTone: string;
  sortOrder?: number;
  active?: boolean;
}

export interface VideoReel {
  id: string;
  title: string;
  date: string;
  duration: string;
  viewsLabel: string;
  categoryName: string;
  productSlug: string;
  visualPreset: VisualPreset;
  imageUrl?: string;
  summary: string;
}

export interface DeliveryZoneRule {
  zone: DeliveryZone;
  labelEn: string;
  labelBn: string;
  baseFeeBdt: number;
  extraKgFeeBdt: number;
  freeAboveBdt: number;
  etaLabel: string;
  codAvailable: boolean;
  openBoxCheck: boolean;
  notes: string;
}

export interface CouponItem {
  code: string;
  discountBdt: number;
  minSubtotalBdt: number;
  label: string;
  active: boolean;
}

export interface CartItem {
  productId: string;
  productSlug: string;
  titleEn: string;
  titleBn: string;
  variantId: string;
  variantLabel: string;
  imageUrl?: string;
  visualPreset: VisualPreset;
  unitPriceBdt: number;
  costPriceBdt: number;
  qty: number;
  maxStockQty?: number;
  weightGrams: number;
  availability?: AvailabilityMode;
  freeDelivery?: boolean;
  comboTierId?: string;
  comboDiscountBdt?: number;
  comboTiers?: ComboTier[];
  selected?: boolean;
}

export interface CallLogEntry {
  id: string;
  actor: string;
  outcome: 'confirmed' | 'no_answer' | 'wrong_number' | 'hold' | 'cancelled';
  note: string;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  orderNo: string;
  idempotencyKey: string;
  channel: OrderChannel;
  customerName: string;
  phone: string;
  phoneE164: string;
  district: string;
  upazila: string;
  address: string;
  deliveryZone: DeliveryZone;
  items: CartItem[];
  subtotalBdt: number;
  comboDiscountBdt: number;
  couponDiscountBdt: number;
  prepaidDiscountBdt: number;
  deliveryFeeBdt: number;
  totalBdt: number;
  advanceRequiredBdt: number;
  paymentMethod: PaymentMethod;
  paymentStatus: 'unpaid' | 'pending_verification' | 'partial_paid' | 'paid' | 'refunded';
  paymentGatewayNote?: string;
  status: OrderStatus;
  riskScore: number;
  riskLevel: RiskLevel;
  courierSuccessRatePct: number;
  courierProvider?: CourierProvider;
  consignmentId?: string;
  returnReason?: ReturnReason;
  rtoLossBdt?: number;
  callLogs: CallLogEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicOrderTrackingRecord {
  id: string;
  orderNo: string;
  customerName: string;
  maskedPhone: string;
  district: string;
  upazila: string;
  deliveryZone: DeliveryZone;
  items: Array<{
    variantId: string;
    titleEn: string;
    titleBn: string;
    variantLabel: string;
    qty: number;
    unitPriceBdt: number;
    comboDiscountBdt?: number;
  }>;
  totalBdt: number;
  paymentMethod: PaymentMethod;
  paymentStatus: OrderRecord['paymentStatus'];
  status: OrderStatus;
  courierProvider?: CourierProvider;
  consignmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IncompleteCheckoutRecord {
  id: string;
  sessionId: string;
  phone: string;
  customerName: string;
  district: string;
  upazila: string;
  address: string;
  items: CartItem[];
  estimatedTotalBdt: number;
  convertedOrderNo?: string;
  updatedAt: string;
}

export interface StockMovementRecord {
  id: string;
  productId: string;
  productTitle: string;
  variantId: string;
  variantSku: string;
  deltaQty: number;
  balanceAfter: number;
  reason: StockMovementReason;
  refOrderNo?: string;
  actor: string;
  note: string;
  createdAt: string;
}

export interface CodSettlementRecord {
  id: string;
  batchCode: string;
  courierProvider: CourierProvider;
  orderCount: number;
  grossCodBdt: number;
  courierFeeBdt: number;
  codChargeBdt: number;
  netPayoutBdt: number;
  status: 'pending' | 'reconciled';
  settledAt: string;
}

export interface SavedAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  district: string;
  upazila: string;
  address: string;
  isDefault?: boolean;
}

export interface UserAccount {
  id: string;
  phone: string;
  name: string;
  email: string;
  walletBalanceBdt: number;
  addresses: SavedAddress[];
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNo: string;
  userPhone: string;
  customerName: string;
  subject: string;
  orderNo?: string;
  category: 'order' | 'delivery' | 'exchange' | 'refund' | 'general';
  message: string;
  status: 'open' | 'in_review' | 'in_progress' | 'resolved';
  adminReply?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContactInquiry {
  id: string;
  name: string;
  phone: string;
  email: string;
  subject: string;
  message: string;
  status?: 'open' | 'resolved';
  createdAt: string;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  courierSuccessRatePct: number;
  hasOrderHistory?: boolean;
  pastOrderCount?: number;
  requirePartialAdvance: boolean;
  reasons: string[];
}

export interface IntegrationReadiness {
  smsConfigured: boolean;
  bkashConfigured: boolean;
  nagadConfigured: boolean;
  sslcommerzConfigured: boolean;
  steadfastConfigured: boolean;
  pathaoConfigured: boolean;
  redxConfigured: boolean;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  meta?: {
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
    page?: number;
    limit?: number;
    latencyMs?: number;
  };
  error?: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export interface DocEntry {
  id: string;
  filename: string;
  title: string;
  category: 'spec' | 'infra';
  content: string;
}

export interface OverviewMetrics {
  grossRevenueBdt: number;
  cogsBdt: number;
  courierFeeBdt: number;
  rtoLossBdt: number;
  netProfitBdt: number;
  hasDeliveredCogs?: boolean;
  financialRestricted?: boolean;
  totalOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  pendingConfirmation: number;
  lowStockCount?: number;
  outOfStockCount?: number;
  unreadInquiries?: number;
  incompleteLeads: number;
  openTickets: number;
  totalCustomers: number;
  rtoByReason: Array<{ reason: ReturnReason; label: string; count: number; lossBdt: number }>;
  channelBreakdown: Array<{ channel: OrderChannel; orders: number; revenueBdt: number }>;
}

export interface AdminStaffMember {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: AdminRole;
  isActive: boolean;
  useCustomPermissions: boolean;
  customPermissions: AdminPermission[];
  effectivePermissions: AdminPermission[];
  lastLoginAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminSessionUser {
  id: string;
  email: string;
  name: string;
  phone?: string | null;
  role: AdminRole;
  isActive?: boolean;
  useCustomPermissions?: boolean;
  permissions: AdminPermission[];
}

export interface InventoryVariantRow {
  variantId: string;
  productId: string;
  productSlug: string;
  productTitleEn: string;
  productTitleBn: string;
  productStatus: 'active' | 'draft' | 'archived';
  imageUrl?: string;
  sku: string;
  barcode: string | null;
  label: string;
  size?: string;
  color?: string;
  priceBdt: number;
  compareAtBdt?: number;
  costPriceBdt: number;
  stockQty: number;
  reservedQty: number;
  deliveredQty: number;
  weightGrams: number;
}

export interface ZoneRateConfig {
  labelEn: string;
  labelBn: string;
  baseFeeBdt: number;
  extraKgFeeBdt: number;
  etaLabel: string;
  codAvailable: boolean;
}

export interface DistrictRateOverride {
  id: string;
  district: string;
  label: string;
  baseFeeBdt: number;
  extraKgFeeBdt: number;
  etaLabel: string;
  useOwnRider: boolean;
  codAvailable: boolean;
}

export interface StoreSettings {
  store: {
    storeName: string;
    logoUrl: string;
    taglineEn: string;
    taglineBn: string;
    helplinePhone: string;
    whatsappNumber: string;
    supportEmail: string;
    addressEn: string;
    addressBn: string;
    businessHours: string;
    tradeLicenseNo: string;
    facebookPageUrl: string;
    metaPixelId?: string;
    gtmId?: string;
    ga4MeasurementId?: string;
    invoiceFooterNote: string;
    promoBannerCoupon: string;
  };
  delivery: {
    homeDistrict: string;
    freeDeliveryEnabled: boolean;
    freeDeliveryThresholdBdt: number;
    sameDayCutoffHour: number;
    openBoxCheckEnabled: boolean;
    ownDeliveryEnabled: boolean;
    ownDeliveryLabelEn: string;
    ownDeliveryLabelBn: string;
    ownDeliveryFeeBdt: number;
    ownDeliveryExtraKgFeeBdt: number;
    ownDeliveryEtaLabel: string;
    ownDeliveryDistricts: string[];
    ownDeliveryCodAllowed: boolean;
    sameDistrictRule: ZoneRateConfig;
    nearbyDistricts: string[];
    nearbyZoneRule: ZoneRateConfig;
    dhakaMetroRule: ZoneRateConfig;
    subDhakaRule: ZoneRateConfig;
    outsideZoneRule: ZoneRateConfig;
    districtOverrides: DistrictRateOverride[];
    codChargePct: number;
  };
  couriers: {
    defaultProvider: CourierProvider | 'own_rider';
    enableSteadfast: boolean;
    enablePathao: boolean;
    enableRedx: boolean;
    enableOwnRider: boolean;
    liveChargeQuoteEnabled: boolean;
    pathaoStoreId: string;
    redxPickupAreaId: string;
    steadfastNote: string;
  };
  payments: {
    codEnabled: boolean;
    partialCodEnabled: boolean;
    bkashEnabled: boolean;
    nagadEnabled: boolean;
    sslcommerzEnabled: boolean;
    prepaidDiscountBdt: number;
    partialCodAdvanceMode: 'delivery_fee' | 'fixed_amount';
    partialCodFixedAdvanceBdt: number;
    bkashMerchantNumber: string;
    nagadMerchantNumber: string;
    paymentInstructionNote: string;
    codRiskCheckEnabled: boolean;
    riskAutoPartialAboveBdt: number;
    riskSuccessRateThresholdPct: number;
    guestCheckoutEnabled: boolean;
    minOrderBdt: number;
    maxCodOrderBdt: number;
    vatEnabled: boolean;
    vatPct: number;
  };
  policies: {
    defaultLocale: Locale;
    returnWindowDays: number;
    aboutSummary: string;
    exchangePolicySummary: string;
    privacyPolicySummary: string;
    termsSummary: string;
    announcementBarEnabled: boolean;
    announcementBarText: string;
    metaTitle: string;
    metaDescription: string;
    smsOrderConfirmEnabled: boolean;
    smsTrackingEnabled: boolean;
  };
  updatedAt: string;
}

export interface CourierQuoteOption {
  provider: CourierProvider | 'own_rider';
  label: string;
  deliveryChargeBdt: number | null;
  codChargeBdt: number | null;
  etaLabel: string;
  source: 'live_api' | 'store_rule' | 'static_rate_chart' | 'not_configured';
  available: boolean;
  note: string;
}

export interface DeliveryQuoteResult {
  district: string;
  weightKg: number;
  subtotalBdt: number;
  zone: DeliveryZone;
  zoneLabel: string;
  appliedRuleSource: 'free_delivery' | 'district_override' | 'own_rider' | 'home_district' | 'nearby_district' | 'inside_dhaka' | 'sub_dhaka' | 'outside_dhaka';
  deliveryFeeBdt: number;
  baseFeeBdt: number;
  extraWeightFeeBdt: number;
  isFreeDelivery: boolean;
  etaLabel: string;
  codAvailable: boolean;
  openBoxCheck: boolean;
  courierOptions: CourierQuoteOption[];
}

export interface SecretStatusItem {
  group: string;
  envKey: string;
  configured: boolean;
  purpose: string;
}

export interface ProductFacets {
  brands: Record<string, number>;
  sizes: Record<string, number>;
  colors: Record<string, number>;
  categories: Record<string, number>;
}

export interface FraudBlocklistItem {
  id: string;
  phoneLocal: string;
  reason: string;
  level: 'high' | 'blocked';
  createdAt: string;
}

export interface StorefrontBootstrapPayload {
  settings: StoreSettings;
  categories: CategoryItem[];
  brands: BrandItem[];
  heroSlides: HeroSlide[];
  videoReels: VideoReel[];
  coupons: CouponItem[];
  featured: Product[];
  trending: Product[];
  flashSale: Product[];
  newArrivals: Product[];
  featuredFunnelSlug?: string;
  turnstileSiteKey?: string;
}


