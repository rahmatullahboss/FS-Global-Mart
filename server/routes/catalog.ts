import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import { getDb } from '../db/client';
import { productReviews, products } from '../db/schema';
import { asyncHandler, AppError, ok } from '../middleware/errorHandler';
import { sendCachedJson, setPublicCacheHeaders } from '../middleware/cache';
import { validateBody } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import {
  getProductBySlug,
  getStorefrontBootstrap,
  getStoreSettings,
  listCategoriesWithSubcategories,
  listCoupons,
  queryProductsServerSide,
} from '../services/catalog';
import { buildPublicZoneSummary } from '../../src/shared/settings';
import { getEnv } from '../config/env';

export const catalogRouter = Router();

// Lightweight storefront bootstrap (config + curated slices, NEVER all products)
catalogRouter.get(
  '/storefront/bootstrap',
  asyncHandler(async (req, res) => {
    const payload = await getStorefrontBootstrap();
    sendCachedJson(req, res, ok(payload), {
      maxAgeSeconds: 30,
      sMaxAgeSeconds: 60,
      staleWhileRevalidateSeconds: 300,
    });
  })
);

catalogRouter.get(
  '/settings/public',
  asyncHandler(async (req, res) => {
    const settings = await getStoreSettings();
    const zones = buildPublicZoneSummary(settings);
    sendCachedJson(req, res, ok({ settings, zones }), {
      maxAgeSeconds: 60,
      sMaxAgeSeconds: 120,
      staleWhileRevalidateSeconds: 600,
    });
  })
);

catalogRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const categories = await listCategoriesWithSubcategories();
    sendCachedJson(req, res, ok({ categories }), {
      maxAgeSeconds: 60,
      sMaxAgeSeconds: 300,
      staleWhileRevalidateSeconds: 600,
    });
  })
);

catalogRouter.get(
  '/coupons',
  asyncHandler(async (req, res) => {
    const coupons = await listCoupons(true);
    sendCachedJson(req, res, ok({ coupons }), {
      maxAgeSeconds: 30,
      sMaxAgeSeconds: 60,
      staleWhileRevalidateSeconds: 180,
    });
  })
);

export function parseProductQuery(q: Record<string, unknown>) {
  const numOpt = (v: unknown) => {
    if (v === undefined || v === null || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const boolOpt = (v: unknown) => v === 'true' || v === '1' || v === true;

  const rawSort = typeof q.sort === 'string' ? q.sort.trim() : 'popular';
  const normalizedSort =
    rawSort === 'price-asc'
      ? 'price_asc'
      : rawSort === 'price-desc'
        ? 'price_desc'
        : rawSort;
  const sort = (
    ['popular', 'price_asc', 'price_desc', 'rating', 'newest'].includes(normalizedSort)
      ? normalizedSort
      : 'popular'
  ) as 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';

  return {
    q: typeof q.q === 'string' ? q.q.trim() : undefined,
    category: typeof q.category === 'string' ? q.category.trim() : undefined,
    subcategory: typeof q.subcategory === 'string' ? q.subcategory.trim() : undefined,
    brand: typeof q.brand === 'string' ? q.brand.trim() : undefined,
    size: typeof q.size === 'string' ? q.size.trim() : undefined,
    color: typeof q.color === 'string' ? q.color.trim() : undefined,
    minPrice: numOpt(q.minPrice),
    maxPrice: numOpt(q.maxPrice),
    availability: typeof q.availability === 'string' ? q.availability.trim() : undefined,
    inStockOnly: boolOpt(q.inStockOnly) || boolOpt(q.inStock),
    flashSaleOnly: boolOpt(q.flashSaleOnly) || boolOpt(q.flashSale),
    freeDeliveryOnly: boolOpt(q.freeDeliveryOnly) || boolOpt(q.freeDelivery),
    sort,
    page: numOpt(q.page) ?? 1,
    limit: numOpt(q.limit) ?? 24,
  };
}

// Paginated + faceted server-side product listing
catalogRouter.get(
  '/products',
  asyncHandler(async (req, res) => {
    const query = parseProductQuery(req.query as Record<string, unknown>);
    const result = await queryProductsServerSide(query);
    sendCachedJson(
      req,
      res,
      ok(
        {
          items: result.items,
          facets: result.facets,
          engine: result.engine,
          total: result.total,
          page: result.page,
          limit: result.limit,
          hasMore: result.hasMore,
        },
        {
          total: result.total,
          page: result.page,
          limit: result.limit,
          hasMore: result.hasMore,
          latencyMs: result.latencyMs,
        }
      ),
      { maxAgeSeconds: 15, sMaxAgeSeconds: 45, staleWhileRevalidateSeconds: 180 }
    );
  })
);

// Instant search endpoint (Meilisearch + Banglish synonyms + PG trigram fallback)
catalogRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const query = parseProductQuery(req.query as Record<string, unknown>);
    const result = await queryProductsServerSide({
      ...query,
      limit: Math.min(24, query.limit ?? 10),
    });
    sendCachedJson(
      req,
      res,
      ok(
        {
          items: result.items,
          facets: result.facets,
          engine: result.engine,
          total: result.total,
          page: result.page,
          limit: result.limit,
          hasMore: result.hasMore,
        },
        {
          total: result.total,
          page: result.page,
          limit: result.limit,
          hasMore: result.hasMore,
          latencyMs: result.latencyMs,
        }
      ),
      { maxAgeSeconds: 10, sMaxAgeSeconds: 30, staleWhileRevalidateSeconds: 120 }
    );
  })
);

