# 05. Performance, Instant Search & Banglish Dictionary

## 1. Sub-100ms TTFB Strategy Across 20,000+ SKUs
1. **Storefront Edge Caching (SWR):** Cache rendered HTML shells and `/api/v1/storefront/bootstrap` JSON at Cloudflare Edge using `Cache-Control: public, max-age=60, stale-while-revalidate=600`.
2. **Dependency / Tag Invalidation:** Every product update emits `product.updated` on `DOMAIN_EVENTS_Q`. Consumer purges exact surrogate tags (`product:<slug>`, `cat:<slug>`, `homepage`) so updates reflect globally within seconds without full cache flushes.
3. **Zero `OFFSET` Pagination:** SQL queries use composite keyset cursors `(created_at, id) < ($1, $2)` keeping p99 `< 6ms` even at page 500 of 20,000 SKUs.
4. **R2 Multi-Size WebP/AVIF Pipeline:** Upload handler validates MIME/magic bytes, generates `240w`, `600w`, and `1200w` WebP variants, writes to `R2_MEDIA_PUBLIC` with immutable `max-age=31536000` headers.
5. **Minimal Storefront JS + Script Offloading:** Astro static HTML shell + lightweight React islands only for Variant Picker, Cart Drawer, Search Modal, and 1-Page Checkout. Meta Pixel & GA4 load via Cloudflare Zaraz / Partytown while purchase events fire server-side via Meta CAPI Queue.

## 2. Meilisearch Index Schema (`sf_products_v1`)
```json
{
  "primaryKey": "id",
  "searchableAttributes": ["title_en", "title_bn", "banglish_tokens", "brand", "category", "sku", "tags"],
  "filterableAttributes": ["category_slug", "brand", "price_bdt", "sizes", "colors", "in_stock", "rating_avg", "free_delivery"],
  "sortableAttributes": ["price_bdt", "sold_count", "created_at", "rating_avg"],
  "rankingRules": ["words", "typo", "proximity", "attribute", "sort", "exactness", "sold_count:desc"]
}
```
Meilisearch runs on Singapore VPS with strict RAM cap (`MEILI_MAX_INDEXING_MEMORY=1Gb`), accessed exclusively via **Cloudflare Workers VPC HTTP Service** (`MEILI_VPC`).

## 3. Core Bangla–Banglish Synonym Dictionary (Two-Way)
```json
{
  "panjabi": ["পাঞ্জাবি", "punjabi", "kurta", "কুর্তা", "eid panjabi"],
  "ghori": ["ঘড়ি", "watch", "smartwatch", "chrono", "wristwatch"],
  "juta": ["জুতা", "shoe", "shoes", "sneaker", "sneakers", "loafers"],
  "bag": ["ব্যাগ", "tote", "backpack", "purse", "handbag", "wallet"],
  "tshirt": ["টি-শার্ট", "t-shirt", "tee", "polo", "shirt"],
  "churi": ["চুড়ি", "jewelry", "bracelet", "necklace", "earring", "গহনা"],
  "choshma": ["চশমা", "eyewear", "sunglass", "sunglasses", "glasses"],
  "kosmetik": ["কসমেটিক", "beauty", "skincare", "serum", "lipstick"],
  "baccha": ["বাচ্চা", "baby", "kids", "infant", "toy"],
  "headphone": ["হেডফোন", "earbuds", "gadget", "airpods", "গ্যাজেট"],
  "sari": ["শাড়ি", "saree", "women wear", "three piece", "থ্রি পিস"]
}
```
All synonyms are synced via `PATCH /indexes/sf_products_v1/settings/synonyms` by the catalog sync worker on deploy and whenever admins add new search aliases.
