# 09 — Production Deployment & Environment Guide

## 1. Environment Variables Reference (`server/config/env.ts`)
Create a `.env` file on your local machine or VPS (never commit `.env` to Git). All variables are validated at boot by Zod in `server/config/env.ts`.

### Core & Database (Required)
| Variable | Required | Default / Example | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `production` | `development` \| `test` \| `production` |
| `PORT` | No | `3000` | Express HTTP port |
| `APP_ORIGIN` | Yes (prod) | `https://fsglobalmart.com` | Canonical origin for sitemaps, CORS & cookies |
| `CORS_ALLOWED_ORIGINS` | No | Comma-separated origins | Additional allowed CORS origins |
| `TRUST_PROXY` | No | `true` | Trust reverse proxy / Cloudflare `CF-Connecting-IP` |
| `DATABASE_URL` | **Yes** | PostgreSQL URI (`postgresql://...`) | Primary PostgreSQL 19 connection string |
| `PG_POOL_MAX` | No | `20` | Max `pg.Pool` connections |
| `ADMIN_SETUP_TOKEN` | Recommended | Random 32+ char string | Required in `X-Admin-Setup-Token` header for `POST /api/v1/admin/auth/setup` |
| `SESSION_COOKIE_SECURE` | No | `true` in production | Sets `Secure` attribute on session cookies |

### Search (Meilisearch v1.60)
| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `MEILI_HOST` | Recommended | `http://127.0.0.1:7700` | Private Meilisearch endpoint (falls back to PG if unset) |
| `MEILI_MASTER_KEY` | Recommended | Set in `.env` | Meilisearch master/admin key |
| `MEILI_INDEX_NAME` | No | `products` | Target index name |

### Cloudflare R2 Media, Edge Cache & Turnstile
| Variable | Required | Purpose |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | For media uploads | Cloudflare Account ID |
| `R2_ACCESS_KEY_ID` | For media uploads | R2 S3 access key ID |
| `R2_SECRET_ACCESS_KEY` | For media uploads | R2 S3 secret access key |
| `R2_BUCKET` | For media uploads | Public media bucket name |
| `R2_PUBLIC_BASE_URL` | For media uploads | Public CDN base URL (e.g. `https://cdn.fsglobalmart.com`) |
| `CF_ZONE_ID` | Optional | Cloudflare Zone ID for automatic cache purge |
| `CF_API_TOKEN` | Optional | Cloudflare API token with `Cache Purge` permission |
| `TURNSTILE_SITE_KEY` | Optional | Cloudflare Turnstile site key |
| `TURNSTILE_SECRET_KEY` | Optional | Cloudflare Turnstile server verification secret |

### Live Couriers (Steadfast, Pathao, RedX)
| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `STEADFAST_API_URL` | No | `https://portal.packzy.com/api/v1` | Packzy base URL |
| `STEADFAST_API_KEY` | For Steadfast | — | Steadfast merchant API key |
| `STEADFAST_SECRET_KEY` | For Steadfast | — | Steadfast merchant secret key |
| `STEADFAST_WEBHOOK_TOKEN` | For Steadfast hooks | — | Bearer token verified on `/api/v1/webhooks/courier/steadfast` |
| `PATHAO_BASE_URL` | No | `https://api-hermes.pathao.com` | Hermes API base URL |
| `PATHAO_CLIENT_ID` | For Pathao | — | Pathao OAuth2 client ID |
| `PATHAO_CLIENT_SECRET` | For Pathao | — | Pathao OAuth2 client secret |
| `PATHAO_USERNAME` | For Pathao | — | Pathao merchant login email |
| `PATHAO_PASSWORD` | For Pathao | — | Pathao merchant login credential |
| `PATHAO_STORE_ID` | For Pathao | — | Default Pathao pickup store ID |
| `PATHAO_WEBHOOK_SECRET` | For Pathao hooks | — | Verified against `X-Pathao-Signature` |
| `REDX_BASE_URL` | No | `https://openapi.redx.com.bd` | RedX base URL |
| `REDX_API_TOKEN` | For RedX | — | RedX Bearer token |
| `REDX_PICKUP_AREA_ID` | For RedX | — | Default RedX pickup area ID |

### Live BD SMS Gateways
| Variable | Default | Purpose |
| --- | --- | --- |
| `SMS_PROVIDER` | `bulksmsbd` | `bulksmsbd` \| `sslwireless` |
| `BULKSMSBD_API_KEY` / `BULKSMSBD_SENDER_ID` | — | BulkSMSBD credentials |
| `SSL_SMS_API_TOKEN` / `SSL_SMS_SID` | — | SSL Wireless credentials |

---

## 2. First-Time Local / VPS Bootstrap Sequence
```bash
# 1. Start PostgreSQL 19 & Meilisearch v1.60
docker compose -f infra/docker-compose.yml up -d postgres meilisearch

# 2. Install dependencies
npm install

# 3. Apply Drizzle SQL migrations
npm run db:migrate

# 4. Seed initial catalog, categories, hero slides & coupons (idempotent)
npm run db:seed

# 5. Create initial owner admin user via CLI
npm run admin:seed

# 6. Index catalog into Meilisearch with Banglish synonyms
npm run search:reindex

# 7. Verify TypeScript types, build production SPA, and run tests
npm run lint
npm run build
npm test

# 8. Start production server
npm start
```

## 3. Automated R2 Backups (Ubuntu/Debian VPS)
```bash
sudo cp infra/systemd/fs-backup.service /etc/systemd/system/
sudo cp infra/systemd/fs-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fs-backup.timer
```
Verify restore capability periodically using `infra/scripts/restore-from-r2.sh` against a staging database.
