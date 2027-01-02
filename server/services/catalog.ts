import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { getDb, getPool } from '../db/client';
import {
  brands,
  categories,
  comboTiers,
  coupons,
  heroSlides,
  productMedia,
  productReviews,
  products,
  productVariants,
  storeSettings,
  subcategories,
  videoReels,
} from '../db/schema';
import { DEFAULT_STORE_SETTINGS, sanitizeStoreSettings } from '../../src/shared/settings';
import { expandBanglishQuery } from '../../src/shared/bd';
import { getEnv } from '../config/env';
import { searchMeilisearch } from './meilisearch';
import type {
  AvailabilityMode,
  BrandItem,
  CategoryItem,
  CouponItem,
  HeroSlide,
  Product,
  ProductFacets,
  StorefrontBootstrapPayload,
  StoreSettings,
  VideoReel,
  VisualPreset,
} from '../../src/shared/types';

export async function getStoreSettings(): Promise<StoreSettings> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(storeSettings)
    .where(eq(storeSettings.id, 'default'))
    .limit(1);
  if (!row) return DEFAULT_STORE_SETTINGS;
  return sanitizeStoreSettings(row.config, DEFAULT_STORE_SETTINGS);
}

export async function saveStoreSettings(patch: unknown): Promise<StoreSettings> {
  const current = await getStoreSettings();
  const next = sanitizeStoreSettings(patch, current);
  const db = getDb();
  await db
    .insert(storeSettings)
    .values({
      id: 'default',
      config: next,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: storeSettings.id,
      set: { config: next, updatedAt: new Date() },
    });
  return next;
}

export async function listCategoriesWithSubcategories(): Promise<CategoryItem[]> {
  const db = getDb();
  const [cats, subs] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.nameEn)),
    db.select().from(subcategories).orderBy(asc(subcategories.sortOrder), asc(subcategories.nameEn)),
  ]);

  const subsByCat = new Map<string, CategoryItem['subCategories']>();
  for (const s of subs) {
    const arr = subsByCat.get(s.categoryId) ?? [];
    arr.push({
      id: s.id,
      slug: s.slug,
      nameEn: s.nameEn,
      nameBn: s.nameBn,
      imageUrl: s.imageUrl ?? undefined,
      visualPreset: s.visualPreset as VisualPreset,
    });
    subsByCat.set(s.categoryId, arr);
  }

  return cats.map((c) => ({
    id: c.id,
    slug: c.slug,
    nameEn: c.nameEn,
    nameBn: c.nameBn,
    iconKey: c.iconKey as CategoryItem['iconKey'],
    sortOrder: c.sortOrder,
    subCategories: subsByCat.get(c.id) ?? [],
  }));
}

export async function listBrands(): Promise<BrandItem[]> {
  const db = getDb();
  const rows = await db.select().from(brands).orderBy(asc(brands.name));
  return rows.map((b) => ({
    id: b.id,
    slug: b.slug,
    name: b.name,
    logoUrl: b.logoUrl ?? undefined,
  }));
}

export async function listHeroSlides(activeOnly = true): Promise<HeroSlide[]> {
  const db = getDb();
  const rows = activeOnly
    ? await db
        .select()
        .from(heroSlides)
        .where(eq(heroSlides.active, true))
        .orderBy(asc(heroSlides.sortOrder))
    : await db.select().from(heroSlides).orderBy(asc(heroSlides.sortOrder));

  return rows.map((s) => ({
    id: s.id,
    eyebrowEn: s.eyebrowEn,
    eyebrowBn: s.eyebrowBn,
    titleEn: s.titleEn,
    titleBn: s.titleBn,
    subtitleEn: s.subtitleEn,
    subtitleBn: s.subtitleBn,
    ctaLabelEn: s.ctaLabelEn,
    ctaLabelBn: s.ctaLabelBn,
    ctaPath: s.ctaPath,
    secondaryLabelEn: s.secondaryLabelEn,
    secondaryLabelBn: s.secondaryLabelBn,
    secondaryPath: s.secondaryPath,
    imageUrl: s.imageUrl ?? undefined,
    bgTone: s.bgTone,
    sortOrder: s.sortOrder,
    active: s.active,
  }));
}

