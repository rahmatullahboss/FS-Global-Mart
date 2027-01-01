# 10 — Verified Stack Versions & Official References

**Last Verified:** 2026-12-31  
**Target Scale:** 20,000+ SKUs / 100,000+ Variants (Phase 1 Production)

| Component | Package / Docker Image | Verified Version | Official Reference |
| --- | --- | --- | --- |
| Database | `postgres:19.0-alpine3.25` | PostgreSQL 19.0 | https://www.postgresql.org/docs/release/19.0/ |
| ORM | `drizzle-orm` / `drizzle-kit` | `0.45.4` / `0.31.11` | https://orm.drizzle.team/docs/indexes-constraints |
| PG Driver | `pg` | `8.23.1` | https://node-postgres.com/ |
| Search Engine | `getmeili/meilisearch:v1.60` | Meilisearch v1.60 | https://www.meilisearch.com/docs/changelog/v1.60 |
| Search SDK | `meilisearch` (named export `Meilisearch`) | `0.64.2` | https://www.meilisearch.com/docs/reference/api/overview |
| Edge Tunnel | `cloudflare/cloudflared:2026.12.2` | `2026.12.2` | https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/ |
| Media Storage | `@aws-sdk/client-s3` (Cloudflare R2, `region: "auto"`) | `3.1200.0` | https://developers.cloudflare.com/r2/api/s3/api/ |
| Image Pipeline | `sharp` (WebP detail/card/thumb conversion) | `0.35.6` | https://sharp.pixelplumbing.com/ |
| API Framework | `express`, `helmet`, `cors`, `multer`, `cookie-parser` | `4.22.3`, `8.3.1`, `2.8.6`, `2.5.0`, `1.4.7` | https://expressjs.com/ |
| Validation | `zod` | `4.6.7` | https://zod.dev/ |
| Frontend | `react`, `react-dom`, `vite`, `tailwindcss`, `@tailwindcss/vite` | `19.3.1`, `8.4.6`, `4.3.5` | https://react.dev/ & https://tailwindcss.com/ |
| Steadfast Courier | Packzy API (`https://portal.packzy.com/api/v1/create_order`) | Live v1 | https://github.com/steadfast-it/SteadFast-Laravel-Package |
| Pathao Courier | Hermes API (`https://api-hermes.pathao.com/aladdin/api/v1/*`) | Live v1 | https://github.com/sifat07/pathao-merchant-sdk |
| BD SMS Gateways | BulkSMSBD (`bulksmsbd.net/api/smsapi`, code `202`) & SSL Wireless (`smsplus.sslwireless.com/api/v3/send-sms`) | Live v3 / API | https://bulksmsbd.com/bulksms-api-bangladesh.php |
| Bot Protection | Cloudflare Turnstile (`challenges.cloudflare.com/turnstile/v0/siteverify`) | v0 | https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ |

## Critical Version Notes
1. **PostgreSQL 19.0 Docker Volume:** `postgres:19.0-alpine3.25` mounts persistent data at `/var/lib/postgresql` (NOT `/var/lib/postgresql/data`). `infra/docker-compose.yml` is configured accordingly.
2. **Meilisearch v1.60 SDK:** `meilisearch@0.64.2` exports `Meilisearch` (lowercase `s`) as a named export.
3. **Pathao Hermes API:** Optional `recipient_city`, `recipient_zone`, and `recipient_area` fields are omitted when unset (never sent as `null`), and the `webhook_integration` handshake responds with HTTP `202` plus the `X-Pathao-Merchant-Webhook-Integration-Secret` header.
