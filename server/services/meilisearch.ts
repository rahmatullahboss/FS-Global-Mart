import { Meilisearch } from 'meilisearch';
import { eq, isNull, asc } from 'drizzle-orm';
import { getEnv, getMeiliConfig } from '../config/env';
import { getDb } from '../db/client';
import { getRequestContext } from '../runtime/context';
import {
  categories,
  domainEventsOutbox,
  products,
  productVariants,
  subcategories,
} from '../db/schema';
import { BANGLISH_SYNONYMS } from '../../src/shared/bd';
import type { ProductFacets } from '../../src/shared/types';

export interface MeiliProductDoc {
  id: string;
  slug: string;
  titleEn: string;
  titleBn: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  subcategorySlug: string;
  subcategoryName: string;
  banglishTokens: string[];
  skus: string[];
  barcodes: string[];
  sizes: string[];
  colors: string[];
  priceBdt: number;
  compareAtPriceBdt?: number;
  inStock: boolean;
  totalStock: number;
  availability: string;
  flashSale: boolean;
  freeDelivery: boolean;
  featured: boolean;
  trending: boolean;
  soldCount: number;
  ratingAvg: number;
  createdAt: number;
}

export interface MeiliSearchParams {
  q?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  size?: string;
  color?: string;
  minPrice?: number;
  maxPrice?: number;
  availability?: string;
  inStockOnly?: boolean;
  flashSaleOnly?: boolean;
  freeDeliveryOnly?: boolean;
  sort?: string;
  page: number;
  limit: number;
}

export interface MeiliSearchResult {
  hitIds: string[];
  total: number;
  facets: ProductFacets;
}

let cachedClient: Meilisearch | null = null;
let cachedHost: string | undefined;

export function getMeilisearchClient(): Meilisearch | null {
  const cfg = getMeiliConfig();
  const reqCtx = getRequestContext();

  // Cloudflare Workers VPC Service binding (never cache I/O client across requests)
  if (reqCtx?.meiliVpc) {
    const vpc = reqCtx.meiliVpc;
    const host = cfg.host || 'http://meili.internal:7700';
    return new Meilisearch({
      host,
      ...(cfg.key ? { apiKey: cfg.key } : {}),
      httpClient: async (input, init) => {
        const res = await vpc.fetch(input, init);
        const text = await res.text();
        if (!res.ok) {
          throw new Error(`Meilisearch VPC HTTP ${res.status}: ${text}`);
        }
        return text ? JSON.parse(text) : undefined;
      },
    });
  }

  if (!cfg.host) return null;
  if (reqCtx?.runtime === 'cloudflare-workers') {
    return new Meilisearch({
      host: cfg.host,
      ...(cfg.key ? { apiKey: cfg.key } : {}),
    });
  }

  if (cachedClient && cachedHost === cfg.host) return cachedClient;

  const clientOpts: ConstructorParameters<typeof Meilisearch>[0] = {
    host: cfg.host,
    ...(cfg.key ? { apiKey: cfg.key } : {}),
  };
  cachedClient = new Meilisearch(clientOpts);
  cachedHost = cfg.host;
  return cachedClient;
}

export async function configureMeilisearchIndex(): Promise<boolean> {
  const client = getMeilisearchClient();
  if (!client) return false;
  const { indexName } = getMeiliConfig();

  try {
    await client.createIndex(indexName, { primaryKey: 'id' }).catch(() => undefined);
    const index = client.index(indexName);

    await index.updateSettings({
      searchableAttributes: [
        'titleEn',
        'titleBn',
        'brand',
        'categoryName',
        'subcategoryName',
        'banglishTokens',
        'skus',
        'barcodes',
      ],
      filterableAttributes: [
        'categorySlug',
        'subcategorySlug',
        'brand',
        'priceBdt',
        'sizes',
        'colors',
        'inStock',
        'availability',
        'flashSale',
        'freeDelivery',
      ],
      sortableAttributes: ['priceBdt', 'soldCount', 'ratingAvg', 'createdAt'],
      typoTolerance: {
        enabled: true,
        minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 },
      },
      synonyms: BANGLISH_SYNONYMS,
      faceting: {
        maxValuesPerFacet: 200,
      },
    });
    return true;
  } catch (err) {
    console.error('[meilisearch] Failed to configure index:', err);
    return false;
  }
}

function escapeFilterValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export async function searchMeilisearch(
  params: MeiliSearchParams
): Promise<MeiliSearchResult | null> {
  const client = getMeilisearchClient();
  if (!client) return null;
  const { indexName } = getMeiliConfig();

  const filters: string[] = [];
  if (params.category && params.category !== 'all') {
    filters.push(`categorySlug = "${escapeFilterValue(params.category)}"`);
  }
  if (params.subcategory && params.subcategory !== 'all') {
    filters.push(`subcategorySlug = "${escapeFilterValue(params.subcategory)}"`);
  }
  if (params.brand && params.brand !== 'all') {
    filters.push(`brand = "${escapeFilterValue(params.brand)}"`);
  }
  if (params.size && params.size !== 'all') {
    filters.push(`sizes = "${escapeFilterValue(params.size)}"`);
  }
  if (params.color && params.color !== 'all') {
    filters.push(`colors = "${escapeFilterValue(params.color)}"`);
  }
  if (typeof params.minPrice === 'number' && params.minPrice > 0) {
    filters.push(`priceBdt >= ${Math.floor(params.minPrice)}`);
  }
  if (typeof params.maxPrice === 'number' && params.maxPrice > 0) {
    filters.push(`priceBdt <= ${Math.floor(params.maxPrice)}`);
  }
  if (params.availability && params.availability !== 'all') {
    filters.push(`availability = "${escapeFilterValue(params.availability)}"`);
  }
  if (params.inStockOnly) {
    filters.push('inStock = true');
  }
  if (params.flashSaleOnly) {
    filters.push('flashSale = true');
  }
  if (params.freeDeliveryOnly) {
    filters.push('freeDelivery = true');
  }

  let sort: string[] | undefined;
  switch (params.sort) {
    case 'price-asc':
      sort = ['priceBdt:asc'];
      break;
    case 'price-desc':
      sort = ['priceBdt:desc'];
      break;
    case 'rating':
      sort = ['ratingAvg:desc', 'soldCount:desc'];
      break;
    case 'newest':
      sort = ['createdAt:desc'];
      break;
    case 'popular':
      sort = ['soldCount:desc'];
      break;
    default:
      sort = params.q ? undefined : ['soldCount:desc'];
  }

  try {
    const index = client.index<MeiliProductDoc>(indexName);
    const res = await index.search(params.q ?? '', {
      filter: filters.length > 0 ? filters : undefined,
      sort,
      facets: ['brand', 'sizes', 'colors', 'categorySlug'],
      hitsPerPage: params.limit,
      page: params.page,
      attributesToRetrieve: ['id'],
    });

    const dist = res.facetDistribution ?? {};
    return {
      hitIds: res.hits.map((h) => h.id),
      total: res.totalHits ?? res.hits.length,
      facets: {
        brands: dist.brand ?? {},
        sizes: dist.sizes ?? {},
        colors: dist.colors ?? {},
        categories: dist.categorySlug ?? {},
      },
    };
  } catch (err) {
    console.warn(
      '[meilisearch] Alert: search unreachable, falling back to PostgreSQL:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export async function buildMeiliDocForProduct(productId: string): Promise<MeiliProductDoc | null> {
  const db = getDb();
  const [prod] = await db
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);

  if (!prod || prod.status !== 'active') return null;

  const [cat] = await db
    .select()
    .from(categories)
    .where(eq(categories.id, prod.categoryId))
    .limit(1);

  const sub = prod.subcategoryId
    ? (
        await db
          .select()
          .from(subcategories)
          .where(eq(subcategories.id, prod.subcategoryId))
          .limit(1)
      )[0]
    : undefined;

  const variants = await db
    .select()
    .from(productVariants)
    .where(eq(productVariants.productId, prod.id));

  const totalStock = variants.reduce((sum, v) => sum + Math.max(0, v.stockQty), 0);
  const sizes = Array.from(new Set(variants.map((v) => v.size).filter(Boolean))) as string[];
  const colors = Array.from(new Set(variants.map((v) => v.color).filter(Boolean))) as string[];
  const skus = variants.map((v) => v.sku);
  const barcodes = Array.from(
    new Set(variants.map((v) => (v.barcode || '').trim()).filter(Boolean))
  );

  return {
    id: prod.id,
    slug: prod.slug,
    titleEn: prod.titleEn,
    titleBn: prod.titleBn,
    brand: prod.brandName,
    categorySlug: cat?.slug ?? 'uncategorized',
    categoryName: cat ? `${cat.nameEn} ${cat.nameBn}` : '',
    subcategorySlug: sub?.slug ?? '',
    subcategoryName: sub ? `${sub.nameEn} ${sub.nameBn}` : '',
    banglishTokens: prod.banglishTokens ?? [],
    skus,
    barcodes,
    sizes,
    colors,
    priceBdt: prod.priceBdt,
    compareAtPriceBdt: prod.compareAtBdt ?? undefined,
    inStock: totalStock > 0,
    totalStock,
    availability: prod.availability,
    flashSale: prod.flashSale,
    freeDelivery: prod.freeDelivery,
    featured: prod.isPremiumSeller,
    trending: prod.soldCount >= 50 || prod.isNew,
    soldCount: prod.soldCount,
    ratingAvg: Number(prod.ratingAvg),
    createdAt: prod.createdAt.getTime(),
  };
}

export async function syncProductToMeilisearch(productId: string): Promise<void> {
  const client = getMeilisearchClient();
  if (!client) return;
  const { indexName } = getMeiliConfig();
  const index = client.index<MeiliProductDoc>(indexName);

  const doc = await buildMeiliDocForProduct(productId);
  if (!doc) {
    await index.deleteDocument(productId);
    return;
  }
  await index.addDocuments([doc], { primaryKey: 'id' });
}

export async function reindexAllProductsToMeilisearch(): Promise<{
  indexed: number;
  skipped: boolean;
}> {
  const client = getMeilisearchClient();
  if (!client) {
    return { indexed: 0, skipped: true };
  }

  await configureMeilisearchIndex();
  const db = getDb();
  const allProducts = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.status, 'active'));

  const docs: MeiliProductDoc[] = [];
  for (const row of allProducts) {
    const doc = await buildMeiliDocForProduct(row.id);
    if (doc) docs.push(doc);
  }

  const { indexName } = getMeiliConfig();
  const index = client.index<MeiliProductDoc>(indexName);
  const batchSize = 500;
  for (let i = 0; i < docs.length; i += batchSize) {
    await index.addDocuments(docs.slice(i, i + batchSize), { primaryKey: 'id' });
  }
  return { indexed: docs.length, skipped: false };
}

