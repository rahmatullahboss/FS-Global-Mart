# 01. Product Requirements Document (PRD) — FS Global Mart

## 1. Executive Summary
**FS Global Mart** is a production-grade Bangladesh & global hybrid e-commerce platform engineered for **20,000+ SKUs (100,000+ variants/images)**, high-concurrency Eid/Flash campaigns, `<100ms` edge TTFB, `<50ms` Banglish instant search, and `>= 95` Mobile Lighthouse performance on 4G.

- **Primary Market & Currency:** Bangladesh (`BDT / ৳`), bilingual UI (`English` + `বাংলা`), multi-currency ready (`USD`, `CNY`, `AED`).
- **Core Revenue Mix:** Domestic retail COD + Cross-border air/sea sourcing (inspired by high-density BD sourcing marketplaces such as `skybuybd.com`) + Facebook Ad Landing Page Funnels (`/lp/[slug]`).
- **Legal Clean-Room Commitment:** 100% original proprietary TypeScript code built against official courier/payment APIs. Architectural inspiration only—zero AGPL source code copied.

## 2. User Personas & Core Journeys

| Persona | Primary Goals | Key Flows |
| --- | --- | --- |
| **BD Retail / Wholesale Shopper** | Discover authentic products fast in English or Banglish, see clear BDT prices & delivery zones, order via COD without forced account signup. | Banglish search → Variant/Combo PDP → Size Chart → Zone Delivery Preview → 1-Page COD Checkout / WhatsApp Order |
| **FB Ad Funnel Buyer** | Land directly from Meta Ads on a fast mobile page, choose a combo tier (Buy 2 Save ৳200), submit phone/address in 15 seconds. | `/lp/[slug]` → Combo Tier Picker → Embedded 1-Click COD Form |
| **Call-Center / F-Commerce Agent** | Recover abandoned checkouts, verify high-risk COD orders, inspect courier delivery ratio, book phone/Messenger orders. | Incomplete Orders → Risk Score Audit → Call Log → Confirm / Hold → One-Click Courier Dispatch |
| **Warehouse & Fulfillment Staff** | Pick, pack, print thermal labels & A4 invoices, record damaged stock adjustments. | Processing Queue → Bulk Label Print → Handover Scan → Inventory Ledger |
| **Accountant / Store Owner** | Reconcile COD bank payouts against courier fees & RTO leakage; track net profit after COGS. | COD Settlement Ledger → Weekly RTO Leak Report → Net Profit Dashboard |
| **Mobile App Client (Flutter / RN)** | Parity access to catalog, cart, OTP login, payment deep-links, push notifications. | `/api/v1/*` with `Authorization: Bearer <jwt>` + `<scheme>://payment-result` |

## 3. Functional Requirements Checklist

### 3.1 Catalog, Variants, Combos & Inventory Ledger
- Multi-level categories (`Bags`, `Jewelry`, `Shoes`, `Beauty`, `Mens Wear`, `Women Wear`, `Eyewear`, `Baby Items`, `Watches`, `Gadgets`).
- Simple, Variable (Size/Color/Weight/JSONB specs), Digital, and **Combo/Bundle** SKUs with atomic constituent stock deduction.
- Strict append-only **`stock_movements`** inventory ledger capturing: `online_sale`, `pos_sale`, `return_restock`, `damage`, `purchase_in`, `manual_adjust`.
- Per-variant `cost_price_bdt` for real net profit reporting.
- Size chart table (`CM` / `Inches`) + product short video slot to curb size-mismatch returns.
- Async CSV/Excel import & export streamed to `R2_PRIVATE` and processed in chunks via Cloudflare Queues.

### 3.2 Storefront (`apps/web`)
- Persistent desktop left category rail + crisp teal utility header + instant Banglish search bar (`panjabi ↔ পাঞ্জাবি`, `ghori ↔ ঘড়ি`, `juta ↔ জুতা`) + visual image search hook.
- Hero campaign banner, 4-column trust strip, 4-column 2×2 curated category showcase cards, faceted catalog grid, and flash sale window.
- PDP with live variant stock, combo tier pricing, zone delivery calculator (`Inside Dhaka ৳60`, `Sub-Dhaka ৳100`, `Outside Dhaka ৳120`), sticky mobile bar (`Add to Cart`, `Order Now (COD)`, `WhatsApp`).
- Guest-first 1-page checkout with debounced **Incomplete Order Capture**, conditional **Partial Advance COD**, Turnstile + Rate Limit protection, and prepaid discount incentive.
- Sharded XML sitemaps for 20,000+ URLs, JSON-LD (`Product`, `Offer`, `BreadcrumbList`, `FAQPage`), Zaraz/Partytown client tags + server-side Meta CAPI deduplication (`event_id`).

### 3.3 Admin Panel & Call-Center Ops (`apps/admin`)
- RBAC roles: `super_admin`, `store_manager`, `call_center`, `warehouse`, `accountant`, `marketing`.
- Order pipeline: `pending` → `call_confirmed` / `no_answer` / `hold` → `processing` → `packed` → `handed_to_courier` → `in_transit` → `delivered` / `partial_delivered` / `returned` / `cancelled`.
- Inline **Customer Risk Score** (internal history + KV-cached multi-courier success % + blocklist flag).
- Manual F-Commerce POS + shareable pre-filled chat-to-order link.
- Bulk courier dispatch (Steadfast, Pathao, RedX) + A4 Invoice / 80mm Thermal POS Receipt / Barcode Sticker printing.
- Return Reason tagging + RTO leak analytics + Courier COD settlement reconciliation.
- Visual block-based Landing Page Builder (`/lp/[slug]`) + encrypted (`AES-256-GCM`) gateway settings vault.

## 4. Non-Functional SLAs
- **Edge TTFB (Storefront):** `< 100ms` p95 from Dhaka PoP via Cache API + SWR.
- **Instant Search Latency:** `< 50ms` p95 via Meilisearch HTTP VPC service.
- **Checkout Zero-Oversell Guarantee:** 100% ACID using `SELECT ... FOR UPDATE` ordered by `variant_id ASC` + idempotency key.
- **Availability:** 99.9% API uptime; automated encrypted daily `pg_dump` to `R2_PRIVATE` with verified restore drills.
- **API Envelope Standard:** `{ success: boolean, data: T | null, meta?: { nextCursor?: string | null, hasMore?: boolean }, error?: { code: string, message: string, details?: unknown } }`.
