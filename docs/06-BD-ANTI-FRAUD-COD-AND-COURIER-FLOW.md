# 06 — BD Anti-Fraud, COD Integrity & Live Courier Flow

## 1. Atomic Inventory & Oversell Prevention (`server/services/orders.ts`)
1. **Variant Aggregation:** Duplicate `variantId` line items in a checkout payload are summed before locking so a buyer cannot bypass stock limits with split lines.
2. **Deadlock-Free Row Locking:** Inside a single PostgreSQL transaction, checkout runs `SELECT ... FROM product_variants WHERE id = ANY($1) ORDER BY id ASC FOR UPDATE`, verifies `stock_qty >= requestedQty`, and decrements stock with database-enforced `CHECK (stock_qty >= 0)`.
3. **Idempotency & Cooldown:** Persists `idempotency_keys` atomically in PostgreSQL (replaying exact order responses without double-deducting stock) and enforces a **3-minute duplicate cooldown** for identical normalized BD phone + identical cart hash (`cart_hash`).
4. **Idempotent Auto-Restock:** Transitioning an order to `cancelled` or `returned` (via Admin UI or Courier Webhook) checks `orders.stock_restocked = false`, restores exact variant quantities inside a transaction, appends immutable `stock_movements` ledger rows, and flips `stock_restocked = true` so repeated status toggles never double-restock.

## 2. Database-Driven Anti-Fraud & Bot Protection
- **Zero Hardcoded Dummy Lists:** Legacy hardcoded risky phone sets and hardcoded coupons were removed from `src/shared/bd.ts`.
- **DB-Backed Risk Engine (`server/services/risk.ts`):** Evaluates normalized BD phone (`^01[3-9]\d{8}$`) against PostgreSQL `fraud_blocklist`, historical `returned`/`cancelled` counts, 24h order velocity, address completeness, and order total.
- **Bot & Abuse Defenses (`server/middleware/rateLimit.ts`):** PostgreSQL-backed TTL rate limiting (`rate_limit_buckets`), honeypot field validation, and Cloudflare Turnstile server-side verification (`TURNSTILE_SECRET_KEY`).
- **Lead Recovery:** Both `CheckoutPage.tsx` and `LandingFunnelView.tsx` debounce-capture valid BD phone leads to `incomplete_checkouts` for outbound call confirmation.

## 3. Live Courier Integrations (`server/services/couriers.ts`)
No fake tracking numbers or mock dispatches exist. Unconfigured providers return explicit `503` configuration errors.
- **Steadfast Courier (Packzy API):** Live `POST https://portal.packzy.com/api/v1/create_order` with `Api-Key` and `Secret-Key` headers; stores returned `consignment_id` and `tracking_code` in `courier_shipments` and `orders`.
- **Pathao Courier (Hermes API):** Live OAuth2 token acquisition/refresh (`POST /aladdin/api/v1/issue-token`), live parcel booking (`POST /aladdin/api/v1/orders` omitting unset optional location IDs), and live rate quotes (`POST /aladdin/api/v1/merchant/price-plan`).
- **RedX & Own Rider:** Live RedX parcel booking when configured, plus explicit `own_rider` manual mode for local in-house delivery.

## 4. Verified Courier Webhooks (`server/routes/webhooks.ts`)
- **Steadfast:** Verifies `Authorization: Bearer <STEADFAST_WEBHOOK_TOKEN>`, deduplicates via `courier_webhook_events.event_hash`, updates order status, triggers idempotent auto-restock on `returned`, and returns HTTP `200` `{ status: "success", message: "Webhook received successfully." }`.
- **Pathao:** Verifies `X-Pathao-Signature` against `PATHAO_WEBHOOK_SECRET`, returns HTTP `202` with `X-Pathao-Merchant-Webhook-Integration-Secret` on `webhook_integration` handshake, and processes delivery/return events idempotently with auto-restock.

## 5. Live BD SMS Adapters (`server/services/sms.ts`)
- Supports **BulkSMSBD** (`https://bulksmsbd.net/api/smsapi`, verifying response code `202`) and **SSL Wireless** (`https://smsplus.sslwireless.com/api/v3/send-sms`). Never logs fake success when credentials are missing.
