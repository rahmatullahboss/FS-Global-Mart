# 02 — System Architecture (Phase 1 Production)

## High-Level Topology
FS Global Mart (`@FSG`) runs as a decoupled, API-first TypeScript platform designed for 20,000+ SKUs, 100,000+ variants, high-concurrency Bangladesh COD checkout, and future Android/iOS mobile clients.

```text
[Browser / Mobile Client]
        │
        ▼
[Cloudflare Edge: CDN Cache + Turnstile + R2 Media CDN]
        │ (Cloudflare Tunnel / HTTPS)
        ▼
[Express REST API (/api/v1) + Vite SPA (server.ts -> server/app.ts)]
   ├── Middleware: Helmet, CORS, PG Rate Limiter, SHA-256 Session Auth, RBAC, Cache-Control/ETag
   ├── Services:
   │     ├── catalog.ts      -> PostgreSQL (Drizzle ORM)
   │     ├── orders.ts       -> Atomic FOR UPDATE checkout, idempotency, auto-restock
   │     ├── meilisearch.ts  -> Meilisearch v1.60 + domain_events_outbox sync + PG fallback
   │     ├── couriers.ts     -> Live Steadfast Packzy, Pathao Hermes OAuth2, RedX, Own Rider
   │     ├── media.ts        -> Magic-byte check + Sharp WebP (detail/card/thumb) -> Cloudflare R2
   │     ├── risk.ts         -> DB-backed fraud_blocklist + historical return/cancel scoring
   │     └── sms.ts          -> Live BulkSMSBD / SSL Wireless HTTP adapters
   ├── PostgreSQL 19.0 (30 normalized tables, composite B-Tree + GIN indexes)
   └── Meilisearch v1.60 (faceted instant search + Banglish synonym dictionary)
```

## Modular Backend Structure
The legacy 1,723-line `server.ts` monolith and `data/store-snapshot.json` file persistence have been completely removed.

- `server.ts` — Thin production entrypoint (runs Drizzle migrations on boot, mounts `createApp()`, serves Vite dev middleware or built `dist/` SPA, starts background `domain_events_outbox` Meilisearch sync loop, handles `SIGINT`/`SIGTERM` graceful shutdown).
- `server/app.ts` — Express application factory (`helmet`, `cors`, JSON/URL-encoded parsers, `/api/v1/health`, root `/sitemap.xml` & `/robots.txt`, versioned `/api/v1/*` routers, JSON 404 & global error handler).
- `server/config/env.ts` — Strict Zod validation for all runtime environment variables.
- `server/db/` — `schema.ts` (30 Drizzle tables), `client.ts` (`pg.Pool` + `withTransaction`), `migrate.ts`, `seed-db.ts`, `seed-cli.ts`.
- `server/middleware/` — `auth.ts`, `rateLimit.ts`, `cache.ts`, `validate.ts`, `errorHandler.ts`.
- `server/routes/` — `catalog.ts`, `checkout.ts`, `account.ts`, `webhooks.ts`, `admin.ts`.
- `server/services/` — `catalog.ts`, `orders.ts`, `meilisearch.ts`, `couriers.ts`, `media.ts`, `risk.ts`, `sms.ts`.
- `server/scripts/` — `reindex-meilisearch.ts` (`npm run search:reindex`), `seed-admin.ts` (`npm run admin:seed`).

## Brand & Frontend Preservation
- React 19 + Vite 8 + Tailwind CSS v4 SPA preserving the Ocean-Teal (`#06718B`) / Crimson (`#CF2345`) bilingual (`EN`/`BN`) storefront design.
- Dynamic SEO metadata & JSON-LD `Product` structured data (`src/lib/seo.ts`).
- Slide-over `CartDrawer` (`src/components/CartDrawer.tsx`) with live stock-capped quantities and combo tier savings.
- Real ISO/IEC 15417 Code 128B scannable SVG barcodes (`src/components/BarcodeSvg.tsx`) and 80mm thermal / A4 / courier sticker printing (`src/components/AdminPrintModal.tsx`).