// Visual/keyword image search endpoint (matches filename & user hint against catalog)
catalogRouter.post(
  '/search/image',
  asyncHandler(async (req, res) => {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
    const hint = typeof req.body?.hint === 'string' ? req.body.hint : '';
    const cleaned = `${hint} ${filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')}`.trim();
    const result = await queryProductsServerSide({
      q: cleaned || undefined,
      page: 1,
      limit: 8,
    });
    res.json(ok(result.items));
  })
);

// Single product detail by slug (includes reviews & relatedProducts)
catalogRouter.get(
  '/products/:slug',
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug || '').trim();
    if (!slug) throw new AppError(400, 'INVALID_SLUG', 'Product slug is required.');
    const product = await getProductBySlug(slug);
    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
    }

    const db = getDb();
    const [reviewRows, relatedResult] = await Promise.all([
      db
        .select()
        .from(productReviews)
        .where(eq(productReviews.productId, product.id))
        .orderBy(desc(productReviews.createdAt))
        .limit(30),
      queryProductsServerSide({
        category: product.categorySlug,
        page: 1,
        limit: 5,
      }),
    ]);

    const reviews = reviewRows.map((r) => ({
      id: r.id,
      productId: r.productId,
      authorName: r.authorName,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: r.verifiedPurchase,
      createdAt: r.createdAt.toISOString(),
    }));

    const relatedProducts = relatedResult.items
      .filter((p) => p.id !== product.id)
      .slice(0, 4);

    sendCachedJson(
      req,
      res,
      ok({
        ...product,
        reviews,
        relatedProducts,
        product,
      }),
      {
        maxAgeSeconds: 30,
        sMaxAgeSeconds: 120,
        staleWhileRevalidateSeconds: 300,
      }
    );
  })
);

const createReviewSchema = z.object({
  authorName: z.string().trim().min(2).max(80),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(4).max(1000),
});

catalogRouter.post(
  '/products/:slug/reviews',
  rateLimit({ keyPrefix: 'review', maxRequests: 10, windowSeconds: 3600 }),
  validateBody(createReviewSchema),
  asyncHandler(async (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const db = getDb();
    const [prod] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);
    if (!prod) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');

    const body = req.body as z.infer<typeof createReviewSchema>;
    const reviewId = `rev-${crypto.randomUUID()}`;
    const createdAt = new Date();
    await db.insert(productReviews).values({
      id: reviewId,
      productId: prod.id,
      authorName: body.authorName,
      rating: body.rating,
      comment: body.comment,
      verifiedPurchase: false,
      createdAt,
    });

    const [agg] = await db
      .select({
        avg: sql<string>`round(avg(${productReviews.rating})::numeric, 2)::text`,
        count: sql<number>`count(*)::int`,
      })
      .from(productReviews)
      .where(eq(productReviews.productId, prod.id));

    await db
      .update(products)
      .set({
        ratingAvg: agg?.avg ?? '4.80',
        reviewCount: agg?.count ?? 1,
        updatedAt: new Date(),
      })
      .where(eq(products.id, prod.id));

    res.status(201).json(
      ok({
        id: reviewId,
        review: {
          id: reviewId,
          productId: prod.id,
          authorName: body.authorName,
          rating: body.rating,
          comment: body.comment,
          verifiedPurchase: false,
          createdAt: createdAt.toISOString(),
        },
        ratingAvg: Number(agg?.avg ?? body.rating),
        reviewCount: agg?.count ?? 1,
      })
    );
  })
);

// Dynamic XML Sitemap & robots.txt (mounted at root in server/app.ts too)
export async function renderSitemapXml(): Promise<string> {
  const env = getEnv();
  const origin = env.APP_ORIGIN.replace(/\/$/, '');
  const db = getDb();

  const [catRows, prodRows] = await Promise.all([
    db.select({ slug: products.slug, updatedAt: products.updatedAt }).from(products).where(eq(products.status, 'active')).limit(25000),
    listCategoriesWithSubcategories(),
  ]);

  const staticPaths = [
    '/',
    '/products',
    '/categories',
    '/track',
    '/delivery-info',
    '/about',
    '/contact',
    '/privacy-policy',
    '/return-refund-policy',
    '/terms-conditions',
  ];
  const urls: string[] = [
    ...staticPaths.map(
      (p) => `  <url><loc>${origin}${p}</loc><changefreq>daily</changefreq><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`
    ),
    ...prodRows.map(
      (c) => `  <url><loc>${origin}/shop/${encodeURIComponent(c.slug)}</loc><changefreq>daily</changefreq><priority>0.8</priority></url>`
    ),
    ...catRows.map(
      (p) =>
        `  <url><loc>${origin}/product/${encodeURIComponent(p.slug)}</loc><lastmod>${p.updatedAt.toISOString().slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`
    ),
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
}

export function attachSeoRoutes(app: import('express').Express): void {
  app.get(
    '/sitemap.xml',
    asyncHandler(async (_req, res) => {
      const xml = await renderSitemapXml();
      setPublicCacheHeaders(res, {
        maxAgeSeconds: 300,
        sMaxAgeSeconds: 1800,
        staleWhileRevalidateSeconds: 3600,
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.status(200).send(xml);
    })
  );

  app.get('/robots.txt', (_req, res) => {
    const env = getEnv();
    const origin = env.APP_ORIGIN.replace(/\/$/, '');
    setPublicCacheHeaders(res, {
      maxAgeSeconds: 3600,
      sMaxAgeSeconds: 86400,
      staleWhileRevalidateSeconds: 86400,
    });
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res
      .status(200)
      .send(
        `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/v1/admin\nDisallow: /api/v1/account\nSitemap: ${origin}/sitemap.xml\n`
      );
  });
}
