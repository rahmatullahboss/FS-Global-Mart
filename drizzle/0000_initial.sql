-- FS Global Mart — Phase 1 Production PostgreSQL 19 Schema
-- Idempotent initial migration with composite B-Tree, GIN, and pg_trgm indexes

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_bn TEXT NOT NULL,
  icon_key TEXT NOT NULL DEFAULT 'bags',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS categories_slug_uidx ON categories (slug);

CREATE TABLE IF NOT EXISTS subcategories (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_bn TEXT NOT NULL,
  image_url TEXT,
  visual_preset TEXT NOT NULL DEFAULT 'bag',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS subcategories_slug_uidx ON subcategories (slug);
CREATE INDEX IF NOT EXISTS subcategories_category_idx ON subcategories (category_id);

CREATE TABLE IF NOT EXISTS brands (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  logo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS brands_slug_uidx ON brands (slug);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  subcategory_id TEXT REFERENCES subcategories(id) ON DELETE SET NULL,
  brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  brand_name TEXT NOT NULL,
  image_url TEXT,
  visual_preset TEXT NOT NULL DEFAULT 'bag',
  price_bdt INTEGER NOT NULL,
  compare_at_bdt INTEGER,
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 4.80,
  review_count INTEGER NOT NULL DEFAULT 0,
  sold_count INTEGER NOT NULL DEFAULT 0,
  repurchase_pct INTEGER NOT NULL DEFAULT 82,
  origin_tag TEXT NOT NULL DEFAULT 'Ready Stock BD',
  lead_time_days TEXT NOT NULL DEFAULT '24–48h Dispatch',
  availability TEXT NOT NULL DEFAULT 'ready_stock',
  status TEXT NOT NULL DEFAULT 'active',
  is_premium_seller BOOLEAN NOT NULL DEFAULT FALSE,
  is_new BOOLEAN NOT NULL DEFAULT FALSE,
  free_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  flash_sale BOOLEAN NOT NULL DEFAULT FALSE,
  description_en TEXT NOT NULL DEFAULT '',
  description_bn TEXT NOT NULL DEFAULT '',
  banglish_tokens JSONB NOT NULL DEFAULT '[]'::jsonb,
  size_chart JSONB,
  specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  seller JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS products_slug_uidx ON products (slug);
CREATE INDEX IF NOT EXISTS products_category_status_created_idx ON products (category_id, status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS products_status_sold_idx ON products (status, sold_count DESC);
CREATE INDEX IF NOT EXISTS products_status_price_idx ON products (status, price_bdt);
CREATE INDEX IF NOT EXISTS products_specs_gin_idx ON products USING GIN (specs);
CREATE INDEX IF NOT EXISTS products_banglish_gin_idx ON products USING GIN (banglish_tokens);
CREATE INDEX IF NOT EXISTS products_title_trgm_idx ON products USING GIN ((title_en || ' ' || title_bn || ' ' || brand_name) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  label TEXT NOT NULL,
  size TEXT,
  color TEXT,
  price_bdt INTEGER NOT NULL,
  compare_at_bdt INTEGER,
  cost_price_bdt INTEGER NOT NULL DEFAULT 0,
  stock_qty INTEGER NOT NULL DEFAULT 0 CONSTRAINT product_variants_stock_non_negative CHECK (stock_qty >= 0),
  weight_grams INTEGER NOT NULL DEFAULT 350,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_sku_uidx ON product_variants (sku);
CREATE INDEX IF NOT EXISTS product_variants_product_idx ON product_variants (product_id);
CREATE INDEX IF NOT EXISTS product_variants_size_color_idx ON product_variants (size, color);

CREATE TABLE IF NOT EXISTS product_media (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  thumb_url TEXT,
  alt_text TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS product_media_product_sort_idx ON product_media (product_id, sort_order);

CREATE TABLE IF NOT EXISTS combo_tiers (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL,
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL,
  discount_bdt INTEGER NOT NULL DEFAULT 0,
  free_delivery BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS combo_tiers_product_idx ON combo_tiers (product_id);

CREATE TABLE IF NOT EXISTS product_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL CONSTRAINT product_reviews_rating_range CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  verified_purchase BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS product_reviews_product_created_idx ON product_reviews (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hero_slides (
  id TEXT PRIMARY KEY,
  eyebrow_en TEXT NOT NULL DEFAULT '',
  eyebrow_bn TEXT NOT NULL DEFAULT '',
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL,
  subtitle_en TEXT NOT NULL DEFAULT '',
  subtitle_bn TEXT NOT NULL DEFAULT '',
  cta_label_en TEXT NOT NULL DEFAULT 'Shop Now',
  cta_label_bn TEXT NOT NULL DEFAULT 'এখনই কিনুন',
  cta_path TEXT NOT NULL DEFAULT '/shop',
  secondary_label_en TEXT NOT NULL DEFAULT 'Categories',
  secondary_label_bn TEXT NOT NULL DEFAULT 'ক্যাটাগরি',
  secondary_path TEXT NOT NULL DEFAULT '/categories',
  image_url TEXT,
  bg_tone TEXT NOT NULL DEFAULT 'from-[#06718B] via-[#045C73] to-[#0B3C49]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hero_slides_active_sort_idx ON hero_slides (active, sort_order);

CREATE TABLE IF NOT EXISTS video_reels (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  duration TEXT NOT NULL,
  views_label TEXT NOT NULL,
  category_name TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  visual_preset TEXT NOT NULL DEFAULT 'bag',
  image_url TEXT,
  summary TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS store_settings (
  id TEXT PRIMARY KEY,
  config JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  discount_bdt INTEGER NOT NULL,
  min_subtotal_bdt INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS coupons_active_idx ON coupons (active);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Valued Customer',
  email TEXT NOT NULL DEFAULT '',
  wallet_balance_bdt INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_uidx ON customers (phone);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Home',
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  district TEXT NOT NULL,
  upazila TEXT NOT NULL,
  address TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS customer_addresses_customer_idx ON customer_addresses (customer_id);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_uidx ON admin_users (email);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  role TEXT,
  phone TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_subject_idx ON sessions (kind, subject_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS otp_challenges (
  phone TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS otp_challenges_expires_idx ON otp_challenges (expires_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_no TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  cart_hash TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT 'storefront',
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  district TEXT NOT NULL,
  upazila TEXT NOT NULL,
  address TEXT NOT NULL,
  delivery_zone TEXT NOT NULL,
  subtotal_bdt INTEGER NOT NULL,
  combo_discount_bdt INTEGER NOT NULL DEFAULT 0,
  coupon_discount_bdt INTEGER NOT NULL DEFAULT 0,
  prepaid_discount_bdt INTEGER NOT NULL DEFAULT 0,
  delivery_fee_bdt INTEGER NOT NULL DEFAULT 0,
  total_bdt INTEGER NOT NULL,
  advance_required_bdt INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cod',
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_gateway_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  risk_score INTEGER NOT NULL DEFAULT 14,
  risk_level TEXT NOT NULL DEFAULT 'low',
  courier_success_rate_pct INTEGER NOT NULL DEFAULT 92,
  courier_provider TEXT,
  consignment_id TEXT,
  return_reason TEXT,
  rto_loss_bdt INTEGER,
  stock_restocked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_order_no_uidx ON orders (order_no);
CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_key_uidx ON orders (idempotency_key);
CREATE INDEX IF NOT EXISTS orders_phone_created_idx ON orders (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_phone_cart_created_idx ON orders (phone, cart_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_bn TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  image_url TEXT,
  visual_preset TEXT NOT NULL DEFAULT 'bag',
  unit_price_bdt INTEGER NOT NULL,
  cost_price_bdt INTEGER NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL,
  weight_grams INTEGER NOT NULL DEFAULT 350,
  availability TEXT,
  free_delivery BOOLEAN NOT NULL DEFAULT FALSE,
  combo_tier_id TEXT,
  combo_discount_bdt INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_variant_idx ON order_items (variant_id);

CREATE TABLE IF NOT EXISTS order_call_logs (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  outcome TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS order_call_logs_order_idx ON order_call_logs (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS incomplete_checkouts (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT 'Dhaka',
  upazila TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_total_bdt INTEGER NOT NULL DEFAULT 0,
  converted_order_no TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS incomplete_checkouts_phone_idx ON incomplete_checkouts (phone, updated_at DESC);
CREATE INDEX IF NOT EXISTS incomplete_checkouts_session_idx ON incomplete_checkouts (session_id);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  variant_sku TEXT NOT NULL,
  delta_qty INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_order_no TEXT,
  actor TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stock_movements_variant_created_idx ON stock_movements (variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stock_movements_created_idx ON stock_movements (created_at DESC);

CREATE TABLE IF NOT EXISTS courier_shipments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_no TEXT NOT NULL,
  provider TEXT NOT NULL,
  consignment_id TEXT NOT NULL,
  tracking_code TEXT,
  status TEXT NOT NULL DEFAULT 'handed_to_courier',
  courier_status_raw TEXT,
  delivery_fee_bdt INTEGER,
  cod_amount_bdt INTEGER,
  raw_response JSONB,
  last_webhook_event_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS courier_shipments_order_idx ON courier_shipments (order_id);
CREATE INDEX IF NOT EXISTS courier_shipments_consignment_idx ON courier_shipments (consignment_id);
CREATE INDEX IF NOT EXISTS courier_shipments_tracking_idx ON courier_shipments (tracking_code);

CREATE TABLE IF NOT EXISTS cod_settlement_batches (
  id TEXT PRIMARY KEY,
  batch_code TEXT NOT NULL,
  courier_provider TEXT NOT NULL,
  order_count INTEGER NOT NULL,
  gross_cod_bdt INTEGER NOT NULL,
  courier_fee_bdt INTEGER NOT NULL,
  cod_charge_bdt INTEGER NOT NULL,
  net_payout_bdt INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'reconciled',
  settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS cod_settlement_batches_code_uidx ON cod_settlement_batches (batch_code);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  ticket_no TEXT NOT NULL,
  user_phone TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  order_no TEXT,
  category TEXT NOT NULL DEFAULT 'general',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  admin_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_no_uidx ON support_tickets (ticket_no);
CREATE INDEX IF NOT EXISTS support_tickets_phone_idx ON support_tickets (user_phone, created_at DESC);

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS contact_inquiries_created_idx ON contact_inquiries (created_at DESC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idempotency_keys_expires_idx ON idempotency_keys (expires_at);

CREATE TABLE IF NOT EXISTS fraud_blocklist (
  id TEXT PRIMARY KEY,
  phone_local TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'blocked',
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fraud_blocklist_phone_uidx ON fraud_blocklist (phone_local);

CREATE TABLE IF NOT EXISTS domain_events_outbox (
  id SERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS domain_events_outbox_pending_idx ON domain_events_outbox (processed_at, created_at);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limit_buckets_reset_idx ON rate_limit_buckets (reset_at);
