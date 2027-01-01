# 10. Verified Stable Stack & Version Lock Matrix (December 2026)

All production runtimes, frameworks, SDKs, and container images are pinned to verified **stable (non-beta, non-floating `:latest`)** releases as of **December 2026**.

## 1. Runtime & Monorepo Toolchain
| Component | Pinned Stable Version | Notes |
| --- | --- | --- |
| **Node.js (Active LTS)** | `26.x` (*Lithium*) | Active LTS since October 2026 |
| **pnpm** | `12.31.0` | Workspace package manager |
| **Turborepo** | `2.11.18` | Build & cache orchestration |
| **TypeScript** | `7.0.2` (this sandbox) | Strict mode (`noUncheckedIndexedAccess`) |

## 2. Application Frameworks & Libraries
| Component | Pinned Stable Version | Notes |
| --- | --- | --- |
| **Astro** (`apps/web`) | `7.5.5` | Hybrid SSR + React Islands on Cloudflare Workers |
| **React / React DOM** | `19.0.1` | Storefront islands & Admin SPA |
| **Vite** | `8.3.0` | Admin build & dev bundler |
| **Tailwind CSS** | `4.3.3` | CSS-first `@import "tailwindcss";` + `@theme` (no v3 config) |
| **Hono** (`apps/api`) | `5.0.7` | Web-Standard REST API (`v4` LTS security branch also available) |
| **Drizzle ORM** (`packages/db`) | `0.45.4` | Stable `0.45.x` line (avoid `v1.0.0-rc` in prod) |
| **node-postgres (`pg`)** | `8.23.1` | Exceeds Cloudflare Hyperdrive minimum `>= 8.16.3` |
| **Cloudflare Wrangler** | `4.177.0` | Uses `wrangler.jsonc` (`compatibility_date >= 2026-08-04`, pinned `2026-12-29`) |

## 3. Singapore VPS Container Images (`infra/docker-compose.yml`)
| Service | Exact Pinned Docker Tag | Critical Operational Note |
| --- | --- | --- |
| **PostgreSQL** | `postgres:19.0-alpine3.25` | Mount volume at `/var/lib/postgresql` (PG18/19 layout). Enables `io_method = io_uring`, native `uuidv7()`, `INSERT ... ON CONFLICT DO SELECT`, `REPACK (CONCURRENTLY)`, LZ4 TOAST, `jit = off`. |
| **Meilisearch** | `getmeili/meilisearch:v1.60.2` | RAM-capped (`MEILI_MAX_INDEXING_MEMORY=1Gb`), private HTTP VPC binding only. |
| **Cloudflare Tunnel** | `cloudflare/cloudflared:2026.12.2` | Zero `:latest` floating tag; connects internal bridge network privately to Cloudflare edge. |

## 4. Compatibility Verification Rules
- **No legacy Tailwind v3:** Strictly `@import "tailwindcss";` with `@theme` tokens.
- **No legacy Wrangler v3:** Uses Wrangler v4 JSONC config (`infra/wrangler.api.example.jsonc`) with `observability.enabled`, native `ratelimits` bindings (never KV counters), `hyperdrive`, `vpc_services`, `r2_buckets`, `queues`, and `placement.hint = "aws:ap-southeast-1"`.
- **No global DB pool in Workers:** Instantiate fresh `new Client({ connectionString: env.HYPERDRIVE.connectionString })` per request and close cleanly inside `finally`.
- **PG18 → PG19 Upgrade Safety:** Never swap image tags on an existing cluster volume without `pg_upgrade` (`tianon/postgres-upgrade:18-to-19`) or `pg_dumpall`/restore.