export async function enqueueProductOutboxEvent(
  eventType: 'product.upserted' | 'product.deleted' | 'stock.updated',
  productId: string
): Promise<void> {
  const db = getDb();
  await db.insert(domainEventsOutbox).values({
    eventType,
    aggregateId: productId,
    payload: { productId },
  });
}

export async function enqueueOutboxEvent(
  eventType: string,
  aggregateId: string,
  payload: Record<string, unknown> = {}
): Promise<void> {
  const db = getDb();
  await db.insert(domainEventsOutbox).values({
    eventType,
    aggregateId,
    payload,
  });
}

export async function processOutboxEventsBatch(limit = 50): Promise<number> {
  const env = getEnv();
  if (!env.MEILI_HOST) return 0;

  const db = getDb();
  const pending = await db
    .select()
    .from(domainEventsOutbox)
    .where(isNull(domainEventsOutbox.processedAt))
    .orderBy(asc(domainEventsOutbox.id))
    .limit(limit);

  if (pending.length === 0) return 0;

  let processedCount = 0;
  for (const evt of pending) {
    try {
      if (
        evt.eventType === 'product.upserted' ||
        evt.eventType === 'product.deleted' ||
        evt.eventType === 'stock.updated'
      ) {
        await syncProductToMeilisearch(evt.aggregateId);
      }
      await db
        .update(domainEventsOutbox)
        .set({ processedAt: new Date(), lastError: null })
        .where(eq(domainEventsOutbox.id, evt.id));
      processedCount += 1;
    } catch (err) {
      await db
        .update(domainEventsOutbox)
        .set({
          attempts: evt.attempts + 1,
          lastError: err instanceof Error ? err.message : String(err),
        })
        .where(eq(domainEventsOutbox.id, evt.id));
    }
  }
  return processedCount;
}
