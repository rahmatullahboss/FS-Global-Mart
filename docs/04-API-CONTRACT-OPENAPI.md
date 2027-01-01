# 04. API Contract & OpenAPI 3.1 Specification (`/api/v1/*`)

## 1. Universal Envelope & Headers
Every endpoint returns a consistent JSON envelope:
```json
{
  "success": true,
  "data": { ... },
  "meta": { "nextCursor": "eyJ...", "hasMore": true },
  "error": null
}
```
Error envelope:
```json
{
  "success": false,
  "data": null,
  "error": { "code": "INSUFFICIENT_STOCK", "message": "Requested quantity exceeds stock", "details": { "variantId": "..." } }
}
```
- **Dual Auth Transport:** Accepts both `HttpOnly; Secure; SameSite=Lax` cookies (Web) and `Authorization: Bearer <access_jwt>` (Flutter / React Native).
- **Idempotency:** `POST /api/v1/checkout` requires `Idempotency-Key: <uuid>`. Duplicate keys within 24h replay the original response without double-charging or double-deducting stock.
- **Health / Readiness:** `GET /api/v1/readyz` (Bearer token protected) validates Hyperdrive Postgres `SELECT 1`, Meilisearch `/health`, and R2 head ping.

## 2. Storefront & Public Endpoints
| Method | Path | Rate Limit | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/v1/storefront/bootstrap` | `RL_STANDARD` | Batched homepage payload (categories, hero, featured, combos, flash sale) for zero-hop `BACKEND_API` hydration. |
| `GET` | `/api/v1/products` | `RL_STANDARD` | Cursor pagination (`?cursor=&limit=24&category=&sort=&minPrice=&maxPrice=&inStock=1`). Zero `OFFSET`. |
| `GET` | `/api/v1/products/:slug` | `RL_STANDARD` | Full PDP with variants, combo tiers, size chart, zone shipping rates. |
| `GET` | `/api/v1/search` | `RL_STANDARD` | Proxied to Meilisearch via HTTP VPC Service with Bangla–Banglish synonyms & facets. |
| `GET` | `/api/v1/landing-pages/:slug` | `RL_STANDARD` | Live funnel page blocks + hydrated live product stock/combo tiers. |
| `POST` | `/api/v1/checkout/incomplete` | `RL_STANDARD` | Debounced abandoned cart/lead capture once valid BD phone is supplied. |
| `POST` | `/api/v1/checkout` | `RL_STRICT` | Atomic transaction (`SELECT FOR UPDATE` + Turnstile + risk score + partial COD rule + outbox event). |
| `POST` | `/api/v1/payments/initiate` | `RL_STRICT` | Accepts `platform: "web" \| "mobile"` and custom deep-link `returnScheme` for mobile WebViews. |
| `GET` | `/api/v1/orders/track` | `RL_STANDARD` | Lookup by `?orderNo=&phone=` returning status pipeline timeline & courier consignment. |

## 3. Auth & Mobile Parity
- `POST /api/v1/auth/otp/request` (`RL_STRICT`) — sends 6-digit SMS OTP via pluggable BD gateway.
- `POST /api/v1/auth/otp/verify` (`RL_STRICT`) — issues 15m Access JWT + rotating 30d hashed Refresh Token.
- `POST /api/v1/auth/refresh` — rotates refresh token with reuse-detection revocation.
- `POST /api/v1/devices/fcm` — registers Firebase Cloud Messaging token for order updates & flash alerts.

## 4. Admin, F-Commerce & Webhooks
- `GET /api/v1/admin/overview` — Net Profit, Gross Revenue, COGS, Courier Fees, RTO Leakage by reason.
- `GET /api/v1/admin/orders` — Filterable order queue with inline Risk Score & call counts.
- `POST /api/v1/admin/orders/:id/status` — Status pipeline transition + optional return reason tagging.
- `POST /api/v1/admin/orders/:id/call-logs` — Record call attempt outcome & internal staff note.
- `POST /api/v1/admin/orders/dispatch` — Single or bulk dispatch to Steadfast, Pathao, or RedX.
- `GET /api/v1/admin/incomplete` / `POST /api/v1/admin/incomplete/:id/convert` — Abandoned checkout recovery.
- `POST /api/v1/admin/pos/orders` — F-Commerce manual order creation sharing exact atomic stock lock.
- `POST /api/v1/admin/inventory/adjust` — Adjust stock with mandatory `stock_movements` audit entry.
- `POST /api/v1/webhooks/couriers/:provider` — HMAC/token signature verified courier status sync.
- `POST /api/v1/webhooks/payments/:provider` — Server-to-server payment IPN verification (SSLCommerz/bKash/Nagad).
