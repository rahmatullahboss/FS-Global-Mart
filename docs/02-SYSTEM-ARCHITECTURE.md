# 02. System Architecture — Cloudflare Edge + Singapore VPS Hybrid

## 1. High-Level Topology

```
 [BD / Global Users & Mobile Apps]
               │
               ▼
   ┌───────────────────────────┐
   │  Cloudflare Edge (Dhaka)  │  ← Turnstile + WAF + Zaraz + Edge Cache (SWR)
   └─────────────┬─────────────┘
                 │
    ┌────────────┴────────────┐
    ▼                         ▼
┌───────────────────┐   ┌───────────────────┐
│ apps/web          │   │ apps/admin        │
│ Astro Hybrid SSR  │   │ Vite + React 19   │
│ + React Islands   │   │ Static Assets     │
└─────────┬─────────┘   └─────────┬─────────┘
          │ Service Binding       │ Service Binding / HTTPS
          │ (BACKEND_API, 0-hop)  │
          ▼                       ▼
┌───────────────────────────────────────────┐
│ apps/api — Hono + Zod-OpenAPI             │
│ Cloudflare Worker (Placement: Singapore)  │
│  • Native Rate Limiter: RL_STRICT / STD   │
│  • Dual Auth: HttpOnly Cookie + Bearer    │
│  • Queue Producers & Workflow Triggers    │
└───┬──────────┬──────────┬──────────┬──────┘
    │          │          │          │
    ▼          ▼          ▼          ▼
┌────────┐ ┌────────┐ ┌────────┐ ┌────────────────────┐
│R2_MEDIA│ │R2_PRIV │ │KV_CACHE│ │CF Queues/Workflows │
│(CDN)   │ │(Backup │ │(Fraud/ │ │• meili-sync        │
│WebP/   │ │Invoice │ │ Geo/   │ │• meta-capi         │
│AVIF    │ │CSV Err)│ │ Flags) │ │• notify-sms-wa     │
└────────┘ └────────┘ └────────┘ │• csv-import-chunk  │
                                 │• domain-events     │
                                 └────────────────────┘
    │                     │
    │ Hyperdrive          │ HTTP VPC Service
    │ + TCP VPC Service   │
    ▼                     ▼
╔═══════════════════════════════════════════╗
║  Singapore VPS (Zero Public DB/Search)    ║
║  UFW: allow 22 (SSH key only) / deny 5432 ║
║  and 7700 publicly                        ║
║                                           ║
║  cloudflared 2026.12.2 (HA x2)            ║
║    ├──► PostgreSQL 19.0 (PG18+, TLS 1.3)  ║
║    └──► Meilisearch v1.60.2 (RAM capped)  ║
╚═══════════════════════════════════════════╝
```

## 2. Cloudflare 2026 Binding Matrix (`apps/api/wrangler.jsonc`)

| Binding | Type | Purpose |
| --- | --- | --- |
| `HYPERDRIVE` | Hyperdrive (`pg@8.23.1`) | Pooled TCP proxy over Private VPC Service to TLS 1.3 PostgreSQL 19.0 (PG18+ compatible). Fresh `pg.Client` per request. |
| `MEILI_VPC` | Workers VPC HTTP Service | Private zero-egress tunnel access to Meilisearch on VPS port `7700`. |
| `R2_MEDIA_PUBLIC` | R2 Bucket | Public custom CDN domain serving pre-generated `thumb` (240w), `card` (600w), `full` (1200w) WebP/AVIF. |
| `R2_PRIVATE` | R2 Bucket | Never public. Stores PDF invoices, CSV import reports, encrypted `pg_dump` backups. |
| `KV_RISK_CACHE` | KV Namespace | Caches multi-courier fraud scores (TTL 6h), site feature flags, BD geo lookups. |
| `RL_STRICT` | Native Rate Limiter | OTP send, login, checkout submission (e.g., 5 req / 60s per IP + phone hash). |
| `RL_STANDARD` | Native Rate Limiter | Public catalog, tracking, search endpoints (120 req / 60s per IP). |
| `DOMAIN_EVENTS_Q` | Cloudflare Queue | Async fan-out for `order.created`, `order.confirmed`, `order.delivered`, `order.returned`, `product.updated`. |
| `IMPORT_WORKFLOW` | Cloudflare Workflow | Durable chunked CSV import processing with checkpoint retry under 128MB RAM ceiling. |
| `BACKEND_API` | Service Binding (on `apps/web`) | Zero-hop internal Worker-to-Worker RPC for batched storefront hydration. |

## 3. Placement & Driver Rules
- `apps/web` executes at global edge PoPs closest to Bangladesh users (Dhaka / Kolkata / Singapore).
- `apps/api` pins `placement: { mode: "smart", hint: "aws:ap-southeast-1" }` (Singapore region) to keep Worker-to-Hyperdrive-to-Postgres roundtrips at `1–3ms`.
- **Hyperdrive Driver Safety:** `compatibility_date >= "2026-08-04"`, `compatibility_flags: ["nodejs_compat"]`. Every request creates a scoped `pg.Client({ connectionString: env.HYPERDRIVE.connectionString })` inside `try/finally` closing with `ctx.waitUntil(client.end())`—never a module-global pool.

## 4. Event-Driven Extensibility
Domain events are emitted to `DOMAIN_EVENTS_Q` after transaction commit using a transactional outbox table (`domain_events_outbox`), guaranteeing at-least-once delivery for future **Loyalty Points**, **Affiliate Payouts**, **ERP/Tally Sync**, and **Meta CAPI** without mutating core checkout code.