export async function listVideoReels(): Promise<VideoReel[]> {
  const db = getDb();
  const rows = await db.select().from(videoReels).orderBy(asc(videoReels.sortOrder));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    date: r.date,
    duration: r.duration,
    viewsLabel: r.viewsLabel,
    categoryName: r.categoryName,
    productSlug: r.productSlug,
    visualPreset: r.visualPreset as VisualPreset,
    imageUrl: r.imageUrl ?? undefined,
    summary: r.summary,
  }));
}

export async function listCoupons(activeOnly = false): Promise<CouponItem[]> {
  const db = getDb();
  const rows = activeOnly
    ? await db.select().from(coupons).where(eq(coupons.active, true)).orderBy(asc(coupons.code))
    : await db.select().from(coupons).orderBy(asc(coupons.code));

  return rows.map((c) => ({
    code: c.code,
    discountBdt: c.discountBdt,
    minSubtotalBdt: c.minSubtotalBdt,
    label: c.label,
    active: c.active,
  }));
}

export async function hydrateProductsByIds(
  productIds: string[],
  includeReviews = false
): Promise<Product[]> {
  if (productIds.length === 0) return [];
  const db = getDb();

  const [prodRows, varRows, mediaRows, tierRows, catRows, subRows, reviewRows] = await Promise.all([
    db.select().from(products).where(inArray(products.id, productIds)),
    db
      .select()
      .from(productVariants)
      .where(inArray(productVariants.productId, productIds))
      .orderBy(asc(productVariants.label), asc(productVariants.id)),
    db
      .select()
      .from(productMedia)
      .where(inArray(productMedia.productId, productIds))
      .orderBy(asc(productMedia.sortOrder)),
    db
      .select()
      .from(comboTiers)
      .where(inArray(comboTiers.productId, productIds))
      .orderBy(asc(comboTiers.qty)),
    db.select().from(categories),
    db.select().from(subcategories),
    includeReviews
      ? db
          .select()
          .from(productReviews)
          .where(inArray(productReviews.productId, productIds))
          .orderBy(desc(productReviews.createdAt))
          .limit(50)
      : Promise.resolve([]),
  ]);

  const catMap = new Map(catRows.map((c) => [c.id, c]));
  const subMap = new Map(subRows.map((s) => [s.id, s]));

  const varsByProd = new Map<string, Product['variants']>();
  for (const v of varRows) {
    const arr = varsByProd.get(v.productId) ?? [];
    arr.push({
      id: v.id,
      sku: v.sku,
      barcode: v.barcode ?? undefined,
      label: v.label,
      size: v.size ?? undefined,
      color: v.color ?? undefined,
      priceBdt: v.priceBdt,
      compareAtBdt: v.compareAtBdt ?? undefined,
      costPriceBdt: v.costPriceBdt,
      stockQty: v.stockQty,
      weightGrams: v.weightGrams,
    });
    varsByProd.set(v.productId, arr);
  }

  const mediaByProd = new Map<string, NonNullable<Product['media']>>();
  for (const m of mediaRows) {
    const arr = mediaByProd.get(m.productId) ?? [];
    arr.push({
      id: m.id,
      url: m.url,
      thumbUrl: m.thumbUrl ?? undefined,
      altText: m.altText ?? undefined,
      sortOrder: m.sortOrder,
      isPrimary: m.isPrimary,
    });
    mediaByProd.set(m.productId, arr);
  }

  const tiersByProd = new Map<string, Product['comboTiers']>();
  for (const t of tierRows) {
    const arr = tiersByProd.get(t.productId) ?? [];
    arr.push({
      id: t.id,
      qty: t.qty,
      titleEn: t.titleEn,
      titleBn: t.titleBn,
      discountBdt: t.discountBdt,
      freeDelivery: t.freeDelivery,
    });
    tiersByProd.set(t.productId, arr);
  }

  const reviewsByProd = new Map<string, NonNullable<Product['reviews']>>();
  for (const r of reviewRows) {
    const arr = reviewsByProd.get(r.productId) ?? [];
    arr.push({
      id: r.id,
      productId: r.productId,
      authorName: r.authorName,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: r.verifiedPurchase,
      createdAt: r.createdAt.toISOString(),
    });
    reviewsByProd.set(r.productId, arr);
  }

  const byId = new Map<string, Product>();
  for (const p of prodRows) {
    const cat = catMap.get(p.categoryId);
    const sub = p.subcategoryId ? subMap.get(p.subcategoryId) : undefined;
    const media = mediaByProd.get(p.id) ?? [];
    const primaryImg = media.find((m) => m.isPrimary)?.url ?? media[0]?.url ?? p.imageUrl ?? undefined;

    byId.set(p.id, {
      id: p.id,
      slug: p.slug,
      titleEn: p.titleEn,
      titleBn: p.titleBn,
      categorySlug: cat?.slug ?? 'uncategorized',
      categoryName: cat?.nameEn ?? 'General',
      subcategorySlug: sub?.slug,
      subcategoryName: sub?.nameEn,
      brand: p.brandName,
      imageUrl: primaryImg,
      media,
      visualPreset: p.visualPreset as VisualPreset,
      priceBdt: p.priceBdt,
      compareAtBdt: p.compareAtBdt ?? undefined,
      ratingAvg: Number(p.ratingAvg),
      reviewCount: p.reviewCount,
      soldCount: p.soldCount,
      repurchasePct: p.repurchasePct,
      originTag: p.originTag,
      leadTimeDays: p.leadTimeDays,
      availability: p.availability as AvailabilityMode,
      status: p.status as Product['status'],
      isPremiumSeller: p.isPremiumSeller,
      isNew: p.isNew,
      freeDelivery: p.freeDelivery,
      flashSale: p.flashSale,
      descriptionEn: p.descriptionEn,
      descriptionBn: p.descriptionBn,
      banglishTokens: Array.isArray(p.banglishTokens) ? p.banglishTokens : [],
      variants: varsByProd.get(p.id) ?? [],
      comboTiers: tiersByProd.get(p.id) ?? [],
      sizeChart: p.sizeChart ?? undefined,
      specs: p.specs ?? {},
      seller: p.seller ?? undefined,
      ...(includeReviews ? { reviews: reviewsByProd.get(p.id) ?? [] } : {}),
    });
  }

  return productIds.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p));
}

