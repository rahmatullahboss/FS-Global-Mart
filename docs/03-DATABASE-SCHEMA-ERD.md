# 03 — Database Schema & ERD (PostgreSQL 19 + Drizzle ORM)

All persistent state lives in PostgreSQL 19 (`server/db/schema.ts`, initial SQL migration in `drizzle/0000_initial.sql`). File-based JSON persistence has been completely eliminated.

## Normalized Tables (30 Tables)
1. **Catalog & Merchandising**
   - `categories` (`id`, `slug UNIQUE`, `name_en`, `name_bn`, `icon`, `sort_order`, `is_active`)
   - `subcategories` (`id`, `category_id FK`, `slug UNIQUE`, `name_en`, `name_bn`, `sort_order`)
   - `brands` (`id`, `slug UNIQUE`, `name_en`, `name_bn`, `logo_url`)
   - `products` (`id`, `slug UNIQUE`, `category_id FK`, `subcategory_id FK`, `brand_id FK`, `title_en`, `title_bn`, `short_desc_en`, `short_desc_bn`, `description_en`, `description_bn`, `price_bdt`, `compare_at_bdt`, `cost_bdt`, `status`, `availability`, `is_featured`, `is_trending`, `is_flash_sale`, `free_delivery`, `sold_count`, `rating_avg`, `review_count`, `banglish_tokens`, `specs_json JSONB`, `created_at`, `updated_at`)
   - `product_variants` (`id`, `product_id FK`, `sku UNIQUE`, `size`, `color`, `label`, `price_bdt`, `compare_at_bdt`, `cost_bdt`, `stock_qty CHECK (stock_qty >= 0)`, `low_stock_threshold`, `is_active`)
   - `product_media` (`id`, `product_id FK`, `url`, `card_url`, `thumb_url`, `alt_en`, `alt_bn`, `sort_order`, `is_primary`)
   - `combo_tiers` (`id`, `product_id FK`, `min_qty`, `discount_bdt`, `label_en`, `label_bn`)
   - `product_reviews` (`id`, `product_id FK`, `customer_name`, `rating`, `comment`, `verified_purchase`, `created_at`)
   - `hero_slides` (`id`, `title_en`, `title_bn`, `subtitle_en`, `subtitle_bn`, `badge_en`, `badge_bn`, `cta_en`, `cta_bn`, `cta_link`, `image_url`, `sort_order`, `is_active`)
   - `store_settings` (`id`, `payload JSONB`, `updated_at`)
   - `coupons` (`id`, `code UNIQUE`, `type`, `value`, `min_order_bdt`, `max_discount_bdt`, `active`, `usage_count`, `usage_limit`, `expires_at`, `description_en`, `description_bn`)

2. **Identity, Sessions & RBAC**
   - `customers` (`id`, `phone UNIQUE`, `name`, `email`, `password_hash`, `created_at`, `updated_at`)
   - `customer_addresses` (`id`, `customer_id FK`, `label`, `district`, `upazila`, `address`, `is_default`)
   - `admin_users` (`id`, `name`, `email UNIQUE`, `password_hash`, `role` (`owner` | `manager` | `staff`), `is_active`, `created_at`)
   - `sessions` (`id`, `token_hash UNIQUE` (SHA-256 only), `principal_type` (`admin` | `customer`), `principal_id`, `expires_at`, `created_at`)

3. **Orders, Inventory & Anti-Fraud**
   - `orders` (`id`, `order_no UNIQUE`, `channel`, `customer_id`, `customer_name`, `phone`, `district`, `upazila`, `address`, `delivery_zone`, `payment_method`, `payment_status`, `status`, `subtotal_bdt`, `combo_discount_bdt`, `coupon_code`, `coupon_discount_bdt`, `delivery_fee_bdt`, `total_bdt`, `risk_score`, `risk_level`, `risk_reasons JSONB`, `courier`, `tracking_code`, `consignment_id`, `stock_restocked`, `cart_hash`, `created_at`, `updated_at`)
   - `order_items` (`id`, `order_id FK`, `product_id`, `variant_id`, `sku`, `title_en`, `title_bn`, `variant_label`, `unit_price_bdt`, `qty`, `combo_discount_bdt`, `line_total_bdt`, `image`)
   - `order_call_logs` (`id`, `order_id FK`, `actor`, `outcome`, `note`, `created_at`)
   - `incomplete_checkouts` (`id`, `phone`, `customer_name`, `district`, `upazila`, `address`, `items JSONB`, `total_bdt`, `source`, `status`, `updated_at`, `created_at`)
   - `stock_movements` (`id`, `variant_id FK`, `product_id`, `sku`, `delta`, `balance_after`, `reason`, `reference_id`, `actor`, `note`, `created_at`)
   - `idempotency_keys` (`key PK`, `order_id`, `response_json JSONB`, `created_at`)
   - `fraud_blocklist` (`id`, `phone UNIQUE`, `reason`, `added_by`, `created_at`)

4. **Courier, COD Settlement, Support & Infrastructure**
   - `courier_shipments` (`id`, `order_id FK`, `courier`, `consignment_id`, `tracking_code`, `status`, `cod_amount_bdt`, `delivery_fee_bdt`, `raw_response JSONB`, `created_at`, `updated_at`)
   - `courier_webhook_events` (`id`, `courier`, `event_hash UNIQUE`, `consignment_id`, `order_no`, `status`, `payload JSONB`, `processed_at`)
   - `cod_settlement_batches` (`id`, `courier`, `batch_ref`, `total_cod_bdt`, `courier_fee_bdt`, `net_payout_bdt`, `order_count`, `status`, `settled_at`, `created_at`)
   - `support_tickets` (`id`, `ticket_no UNIQUE`, `order_no`, `phone`, `subject`, `message`, `status`, `resolution_note`, `created_at`, `updated_at`)
   - `contact_inquiries` (`id`, `name`, `phone`, `email`, `message`, `status`, `created_at`)
   - `rate_limit_buckets` (`key PK`, `count`, `reset_at`)
   - `domain_events_outbox` (`id`, `event_type`, `aggregate_id`, `payload JSONB`, `status`, `attempts`, `last_error`, `created_at`, `processed_at`)

## Key Indexes (20,000+ SKU Performance)
- `products(category_id, status, created_at DESC, id DESC)` — Composite B-Tree cursor/listing index
- `products(slug)` — Unique B-Tree lookup
- `products USING GIN (specs_json)` — JSONB specification filtering
- `product_variants(product_id)` & `product_variants(sku)` — Fast hydration & SKU lookup
- `orders(phone, created_at DESC)` — Customer history & duplicate cooldown checks
- `orders(status, created_at DESC)` — Admin queue pagination
- `stock_movements(variant_id, created_at DESC)` — Immutable stock audit ledger
- `domain_events_outbox(status, created_at ASC)` — Outbox polling for Meilisearch sync
