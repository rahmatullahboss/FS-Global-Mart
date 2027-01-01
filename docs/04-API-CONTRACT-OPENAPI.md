# 04 — API Contract (REST `/api/v1`)

All API responses use JSON with standardized error envelopes (`{ error, code, details? }`).

## Public Storefront & SEO Endpoints
| Method | Endpoint | Caching | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | `no-store` | Live PG probe + Meilisearch/R2/Courier readiness booleans |
| `GET` | `/api/v1/storefront/bootstrap` | `s-maxage=60, stale-while-revalidate=300` + `ETag` | Lightweight config: `settings`, `heroSlides`, `categories`, `brands`, active `coupons`, curated slices (`featured`, `trending`, `flashSale` capped at 12–20 items). Never dumps full catalog. |
| `GET` | `/api/v1/settings/public` | `s-maxage=120, stale-while-revalidate=600` | Public store settings (including `store.logoUrl`) |
| `GET` | `/api/v1/products` | `s-maxage=30, stale-while-revalidate=120` | Server-side paginated catalog (`page`, `limit`, `q`, `category`, `subcategory`, `brand`, `size`, `color`, `minPrice`, `maxPrice`, `inStock`, `availability`, `flashSale`, `freeDelivery`, `sort`) with facet counts |
| `GET` | `/api/v1/products/:slug` | `s-maxage=60, stale-while-revalidate=300` | Single product detail with `media[]`, `variants[]`, `comboTiers[]`, `reviews[]` |
| `GET` | `/api/v1/search` | `s-maxage=20, stale-while-revalidate=60` | Instant Banglish-aware search (Meilisearch v1.60 with indexed PG fallback) |
| `GET` | `/sitemap.xml` & `/robots.txt` | `s-maxage=300` | Dynamic XML sitemap & robots policy |

## Checkout, Tracking & Customer Endpoints
| Method | Endpoint | Auth / Guard | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/orders` | Rate limit + honeypot + Turnstile | Atomic transactional checkout (`ORDER BY id ASC FOR UPDATE`), variant qty aggregation, DB `idempotency_keys`, 3-min duplicate phone+cart cooldown |
| `GET` | `/api/v1/orders/track?orderNo=&phone=` | Rate limit | Requires BOTH `orderNo` and normalized `phone` (400 if either missing); returns masked tracking view |
| `POST` | `/api/v1/incomplete-checkouts` | Rate limit | Debounced lead capture from Checkout & Landing Funnel |
| `POST` | `/api/v1/coupons/validate` | Public | Validates active DB coupon against subtotal |
| `POST` | `/api/v1/support-tickets` / `/api/v1/contact` | Rate limit + honeypot | Creates support ticket or contact inquiry |
| `POST` | `/api/v1/account/register` / `login` / `logout` | Customer Cookie/Bearer | SHA-256 hashed session auth |
| `GET` | `/api/v1/account/me` & `/orders` & `/addresses` | Customer Session | Customer profile, order history, saved addresses |

## Courier Webhooks
| Method | Endpoint | Auth / Verification | Behavior |
| --- | --- | --- | --- |
| `POST` | `/api/v1/webhooks/courier/steadfast` | `Authorization: Bearer <STEADFAST_WEBHOOK_TOKEN>` | Idempotent status update, auto-restock on `returned`, responds HTTP 200 `{ status: "success", message: "Webhook received successfully." }` |
| `POST` | `/api/v1/webhooks/courier/pathao` | `X-Pathao-Signature` matching `PATHAO_WEBHOOK_SECRET` | Returns HTTP `202` + `X-Pathao-Merchant-Webhook-Integration-Secret` on `webhook_integration`; HTTP `200` + idempotent order update & auto-restock on `Return` events |

## Admin Endpoints (`/api/v1/admin/*`)
Protected by SHA-256 hashed `HttpOnly`/`Secure`/`SameSite=Lax` cookie (`fsg_admin_session`) or Bearer token + RBAC (`owner`, `manager`, `staff`).
- **Auth:** `POST /admin/auth/setup` (strictly gated by `X-Admin-Setup-Token` matching `ADMIN_SETUP_TOKEN` + rate limit), `POST /admin/auth/login`, `POST /admin/auth/logout`, `GET /admin/auth/me`.
- **Paginated Views (replaces legacy `/admin/snapshot`):**
  - `GET /admin/overview`
  - `GET /admin/orders?page=&limit=&status=&q=&courier=&risk=`
  - `GET /admin/products?page=&limit=&q=&category=&lowStock=`
  - `GET /admin/incomplete?page=&limit=&status=`
  - `GET /admin/movements?page=&limit=&variantId=`
  - `GET /admin/tickets`, `GET /admin/inquiries`, `GET /admin/blocklist`, `GET /admin/settlements`
- **Catalog, Media & Operations CRUD:**
  - `POST /admin/media/upload` — Multipart upload (max 5MB, magic-byte check, Sharp WebP detail/card/thumb -> Cloudflare R2)
  - `POST/PATCH/DELETE /admin/products`, `/admin/products/:id/variants`, `/admin/products/:id/media`
  - `POST/PATCH/DELETE /admin/categories`, `/admin/subcategories`, `/admin/brands`, `/admin/hero-slides`, `/admin/coupons`
  - `POST/DELETE /admin/blocklist`
  - `PATCH /admin/orders/:id/status` (idempotent auto-restock on `cancelled`/`returned`), `POST /admin/orders/:id/call-logs`
  - `POST /admin/orders/dispatch` (live Steadfast/Pathao/RedX API booking or `own_rider`), `POST /admin/courier/quote` (live Pathao price-plan)
  - `POST /admin/pos/orders` (multi-item walk-in POS with atomic inventory deduction)
  - `POST /admin/settlements`, `PATCH /admin/settings` (triggers Cloudflare cache purge)
- **Protected Docs:** `GET /api/v1/docs` and `GET /api/v1/docs/content?path=...` require admin auth and strictly exclude `infra/` paths.