export async function getProductById(id: string, includeReviews = false): Promise<Product | null> {
  const list = await hydrateProductsByIds([id], includeReviews);
  return list[0] ?? null;
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  const db = getDb();
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.slug, slug), eq(products.status, 'active')))
    .limit(1);
  if (!row) return null;
  return getProductById(row.id, true);
}

/**
 * Lightweight Storefront Bootstrap — NEVER dumps all 20,000+ products.
 * Returns config + small curated slices (max 12–16 items each).
 */
export async function getStorefrontBootstrap(): Promise<StorefrontBootstrapPayload> {
  const db = getDb();
  const env = getEnv();

  const [settings, catList, brandList, slides, reels, activeCoupons, flashRows, trendingRows, newRows, featuredRows] =
    await Promise.all([
      getStoreSettings(),
      listCategoriesWithSubcategories(),
      listBrands(),
      listHeroSlides(true),
      listVideoReels(),
      listCoupons(true),
      db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.status, 'active'), eq(products.flashSale, true)))
        .orderBy(desc(products.soldCount))
        .limit(12),
      db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.status, 'active'))
        .orderBy(desc(products.soldCount))
        .limit(16),
      db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.status, 'active'), eq(products.isNew, true)))
        .orderBy(desc(products.createdAt))
        .limit(12),
      db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.status, 'active'))
        .orderBy(desc(products.ratingAvg), desc(products.soldCount))
        .limit(16),
    ]);

  const uniqueIds = Array.from(
    new Set([
      ...flashRows.map((r) => r.id),
      ...trendingRows.map((r) => r.id),
      ...newRows.map((r) => r.id),
      ...featuredRows.map((r) => r.id),
    ])
  );
  const hydrated = await hydrateProductsByIds(uniqueIds, false);
  const byId = new Map(hydrated.map((p) => [p.id, p]));

  const pick = (rows: Array<{ id: string }>) =>
    rows.map((r) => byId.get(r.id)).filter((p): p is Product => Boolean(p));

  const featuredFunnelProduct =
    hydrated.find((p) => (p.comboTiers?.length ?? 0) > 1) ?? hydrated[0];

  return {
    settings,
    categories: catList,
    brands: brandList,
    heroSlides: slides,
    videoReels: reels,
    coupons: activeCoupons,
    flashSale: pick(flashRows),
    trending: pick(trendingRows),
    newArrivals: pick(newRows),
    featured: pick(featuredRows),
    featuredFunnelSlug: featuredFunnelProduct?.slug ?? 'royal-cotton-panjabi',
    ...(env.TURNSTILE_SITE_KEY ? { turnstileSiteKey: env.TURNSTILE_SITE_KEY } : {}),
  };
}

