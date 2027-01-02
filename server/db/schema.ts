import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  numeric,
  index,
  uniqueIndex,
  check,
  serial,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type {
  CartItem,
  SellerInfo,
  SizeChartRow,
  StoreSettings,
} from '../../src/shared/types';

// 1. Categories
export const categories = pgTable(
  'categories',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn').notNull(),
    iconKey: text('icon_key').notNull().default('bags'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('categories_slug_uidx').on(t.slug)]
);

// 2. Subcategories
export const subcategories = pgTable(
  'subcategories',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    nameEn: text('name_en').notNull(),
    nameBn: text('name_bn').notNull(),
    imageUrl: text('image_url'),
    visualPreset: text('visual_preset').notNull().default('bag'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    uniqueIndex('subcategories_slug_uidx').on(t.slug),
    index('subcategories_category_idx').on(t.categoryId),
  ]
);

// 3. Brands
export const brands = pgTable(
  'brands',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    logoUrl: text('logo_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('brands_slug_uidx').on(t.slug)]
);

// 4. Products (20,000+ SKUs)
export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    titleEn: text('title_en').notNull(),
    titleBn: text('title_bn').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    subcategoryId: text('subcategory_id').references(() => subcategories.id, {
      onDelete: 'set null',
    }),
    brandId: text('brand_id').references(() => brands.id, { onDelete: 'set null' }),
    brandName: text('brand_name').notNull(),
    imageUrl: text('image_url'),
    visualPreset: text('visual_preset').notNull().default('bag'),
    priceBdt: integer('price_bdt').notNull(),
    compareAtBdt: integer('compare_at_bdt'),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('4.80'),
    reviewCount: integer('review_count').notNull().default(0),
    soldCount: integer('sold_count').notNull().default(0),
    repurchasePct: integer('repurchase_pct').notNull().default(82),
    originTag: text('origin_tag').notNull().default('Ready Stock BD'),
    leadTimeDays: text('lead_time_days').notNull().default('24–48h Dispatch'),
    availability: text('availability').notNull().default('ready_stock'),
    status: text('status').notNull().default('active'), // active | draft | archived
    isPremiumSeller: boolean('is_premium_seller').notNull().default(false),
    isNew: boolean('is_new').notNull().default(false),
    freeDelivery: boolean('free_delivery').notNull().default(false),
    flashSale: boolean('flash_sale').notNull().default(false),
    descriptionEn: text('description_en').notNull().default(''),
    descriptionBn: text('description_bn').notNull().default(''),
    banglishTokens: jsonb('banglish_tokens').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    sizeChart: jsonb('size_chart').$type<SizeChartRow[] | null>(),
    specs: jsonb('specs').$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    seller: jsonb('seller').$type<SellerInfo | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('products_slug_uidx').on(t.slug),
    index('products_category_status_created_idx').on(t.categoryId, t.status, t.createdAt, t.id),
    index('products_status_sold_idx').on(t.status, t.soldCount),
    index('products_status_price_idx').on(t.status, t.priceBdt),
    index('products_specs_gin_idx').using('gin', t.specs),
    index('products_banglish_gin_idx').using('gin', t.banglishTokens),
  ]
);

// 5. Product Variants (100,000+ rows, strict non-negative stock constraint)
export const productVariants = pgTable(
  'product_variants',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    sku: text('sku').notNull(),
    barcode: text('barcode'),
    label: text('label').notNull(),
    size: text('size'),
    color: text('color'),
    priceBdt: integer('price_bdt').notNull(),
    compareAtBdt: integer('compare_at_bdt'),
    costPriceBdt: integer('cost_price_bdt').notNull().default(0),
    stockQty: integer('stock_qty').notNull().default(0),
    weightGrams: integer('weight_grams').notNull().default(350),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('product_variants_sku_uidx').on(t.sku),
    index('product_variants_product_idx').on(t.productId),
    index('product_variants_size_color_idx').on(t.size, t.color),
    check('product_variants_stock_non_negative', sql`${t.stockQty} >= 0`),
  ]
);

// 6. Product Media Gallery
export const productMedia = pgTable(
  'product_media',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    thumbUrl: text('thumb_url'),
    altText: text('alt_text'),
    sortOrder: integer('sort_order').notNull().default(0),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('product_media_product_sort_idx').on(t.productId, t.sortOrder)]
);

