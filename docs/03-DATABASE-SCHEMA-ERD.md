# 03. Database Schema & ERD — PostgreSQL 19 (PG18+ Compatible) + Drizzle ORM

> **Why PostgreSQL 18/19:** Uses native time-ordered **`uuidv7()`** primary keys (zero random UUIDv4 B-tree fragmentation across 20,000+ SKUs / 100,000+ variants), **Asynchronous I/O (`io_method = io_uring`)**, **LZ4 default TOAST compression**, **PG19 `INSERT ... ON CONFLICT DO SELECT`** for single-roundtrip atomic idempotency, **`REPACK (CONCURRENTLY)`** zero-lock bloat cleanup, and **`WAIT FOR LSN`** for read-replica consistency.

## 1. Core Entity Relationships

```
categories ──< products ──< product_variants ──< stock_movements (append-only ledger)
                  │                │
                  ├──< combo_tiers ├──< combo_items (bundle constituents)
                  └──< product_media

customers ──< orders ──< order_items
    │            ├──< order_call_logs
    │            ├──< courier_shipments ──< cod_settlement_lines
    │            └──< return_records (mandatory RTO reason)
    └──< incomplete_checkouts

users (RBAC) ──< audit_logs
domain_events_outbox ──> Cloudflare Queue
gateway_credentials (AES-256-GCM encrypted)
```

## 2. Key Tables & Indexing Strategy (20,000+ SKUs / 100,000+ Variants)

### `products`
- Primary key: **`id uuid PRIMARY KEY DEFAULT uuidv7()`** (PG18+ native, sequential B-tree inserts).
- Columns: `slug text UNIQUE`, `title_en text`, `title_bn text`, `category_id uuid FK`, `brand_id uuid FK`, `product_type enum('simple','variable','digital','combo')`, `description_html text`, `size_chart_json jsonb`, `video_url text`, `specs_json jsonb`, `min_price_bdt int`, `max_price_bdt int`, `rating_avg numeric(3,2)`, `sold_count int`, `repurchase_pct smallint`, `free_delivery bool`, `status enum('draft','active','archived')`, `created_at timestamptz`, `updated_at timestamptz`.
- Indexes:
  - `idx_products_cat_status_created` (`category_id`, `status`, `created_at DESC`, `id DESC`) — zero-`OFFSET` cursor pagination.
  - `idx_products_specs_gin` (`USING GIN (specs_json jsonb_path_ops)`).
  - Partial index `idx_products_active` (`WHERE status = 'active'`).

### `product_variants`
- Columns: `id uuid PRIMARY KEY DEFAULT uuidv7()`, `product_id uuid FK`, `sku text UNIQUE`, `attributes_json jsonb`, `price_bdt int`, `compare_at_bdt int`, `cost_price_bdt int`, `weight_grams int`, `stock_qty int CHECK (stock_qty >= 0)`, `reserved_qty int DEFAULT 0`, `is_active bool`.
- Lock ordering invariant: Checkout ALWAYS executes `SELECT id, stock_qty, price_bdt, cost_price_bdt FROM product_variants WHERE id = ANY($1) ORDER BY id ASC FOR UPDATE`.

### `idempotency_keys` (PG19 Single-Roundtrip Atomic Pattern)
```sql
INSERT INTO idempotency_keys (key, response_json)
VALUES ($1, NULL)
ON CONFLICT (key) DO SELECT
RETURNING key, response_json;
```
Eliminates extra `SELECT` roundtrips over Hyperdrive during high-concurrency Eid flash sales.

### `stock_movements` (Strict Inventory Ledger)
- Columns: `id uuid PRIMARY KEY DEFAULT uuidv7()`, `variant_id uuid FK`, `delta_qty int`, `balance_after int`, `reason enum('online_sale','pos_sale','return_restock','damage','purchase_in','manual_adjust')`, `ref_order_id uuid NULL`, `actor_user_id uuid NULL`, `note text`, `created_at timestamptz`.
- Index: `idx_stock_movements_variant_time` (`variant_id`, `created_at DESC`).

### `orders`, `incomplete_checkouts`, `return_records`, `cod_settlement_batches`
- All PKs use **`uuidv7()`** so chronological scans (`ORDER BY id DESC`) align naturally with `created_at DESC`.
- `orders`: tracks `order_no`, `idempotency_key UNIQUE`, `channel`, `phone_e164`, `delivery_zone`, `subtotal_bdt`, `combo_discount_bdt`, `coupon_discount_bdt`, `prepaid_discount_bdt`, `delivery_fee_bdt`, `total_bdt`, `advance_required_bdt`, `payment_method`, `risk_score`, `risk_level`, `courier_provider`, `consignment_id`.
- `incomplete_checkouts`: debounced save on valid BD phone (`^(\+?88)?01[3-9]\d{8}$`).
- `return_records`: mandatory `return_reason` (`wrong_number`, `customer_refused`, `size_mismatch`, `damaged`, `late_delivery`, `fake_order`) + `rto_shipping_loss_bdt`.
- `cod_settlement_batches`: expected COD vs. courier fees vs. 1% COD charge vs. actual bank payout.

## 3. Maintenance (PG19 Zero-Lock)
- Run `REPACK (CONCURRENTLY) orders;` and `REPACK (CONCURRENTLY) stock_movements;` quarterly instead of blocking `VACUUM FULL`.
- Export analytics snapshots with native PG19 `COPY (...) TO STDOUT (FORMAT json)`.