export interface ProductQueryParams {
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
  sort?: 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
  page?: number;
  limit?: number;
  includeDrafts?: boolean;
  status?: 'all' | 'active' | 'draft' | 'archived';
}

export async function queryProductsServerSide(params: ProductQueryParams): Promise<{
  items: Product[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  facets: ProductFacets;
  engine: 'meilisearch' | 'postgres';
  latencyMs: number;
}> {
  const started = Date.now();
  const limit = Math.min(60, Math.max(1, params.limit ?? 24));
  const page = Math.max(1, params.page ?? 1);

  // 1. Try Meilisearch first for public catalog queries
  if (!params.includeDrafts) {
    const meiliResult = await searchMeilisearch({ ...params, page, limit });
    if (meiliResult) {
      const items = await hydrateProductsByIds(meiliResult.hitIds, false);
      return {
        items,
        total: meiliResult.total,
        page,
        limit,
        hasMore: page * limit < meiliResult.total,
        facets: meiliResult.facets,
        engine: 'meilisearch',
        latencyMs: Date.now() - started,
      };
    }
  }

  // 2. Indexed PostgreSQL fallback (with Banglish expansion + pg_trgm/ILIKE)
  const db = getDb();
  const conditions = [];
  if (params.status && params.status !== 'all') {
    conditions.push(eq(products.status, params.status));
  } else if (!params.includeDrafts) {
    conditions.push(eq(products.status, 'active'));
  }

  if (params.category && params.category !== 'all') {
    const [cat] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, params.category))
      .limit(1);
    if (!cat) {
      return {
        items: [],
        total: 0,
        page,
        limit,
        hasMore: false,
        facets: { brands: {}, sizes: {}, colors: {}, categories: {} },
        engine: 'postgres',
        latencyMs: Date.now() - started,
      };
    }
    conditions.push(eq(products.categoryId, cat.id));
  }

  if (params.subcategory && params.subcategory !== 'all') {
    const [sub] = await db
      .select({ id: subcategories.id })
      .from(subcategories)
      .where(eq(subcategories.slug, params.subcategory))
      .limit(1);
    if (!sub) {
      return {
        items: [],
        total: 0,
        page,
        limit,
        hasMore: false,
        facets: { brands: {}, sizes: {}, colors: {}, categories: {} },
        engine: 'postgres',
        latencyMs: Date.now() - started,
      };
    }
    conditions.push(eq(products.subcategoryId, sub.id));
  }

  if (params.brand && params.brand !== 'all') {
    conditions.push(sql`lower(${products.brandName}) = lower(${params.brand})`);
  }
  if (typeof params.minPrice === 'number' && params.minPrice > 0) {
    conditions.push(gte(products.priceBdt, Math.floor(params.minPrice)));
  }
  if (typeof params.maxPrice === 'number' && params.maxPrice > 0) {
    conditions.push(lte(products.priceBdt, Math.floor(params.maxPrice)));
  }
  if (params.availability && params.availability !== 'all') {
    conditions.push(eq(products.availability, params.availability));
  }
  if (params.flashSaleOnly) {
    conditions.push(eq(products.flashSale, true));
  }
  if (params.freeDeliveryOnly) {
    conditions.push(eq(products.freeDelivery, true));
  }
  if (params.inStockOnly) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = ${products.id} AND pv.stock_qty > 0)`
    );
  }
  if (params.size && params.size !== 'all') {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = ${products.id} AND lower(pv.size) = lower(${params.size}))`
    );
  }
  if (params.color && params.color !== 'all') {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = ${products.id} AND lower(pv.color) = lower(${params.color}))`
    );
  }

  if (params.q && params.q.trim()) {
    const tokens = expandBanglishQuery(params.q).slice(0, 12);
    const tokenConds = tokens.map((tok) => {
      const pattern = `%${tok}%`;
      return sql`(
        ${products.titleEn} ILIKE ${pattern}
        OR ${products.titleBn} ILIKE ${pattern}
        OR ${products.brandName} ILIKE ${pattern}
        OR ${products.banglishTokens}::text ILIKE ${pattern}
        OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = ${products.id} AND (pv.sku ILIKE ${pattern} OR pv.barcode ILIKE ${pattern}))
      )`;
    });
    if (tokenConds.length > 0) {
      conditions.push(or(...tokenConds));
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const orderByClause =
    params.sort === 'price_asc'
      ? [asc(products.priceBdt), desc(products.id)]
      : params.sort === 'price_desc'
        ? [desc(products.priceBdt), desc(products.id)]
        : params.sort === 'rating'
          ? [desc(products.ratingAvg), desc(products.soldCount)]
          : params.sort === 'newest'
            ? [desc(products.createdAt), desc(products.id)]
            : [desc(products.soldCount), desc(products.id)];

  const [countRes, idRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .where(whereClause),
    db
      .select({ id: products.id })
      .from(products)
      .where(whereClause)
      .orderBy(...orderByClause)
      .limit(limit)
      .offset((page - 1) * limit),
  ]);

  const total = countRes[0]?.total ?? 0;
  const items = await hydrateProductsByIds(
    idRows.map((r) => r.id),
    false
  );

  // Compute facets from PostgreSQL for active catalog
  const pool = getPool();
  const [brandFacets, sizeFacets, colorFacets, catFacets] = await Promise.all([
    pool.query<{ k: string; c: number }>(
      `SELECT brand_name AS k, COUNT(*)::int AS c FROM products WHERE status = 'active' GROUP BY brand_name ORDER BY c DESC LIMIT 40`
    ),
    pool.query<{ k: string; c: number }>(
      `SELECT pv.size AS k, COUNT(DISTINCT pv.product_id)::int AS c
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE p.status = 'active' AND pv.size IS NOT NULL AND pv.size <> ''
       GROUP BY pv.size ORDER BY c DESC LIMIT 30`
    ),
    pool.query<{ k: string; c: number }>(
      `SELECT pv.color AS k, COUNT(DISTINCT pv.product_id)::int AS c
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE p.status = 'active' AND pv.color IS NOT NULL AND pv.color <> ''
       GROUP BY pv.color ORDER BY c DESC LIMIT 30`
    ),
    pool.query<{ k: string; c: number }>(
      `SELECT c.slug AS k, COUNT(p.id)::int AS c
       FROM products p
       JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active'
       GROUP BY c.slug ORDER BY c DESC`
    ),
  ]);

  const toRecord = (rows: Array<{ k: string; c: number }>) => {
    const rec: Record<string, number> = {};
    for (const r of rows) rec[r.k] = r.c;
    return rec;
  };

  return {
    items,
    total,
    page,
    limit,
    hasMore: page * limit < total,
    facets: {
      brands: toRecord(brandFacets.rows),
      sizes: toRecord(sizeFacets.rows),
      colors: toRecord(colorFacets.rows),
      categories: toRecord(catFacets.rows),
    },
    engine: 'postgres',
    latencyMs: Date.now() - started,
  };
}