// 7. Combo Tiers
export const comboTiers = pgTable(
  'combo_tiers',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    qty: integer('qty').notNull(),
    titleEn: text('title_en').notNull(),
    titleBn: text('title_bn').notNull(),
    discountBdt: integer('discount_bdt').notNull().default(0),
    freeDelivery: boolean('free_delivery').notNull().default(false),
  },
  (t) => [index('combo_tiers_product_idx').on(t.productId)]
);

// 8. Product Reviews
export const productReviews = pgTable(
  'product_reviews',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    authorName: text('author_name').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull(),
    verifiedPurchase: boolean('verified_purchase').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('product_reviews_product_created_idx').on(t.productId, t.createdAt),
    check('product_reviews_rating_range', sql`${t.rating} >= 1 AND ${t.rating} <= 5`),
  ]
);

// 9. Hero Slides
export const heroSlides = pgTable(
  'hero_slides',
  {
    id: text('id').primaryKey(),
    eyebrowEn: text('eyebrow_en').notNull().default(''),
    eyebrowBn: text('eyebrow_bn').notNull().default(''),
    titleEn: text('title_en').notNull(),
    titleBn: text('title_bn').notNull(),
    subtitleEn: text('subtitle_en').notNull().default(''),
    subtitleBn: text('subtitle_bn').notNull().default(''),
    ctaLabelEn: text('cta_label_en').notNull().default('Shop Now'),
    ctaLabelBn: text('cta_label_bn').notNull().default('এখনই কিনুন'),
    ctaPath: text('cta_path').notNull().default('/products'),
    secondaryLabelEn: text('secondary_label_en').notNull().default('Categories'),
    secondaryLabelBn: text('secondary_label_bn').notNull().default('ক্যাটাগরি'),
    secondaryPath: text('secondary_path').notNull().default('/categories'),
    imageUrl: text('image_url'),
    bgTone: text('bg_tone').notNull().default('from-[#06718B] via-[#045C73] to-[#0B3C49]'),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('hero_slides_active_sort_idx').on(t.active, t.sortOrder)]
);

// 10. Video Reels
export const videoReels = pgTable('video_reels', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  date: text('date').notNull(),
  duration: text('duration').notNull(),
  viewsLabel: text('views_label').notNull(),
  categoryName: text('category_name').notNull(),
  productSlug: text('product_slug').notNull(),
  visualPreset: text('visual_preset').notNull().default('bag'),
  imageUrl: text('image_url'),
  summary: text('summary').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
});

// 11. Store Settings (singleton row id='default')
export const storeSettings = pgTable('store_settings', {
  id: text('id').primaryKey(),
  config: jsonb('config').$type<StoreSettings>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 12. Coupons
export const coupons = pgTable(
  'coupons',
  {
    code: text('code').primaryKey(),
    discountBdt: integer('discount_bdt').notNull(),
    minSubtotalBdt: integer('min_subtotal_bdt').notNull().default(0),
    label: text('label').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('coupons_active_idx').on(t.active)]
);

// 13. Customers
export const customers = pgTable(
  'customers',
  {
    id: text('id').primaryKey(),
    phone: text('phone'),
    name: text('name').notNull().default('Valued Customer'),
    email: text('email'),
    passwordHash: text('password_hash'),
    googleSub: text('google_sub'),
    avatarUrl: text('avatar_url'),
    walletBalanceBdt: integer('wallet_balance_bdt').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('customers_phone_uidx').on(t.phone),
    uniqueIndex('customers_email_uidx').on(t.email),
    uniqueIndex('customers_google_sub_uidx').on(t.googleSub),
  ]
);

// 14. Customer Addresses
export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    label: text('label').notNull().default('Home'),
    recipientName: text('recipient_name').notNull(),
    phone: text('phone').notNull(),
    district: text('district').notNull(),
    upazila: text('upazila').notNull(),
    address: text('address').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('customer_addresses_customer_idx').on(t.customerId)]
);

// 15. Admin Users
export const adminUsers = pgTable(
  'admin_users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    role: text('role').notNull().default('owner'), // owner | manager | catalog_editor | call_agent | warehouse
    passwordHash: text('password_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    useCustomPermissions: boolean('use_custom_permissions').notNull().default(false),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('admin_users_email_uidx').on(t.email)]
);

// 16. Sessions (SHA-256 hashed tokens only — never store plaintext tokens)
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    kind: text('kind').notNull(), // 'customer' | 'admin'
    subjectId: text('subject_id').notNull(),
    role: text('role'),
    phone: text('phone'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sessions_subject_idx').on(t.kind, t.subjectId),
    index('sessions_expires_idx').on(t.expiresAt),
  ]
);

