# 05 — Performance, Search & Banglish Strategy (20,000+ SKUs)

## 1. Zero Payload Explosion Architecture
- **Storefront Bootstrap (`GET /api/v1/storefront/bootstrap`):** Returns only `settings`, `heroSlides`, `categories`, `brands`, active `coupons`, and small curated slices (`featured`, `trending`, `flashSale` — capped at 12–20 products each). Never dumps the entire catalog.
- **Server-Side Shop Listing (`ShopPage.tsx` -> `GET /api/v1/products`):** Uses debounced queries with `AbortController`, server-side pagination, and facet filters (`category`, `subcategory`, `brand`, `size`, `color`, `minPrice`, `maxPrice`, `inStock`, `availability`, `flashSale`, `freeDelivery`, `sort`).
- **Header Instant Search (`App.tsx` -> `GET /api/v1/search`):** Debounced 220ms server-side search with `AbortController` — zero client-side array scanning.
- **Admin Pagination:** Monolithic `/api/v1/admin/snapshot` is replaced by dedicated paginated endpoints (`/admin/overview`, `/admin/orders`, `/admin/products`, `/admin/incomplete`, `/admin/movements`).

## 2. Meilisearch v1.60 Integration (`server/services/meilisearch.ts`)
- **Searchable Attributes:** `titleEn`, `titleBn`, `brand`, `categoryName`, `banglishTokens`, `skus`.
- **Filterable Attributes:** `categorySlug`, `subcategorySlug`, `brand`, `priceBdt`, `sizes`, `colors`, `inStock`, `availability`, `flashSale`, `freeDelivery`.
- **Sortable Attributes:** `priceBdt`, `soldCount`, `ratingAvg`, `createdAt`.
- **Banglish Synonym Dictionary:** Built-in bidirectional synonyms for Bangladesh retail terms (e.g., `panjabi` / `punjabi` / `পাঞ্জাবি`, `saree` / `shari` / `শাড়ি`, `khejur` / `dates` / `খেজুর`, `modhu` / `honey` / `মধু`, `juta` / `shoes` / `জুতা`, `ghori` / `watch` / `ঘড়ি`, `attar` / `ator` / `আতর`, `ghee` / `ghi` / `ঘি`).
- **Reliable Outbox Sync:** Product/variant/stock mutations insert rows into `domain_events_outbox`; the background worker flushes changes to Meilisearch reliably. Full reindex available via `npm run search:reindex`.
- **Graceful Fallback:** If Meilisearch is unreachable, `/api/v1/search` logs a structured alert and falls back to indexed PostgreSQL queries.

## 3. Cloudflare Edge Caching & Media Optimization
- **Edge Headers (`server/middleware/cache.ts`):** `Cache-Control` + `CDN-Cache-Control` (`s-maxage`, `stale-while-revalidate`) and `ETag` (`304 Not Modified`) on public read endpoints (`/storefront/bootstrap`, `/products`, `/products/:slug`, `/settings/public`, `/sitemap.xml`).
- **Automated Cache Purge:** Admin mutations to products, categories, hero slides, or store settings invoke Cloudflare's `/zones/{zone_id}/purge_cache` API when `CF_ZONE_ID` and `CF_API_TOKEN` are configured.
- **R2 WebP Pipeline (`server/services/media.ts`):** Uploaded images (validated via magic bytes, max 5MB) are converted via `sharp` into 3 optimized WebP sizes (`detail` 1200px, `card` 600px, `thumb` 240px) and uploaded to Cloudflare R2 with `Cache-Control: public, max-age=31536000, immutable`.
