# 08. Implementation Roadmap & Milestone Checklist

## Phase 1: Architecture & Blueprint (Complete)
- [x] `01-PRD-BD-ECOMMERCE.md` — Bilingual BD + Global requirements
- [x] `02-SYSTEM-ARCHITECTURE.md` — Cloudflare Edge + Singapore VPS VPC topology
- [x] `03-DATABASE-SCHEMA-ERD.md` — Normalized PG18/19 schema (`uuidv7`, `ON CONFLICT DO SELECT`) + inventory ledger
- [x] `04-API-CONTRACT-OPENAPI.md` — Versioned `/api/v1/*` contract + dual auth
- [x] `05-PERFORMANCE-SEARCH-AND-BANGLISH.md` — Meilisearch + Banglish dictionary
- [x] `06-BD-ANTI-FRAUD-COD-AND-COURIER-FLOW.md` — COD risk engine + courier adapters
- [x] `07-VPS-INFRA-SECURITY-AND-BACKUP.md` — Docker Compose, TLS, UFW, encrypted R2 backups
- [x] `08-IMPLEMENTATION-ROADMAP.md` & `09-DEPLOYMENT-GUIDE.md`

## Phase 2: Milestone Execution
- [x] **Milestone 1:** Production VPS Docker stack (`infra/docker-compose.yml`, `infra/postgres.conf`, backup/restore scripts).
- [x] **Milestone 2:** Shared BD domain utilities (`src/shared/bd.ts`) — phone validator/normalizer, Banglish synonym search, zone delivery math, combo tier pricing, risk score engine, atomic checkout rules — verified with `node:test`.
- [x] **Milestone 3:** Express REST API (`server.ts`) implementing uniform `{ success, data, meta, error }` envelope, idempotency keys, atomic stock locking simulation, incomplete checkout capture, courier dispatch, call-center logs, and inventory ledger.
- [x] **Milestone 4:** SkyBuyBD-inspired **FS Global Mart Storefront** — deep teal utility header, Banglish instant search, left category rail, 4-column trust strip, 2×2 curated showcase boxes, faceted catalog, PDP with combo tiers/size chart/WhatsApp, Cart drawer, 1-Page BD COD checkout.
- [x] **Milestone 5:** Distraction-free FB Ad Landing Page Funnel (`/lp/royal-cotton-panjabi`) & Order Tracking portal.
- [x] **Milestone 6:** Admin, F-Commerce POS & Call-Center Command Center — Net profit + RTO analytics, Order queue with Risk Score & call logs, Bulk courier dispatch, A4 Invoice / 80mm Thermal / Barcode Sticker printer view, Incomplete Order recovery, Inventory Ledger, COD Settlement Ledger, and In-App Docs Hub.
- [ ] **Production Cutover (External Cloud):** Provision Singapore VPS, bind Hyperdrive + Workers VPC + R2 buckets + live Steadfast/Pathao/RedX/bKash/SSLCommerz keys per `09-DEPLOYMENT-GUIDE.md`.