// 17. Customer OTP Challenges (hashed codes with TTL)
export const otpChallenges = pgTable(
  'otp_challenges',
  {
    phone: text('phone').primaryKey(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('otp_challenges_expires_idx').on(t.expiresAt)]
);

// 18. Orders
export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    orderNo: text('order_no').notNull(),
    customerId: text('customer_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    cartHash: text('cart_hash').notNull().default(''),
    channel: text('channel').notNull().default('storefront'),
    customerName: text('customer_name').notNull(),
    phone: text('phone').notNull(),
    phoneE164: text('phone_e164').notNull(),
    district: text('district').notNull(),
    upazila: text('upazila').notNull(),
    address: text('address').notNull(),
    deliveryZone: text('delivery_zone').notNull(),
    subtotalBdt: integer('subtotal_bdt').notNull(),
    comboDiscountBdt: integer('combo_discount_bdt').notNull().default(0),
    couponDiscountBdt: integer('coupon_discount_bdt').notNull().default(0),
    prepaidDiscountBdt: integer('prepaid_discount_bdt').notNull().default(0),
    deliveryFeeBdt: integer('delivery_fee_bdt').notNull().default(0),
    totalBdt: integer('total_bdt').notNull(),
    advanceRequiredBdt: integer('advance_required_bdt').notNull().default(0),
    paymentMethod: text('payment_method').notNull().default('cod'),
    paymentStatus: text('payment_status').notNull().default('unpaid'),
    paymentGatewayNote: text('payment_gateway_note'),
    status: text('status').notNull().default('pending'),
    riskScore: integer('risk_score').notNull().default(14),
    riskLevel: text('risk_level').notNull().default('low'),
    courierSuccessRatePct: integer('courier_success_rate_pct').notNull().default(92),
    courierProvider: text('courier_provider'),
    consignmentId: text('consignment_id'),
    returnReason: text('return_reason'),
    rtoLossBdt: integer('rto_loss_bdt'),
    stockRestockedAt: timestamp('stock_restocked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('orders_order_no_uidx').on(t.orderNo),
    uniqueIndex('orders_idempotency_key_uidx').on(t.idempotencyKey),
    index('orders_customer_id_created_idx').on(t.customerId, t.createdAt),
    index('orders_phone_created_idx').on(t.phone, t.createdAt),
    index('orders_status_created_idx').on(t.status, t.createdAt),
    index('orders_phone_cart_created_idx').on(t.phone, t.cartHash, t.createdAt),
  ]
);

// 19. Order Items
export const orderItems = pgTable(
  'order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id').notNull(),
    productSlug: text('product_slug').notNull(),
    titleEn: text('title_en').notNull(),
    titleBn: text('title_bn').notNull(),
    variantId: text('variant_id').notNull(),
    variantLabel: text('variant_label').notNull(),
    imageUrl: text('image_url'),
    visualPreset: text('visual_preset').notNull().default('bag'),
    unitPriceBdt: integer('unit_price_bdt').notNull(),
    costPriceBdt: integer('cost_price_bdt').notNull().default(0),
    qty: integer('qty').notNull(),
    weightGrams: integer('weight_grams').notNull().default(350),
    availability: text('availability'),
    freeDelivery: boolean('free_delivery').notNull().default(false),
    comboTierId: text('combo_tier_id'),
    comboDiscountBdt: integer('combo_discount_bdt').notNull().default(0),
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    index('order_items_variant_idx').on(t.variantId),
  ]
);

// 20. Order Call Logs
export const orderCallLogs = pgTable(
  'order_call_logs',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    actor: text('actor').notNull(),
    outcome: text('outcome').notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('order_call_logs_order_idx').on(t.orderId, t.createdAt)]
);

// 21. Incomplete Checkouts
export const incompleteCheckouts = pgTable(
  'incomplete_checkouts',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    phone: text('phone').notNull(),
    customerName: text('customer_name').notNull().default(''),
    district: text('district').notNull().default('Dhaka'),
    upazila: text('upazila').notNull().default(''),
    address: text('address').notNull().default(''),
    items: jsonb('items').$type<CartItem[]>().notNull().default(sql`'[]'::jsonb`),
    estimatedTotalBdt: integer('estimated_total_bdt').notNull().default(0),
    convertedOrderNo: text('converted_order_no'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('incomplete_checkouts_phone_idx').on(t.phone, t.updatedAt),
    index('incomplete_checkouts_session_idx').on(t.sessionId),
  ]
);

// 22. Stock Movements (Immutable Ledger)
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: text('id').primaryKey(),
    productId: text('product_id').notNull(),
    productTitle: text('product_title').notNull(),
    variantId: text('variant_id').notNull(),
    variantSku: text('variant_sku').notNull(),
    deltaQty: integer('delta_qty').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    reason: text('reason').notNull(),
    refOrderNo: text('ref_order_no'),
    actor: text('actor').notNull(),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('stock_movements_variant_created_idx').on(t.variantId, t.createdAt),
    index('stock_movements_created_idx').on(t.createdAt),
  ]
);

// 23. Courier Shipments
export const courierShipments = pgTable(
  'courier_shipments',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    orderNo: text('order_no').notNull(),
    provider: text('provider').notNull(),
    consignmentId: text('consignment_id').notNull(),
    trackingCode: text('tracking_code'),
    status: text('status').notNull().default('handed_to_courier'),
    courierStatusRaw: text('courier_status_raw'),
    deliveryFeeBdt: integer('delivery_fee_bdt'),
    codAmountBdt: integer('cod_amount_bdt'),
    rawResponse: jsonb('raw_response').$type<Record<string, unknown> | null>(),
    lastWebhookEventId: text('last_webhook_event_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('courier_shipments_order_idx').on(t.orderId),
    index('courier_shipments_consignment_idx').on(t.consignmentId),
    index('courier_shipments_tracking_idx').on(t.trackingCode),
  ]
);

// 24. COD Settlement Batches
export const codSettlementBatches = pgTable(
  'cod_settlement_batches',
  {
    id: text('id').primaryKey(),
    batchCode: text('batch_code').notNull(),
    courierProvider: text('courier_provider').notNull(),
    orderCount: integer('order_count').notNull(),
    grossCodBdt: integer('gross_cod_bdt').notNull(),
    courierFeeBdt: integer('courier_fee_bdt').notNull(),
    codChargeBdt: integer('cod_charge_bdt').notNull(),
    netPayoutBdt: integer('net_payout_bdt').notNull(),
    status: text('status').notNull().default('reconciled'),
    settledAt: timestamp('settled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('cod_settlement_batches_code_uidx').on(t.batchCode)]
);

// 25. Support Tickets
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: text('id').primaryKey(),
    ticketNo: text('ticket_no').notNull(),
    userPhone: text('user_phone').notNull(),
    customerName: text('customer_name').notNull(),
    subject: text('subject').notNull(),
    orderNo: text('order_no'),
    category: text('category').notNull().default('general'),
    message: text('message').notNull(),
    status: text('status').notNull().default('open'),
    adminReply: text('admin_reply'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('support_tickets_no_uidx').on(t.ticketNo),
    index('support_tickets_phone_idx').on(t.userPhone, t.createdAt),
  ]
);

// 26. Contact Inquiries
export const contactInquiries = pgTable(
  'contact_inquiries',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email').notNull().default(''),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('contact_inquiries_created_idx').on(t.createdAt)]
);

// 27. Idempotency Keys
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    key: text('key').primaryKey(),
    scope: text('scope').notNull(), // 'order' | 'webhook_steadfast' | 'webhook_pathao'
    resourceId: text('resource_id').notNull(),
    responseBody: jsonb('response_body').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('idempotency_keys_expires_idx').on(t.expiresAt)]
);

// 28. Fraud Blocklist
export const fraudBlocklist = pgTable(
  'fraud_blocklist',
  {
    id: text('id').primaryKey(),
    phoneLocal: text('phone_local').notNull(),
    level: text('level').notNull().default('blocked'), // 'high' | 'blocked'
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('fraud_blocklist_phone_uidx').on(t.phoneLocal)]
);

// 29. Domain Events Outbox (DB -> Meilisearch & async hooks)
export const domainEventsOutbox = pgTable(
  'domain_events_outbox',
  {
    id: serial('id').primaryKey(),
    eventType: text('event_type').notNull(), // 'product.upserted' | 'product.deleted' | 'cache.purge'
    aggregateId: text('aggregate_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('domain_events_outbox_pending_idx').on(t.processedAt, t.createdAt)]
);

// 30. Rate Limit Buckets (PostgreSQL-backed TTL rate limiter)
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').primaryKey(),
    count: integer('count').notNull().default(1),
    resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('rate_limit_buckets_reset_idx').on(t.resetAt)]
);
