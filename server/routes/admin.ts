import { Router, type RequestHandler } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getEnv } from '../config/env';
import { getDb } from '../db/client';
import {
  adminUsers,
  brands,
  categories,
  codSettlementBatches,
  comboTiers,
  contactInquiries,
  coupons,
  fraudBlocklist,
  heroSlides,
  incompleteCheckouts,
  orderCallLogs,
  orderItems,
  orders,
  productMedia,
  products,
  productVariants,
  stockMovements,
  subcategories,
  supportTickets,
} from '../db/schema';
import {
  ADMIN_COOKIE,
  clearSessionCookie,
  createSession,
  extractBearerOrCookieToken,
  hashPassword,
  requireAdmin,
  requireAdminRole,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from '../middleware/auth';
import { HttpError } from '../middleware/errorHandler';
import { rateLimit } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { purgeCloudflareCache } from '../middleware/cache';
import { validateAndNormalizeBdPhone } from '../../src/shared/bd';
import {
  getStoreSettings,
  hydrateProductsByIds,
  listBrands,
  listCategoriesWithSubcategories,
  listHeroSlides,
  queryProductsServerSide as queryCatalogProducts,
  saveStoreSettings,
} from '../services/catalog';
import {
  createOrderAtomic,
  computeAdminOverview as getAdminOverview,
  listOrdersPaginated,
  updateOrderStatusTransactional as updateOrderStatus,
} from '../services/orders';
import {
  calculatePathaoPricePlan,
  dispatchOrderToCourier,
  timingSafeEqualStr,
} from '../services/couriers';
import {
  enqueueProductOutboxEvent,
  reindexAllProductsToMeilisearch,
  syncProductToMeilisearch,
} from '../services/meilisearch';
import { processAndUploadImage } from '../services/media';
import { getSecretStatusChecklist } from '../integrations';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const adminLoginRateLimit = rateLimit({
  keyPrefix: 'admin-auth',
  maxRequests: 10,
  windowSeconds: 15 * 60,
});

const adminSetupSchema = z.object({
  email: z.string().email().max(160),
  name: z.string().trim().min(2).max(120),
  passphrase: z.string().min(10).max(128).optional(),
  password: z.string().min(10).max(128).optional(),
  setupToken: z.string().min(16).optional(),
});

const adminLoginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(6).max(128),
});

function invalidatePublicCache(extraPaths: string[] = []): void {
  const env = getEnv();
  const origin = env.APP_ORIGIN.replace(/\/$/, '');
  const urls = [
    `${origin}/api/v1/storefront/bootstrap`,
    `${origin}/api/v1/settings/public`,
    `${origin}/api/v1/products`,
    `${origin}/sitemap.xml`,
    ...extraPaths.map((p) => `${origin}${p}`),
  ];
  void purgeCloudflareCache(urls);
}

// ---------- Admin Auth ----------

router.get('/admin/auth/status', async (_req, res, next) => {
  try {
    const db = getDb();
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(adminUsers);
    res.json({
      hasAdmin: (row?.count ?? 0) > 0,
      setupTokenConfigured: Boolean(getEnv().ADMIN_SETUP_TOKEN),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/admin/auth/setup', adminLoginRateLimit, validateBody(adminSetupSchema), async (req, res, next) => {
  try {
    const env = getEnv();
    if (!env.ADMIN_SETUP_TOKEN) {
      throw new HttpError(
        403,
        'ADMIN_SETUP_DISABLED',
        'Admin bootstrap via HTTP is disabled. Set ADMIN_SETUP_TOKEN or run `npm run admin:seed` on the server.'
      );
    }

    const headerToken = String(req.headers['x-admin-setup-token'] ?? '').trim();
    const bodyToken = String(req.body.setupToken ?? '').trim();
    const providedToken = headerToken || bodyToken;
    if (!providedToken || !timingSafeEqualStr(providedToken, env.ADMIN_SETUP_TOKEN)) {
      throw new HttpError(403, 'INVALID_SETUP_TOKEN', 'Valid X-Admin-Setup-Token is required.');
    }

    const rawSecret = req.body.password ?? req.body.passphrase;
    if (!rawSecret) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Password (min 10 characters) is required.');
    }

    const db = getDb();
    const [existing] = await db.select({ count: sql<number>`count(*)::int` }).from(adminUsers);
    if ((existing?.count ?? 0) > 0) {
      throw new HttpError(409, 'ADMIN_ALREADY_EXISTS', 'An admin account already exists.');
    }

    const email = req.body.email.trim().toLowerCase();
    const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const passHash = hashPassword(rawSecret);

    await db.insert(adminUsers).values({
      id,
      email,
      name: req.body.name.trim(),
      role: 'owner',
      passwordHash: passHash,
    });

    const ttlMs = 7 * 24 * 60 * 60 * 1000;
    const session = await createSession({
      kind: 'admin',
      subjectId: id,
      role: 'owner',
      ttlMs,
    });
    setSessionCookie(res, ADMIN_COOKIE, session.rawToken, ttlMs);

    res.status(201).json({
      sessionToken: session.rawToken,
      admin: { id, email, name: req.body.name.trim(), role: 'owner' },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/admin/auth/login', adminLoginRateLimit, validateBody(adminLoginSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const email = req.body.email.trim().toLowerCase();
    const [admin] = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.email, email))
      .limit(1);

    if (!admin || !verifyPassword(req.body.password, admin.passwordHash)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid admin email or password.');
    }

    const ttlMs = 7 * 24 * 60 * 60 * 1000;
    const session = await createSession({
      kind: 'admin',
      subjectId: admin.id,
      role: admin.role,
      ttlMs,
    });
    setSessionCookie(res, ADMIN_COOKIE, session.rawToken, ttlMs);

    res.json({
      sessionToken: session.rawToken,
      admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/admin/auth/logout', requireAdmin, async (req, res, next) => {
  try {
    const rawSid = extractBearerOrCookieToken(req, ADMIN_COOKIE);
    if (rawSid) {
      await revokeSession(rawSid);
    }
    clearSessionCookie(res, ADMIN_COOKIE);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/auth/me', requireAdmin, (req, res) => {
  res.json({
    admin: {
      id: req.admin!.id,
      email: req.admin!.email,
      name: req.admin!.name,
      role: req.admin!.role,
    },
  });
});

// ---------- Protected Internal Docs (Never expose infra/) ----------

const DOCS_DIR = path.resolve(process.cwd(), 'docs');

router.get('/docs', requireAdmin, async (_req, res, next) => {
  try {
    const entries = await fs.readdir(DOCS_DIR, { withFileTypes: true }).catch(() => []);
    const docs = entries
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => ({
        slug: e.name.replace(/\.md$/, ''),
        filename: e.name,
      }))
      .sort((a, b) => a.filename.localeCompare(b.filename));
    res.json({ docs });
  } catch (err) {
    next(err);
  }
});

router.get('/docs/:slug', requireAdmin, async (req, res, next) => {
  try {
    const slug = String(req.params.slug ?? '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!slug || slug.includes('..')) {
      throw new HttpError(400, 'INVALID_DOC_SLUG', 'Invalid document slug.');
    }
    const targetPath = path.resolve(DOCS_DIR, `${slug}.md`);
    if (!targetPath.startsWith(DOCS_DIR + path.sep)) {
      throw new HttpError(403, 'FORBIDDEN_PATH', 'Access outside docs/ is forbidden.');
    }
    const content = await fs.readFile(targetPath, 'utf8').catch(() => null);
    if (content === null) {
      throw new HttpError(404, 'DOC_NOT_FOUND', 'Document not found.');
    }
    res.json({ slug, content });
  } catch (err) {
    next(err);
  }
});

// ---------- Admin Overview & Paginated Operational Endpoints ----------

router.get('/admin/overview', requireAdmin, async (_req, res, next) => {
  try {
    const overview = await getAdminOverview();
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/orders', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const data = await listOrdersPaginated({ page, limit, status, q });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/products', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 24)));
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const data = await queryCatalogProducts({
      q,
      category,
      page,
      limit,
      includeDrafts: true,
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/incomplete', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    const db = getDb();

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(incompleteCheckouts);

    const rows = await db
      .select()
      .from(incompleteCheckouts)
      .orderBy(desc(incompleteCheckouts.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit);

    res.json({
      items: rows.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        customerName: r.customerName ?? undefined,
        phone: r.phone,
        district: r.district ?? undefined,
        address: r.address ?? undefined,
        items: r.items,
        estimatedTotalBdt: r.estimatedTotalBdt,
        convertedOrderNo: r.convertedOrderNo ?? undefined,
        updatedAt: r.updatedAt.toISOString(),
      })),
      total: countRow?.count ?? 0,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/admin/incomplete/:id',
  requireAdmin,
  validateBody(
    z.object({
      convertedOrderNo: z.string().max(60).optional().nullable(),
      status: z.enum(['open', 'contacted', 'converted']).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const nextValue =
        req.body.convertedOrderNo !== undefined
          ? req.body.convertedOrderNo
          : req.body.status === 'contacted'
            ? 'CONTACTED'
            : req.body.status === 'open'
              ? null
              : undefined;
      const [updated] = await db
        .update(incompleteCheckouts)
        .set({
          ...(nextValue !== undefined ? { convertedOrderNo: nextValue } : {}),
          updatedAt: new Date(),
        })
        .where(eq(incompleteCheckouts.id, req.params.id))
        .returning();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Incomplete checkout not found.');
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/admin/movements', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
    const variantId = typeof req.query.variantId === 'string' ? req.query.variantId : undefined;
    const db = getDb();

    const where = variantId ? eq(stockMovements.variantId, variantId) : undefined;
    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(stockMovements)
      .where(where);

    const rows = await db
      .select()
      .from(stockMovements)
      .where(where)
      .orderBy(desc(stockMovements.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    res.json({
      items: rows.map((r) => ({
        id: r.id,
        productId: r.productId,
        productTitle: r.productTitle,
        variantId: r.variantId,
        variantSku: r.variantSku,
        deltaQty: r.deltaQty,
        balanceAfter: r.balanceAfter,
        reason: r.reason,
        refOrderNo: r.refOrderNo ?? undefined,
        actor: r.actor,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
      total: countRow?.count ?? 0,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/tickets', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    const db = getDb();
    const [countRow] = await db.select({ count: sql<number>`count(*)::int` }).from(supportTickets);
    const rows = await db
      .select()
      .from(supportTickets)
      .orderBy(desc(supportTickets.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);
    res.json({ items: rows, total: countRow?.count ?? 0, page, limit });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/admin/tickets/:id',
  requireAdmin,
  validateBody(
    z.object({
      status: z.enum(['open', 'in_progress', 'resolved']),
      adminReply: z.string().max(1500).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [updated] = await db
        .update(supportTickets)
        .set({
          status: req.body.status,
          adminReply: req.body.adminReply ?? null,
          updatedAt: new Date(),
        })
        .where(eq(supportTickets.id, req.params.id))
        .returning();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/admin/inquiries', requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    const db = getDb();
    const [countRow] = await db.select({ count: sql<number>`count(*)::int` }).from(contactInquiries);
    const rows = await db
      .select()
      .from(contactInquiries)
      .orderBy(desc(contactInquiries.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);
    res.json({ items: rows, total: countRow?.count ?? 0, page, limit });
  } catch (err) {
    next(err);
  }
});

// ---------- Fraud Blocklist ----------

router.get('/admin/blocklist', requireAdmin, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(fraudBlocklist)
      .orderBy(desc(fraudBlocklist.createdAt));
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/blocklist',
  requireAdmin,
  validateBody(
    z.object({
      phone: z.string().min(10).max(20),
      level: z.enum(['risky', 'blocked']).default('blocked'),
      reason: z.string().trim().min(3).max(300),
    })
  ),
  async (req, res, next) => {
    try {
      const parsedPhone = validateAndNormalizeBdPhone(req.body.phone);
      if (!parsedPhone.valid) throw new HttpError(400, 'INVALID_PHONE', 'Valid BD phone is required.');
      const db = getDb();
      const [row] = await db
        .insert(fraudBlocklist)
        .values({
          id: `blk_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
          phoneLocal: parsedPhone.local,
          level: req.body.level === 'risky' ? 'high' : 'blocked',
          reason: req.body.reason,
        })
        .onConflictDoUpdate({
          target: fraudBlocklist.phoneLocal,
          set: {
            level: req.body.level === 'risky' ? 'high' : 'blocked',
            reason: req.body.reason,
          },
        })
        .returning();
      res.status(201).json({ item: row });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/blocklist/:phone', requireAdmin, async (req, res, next) => {
  try {
    const parsedPhone = validateAndNormalizeBdPhone(req.params.phone);
    const normalized = parsedPhone.valid ? parsedPhone.local : req.params.phone;
    const db = getDb();
    await db.delete(fraudBlocklist).where(eq(fraudBlocklist.phoneLocal, normalized));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Phase 3: R2 Media Upload & WebP Pipeline ----------

router.post(
  '/admin/media/upload',
  requireAdmin,
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, 'FILE_REQUIRED', 'Image file field `file` is required.');
      }
      const folderRaw = String(req.body?.purpose ?? req.body?.folder ?? 'product');
      const purpose =
        folderRaw === 'banners' || folderRaw === 'hero'
          ? 'hero'
          : folderRaw === 'logos' || folderRaw === 'logo'
            ? 'logo'
            : folderRaw === 'categories' || folderRaw === 'category'
              ? 'category'
              : 'product';

      const result = await processAndUploadImage({
        buffer: req.file.buffer,
        purpose,
        originalName: req.file.originalname,
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Product / Variant / Media CRUD ----------

const variantInputSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().min(2).max(80),
  label: z.string().trim().min(1).max(120),
  size: z.string().trim().max(40).optional(),
  color: z.string().trim().max(40).optional(),
  priceBdt: z.number().int().min(1),
  compareAtPriceBdt: z.number().int().min(1),
  stockQty: z.number().int().min(0),
});

const productUpsertSchema = z.object({
  slug: z.string().trim().min(2).max(140),
  titleEn: z.string().trim().min(2).max(200),
  titleBn: z.string().trim().min(2).max(200),
  shortDescEn: z.string().trim().max(500).default(''),
  shortDescBn: z.string().trim().max(500).default(''),
  descriptionEn: z.string().trim().min(2).max(5000),
  descriptionBn: z.string().trim().min(2).max(5000),
  categoryId: z.string().min(1),
  subcategoryId: z.string().nullable().optional(),
  brandName: z.string().trim().min(1).max(100),
  priceBdt: z.number().int().min(1),
  compareAtPriceBdt: z.number().int().min(1),
  costPriceBdt: z.number().int().min(0).default(0),
  availability: z.enum(['in_stock', 'pre_order', 'out_of_stock']).default('in_stock'),
  preOrderLeadDays: z.number().int().min(1).max(90).nullable().optional(),
  status: z.enum(['active', 'draft', 'archived']).default('active'),
  featured: z.boolean().default(false),
  trending: z.boolean().default(false),
  flashSale: z.boolean().default(false),
  freeDelivery: z.boolean().default(false),
  visualPreset: z.string().default('fashion'),
  banglishTokens: z.array(z.string()).default([]),
  specs: z.record(z.string(), z.string()).default({}),
  variants: z.array(variantInputSchema).min(1),
  media: z
    .array(
      z.object({
        url: z.string().min(1).refine((v) => v.startsWith('http://') || v.startsWith('https://') || v.startsWith('/'), 'Valid URL or path required'),
        altText: z.string().max(200).optional(),
        sortOrder: z.number().int().min(0).default(0),
        isPrimary: z.boolean().default(false),
      })
    )
    .default([]),
  comboTiers: z
    .array(
      z.object({
        minQty: z.number().int().min(2),
        discountBdt: z.number().int().min(1),
        labelEn: z.string().min(1).max(120),
        labelBn: z.string().min(1).max(120),
      })
    )
    .default([]),
});

router.post(
  '/admin/products',
  requireAdmin,
  validateBody(productUpsertSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const body = req.body;
      const productId = `prod_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

      await db.transaction(async (tx) => {
        await tx.insert(products).values({
          id: productId,
          slug: body.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          titleEn: body.titleEn,
          titleBn: body.titleBn,
          descriptionEn: body.descriptionEn,
          descriptionBn: body.descriptionBn,
          categoryId: body.categoryId,
          subcategoryId: body.subcategoryId ?? null,
          brandName: body.brandName,
          imageUrl: body.media?.[0]?.url ?? null,
          priceBdt: body.priceBdt,
          compareAtBdt: Math.max(body.priceBdt, body.compareAtPriceBdt),
          availability: body.availability,
          status: body.status,
          isPremiumSeller: Boolean(body.featured),
          isNew: Boolean(body.trending),
          flashSale: body.flashSale,
          freeDelivery: body.freeDelivery,
          visualPreset: body.visualPreset,
          banglishTokens: body.banglishTokens,
          specs: body.specs,
        });

        for (const v of body.variants) {
          const varId = v.id || `var_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
          await tx.insert(productVariants).values({
            id: varId,
            productId,
            sku: v.sku,
            label: v.label,
            size: v.size ?? null,
            color: v.color ?? null,
            priceBdt: v.priceBdt,
            compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
            costPriceBdt: body.costPriceBdt ?? 0,
            stockQty: v.stockQty,
          });
          if (v.stockQty > 0) {
            await tx.insert(stockMovements).values({
              id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
              productId,
              productTitle: body.titleEn,
              variantId: varId,
              variantSku: v.sku,
              deltaQty: v.stockQty,
              balanceAfter: v.stockQty,
              reason: 'manual_restock',
              actor: req.admin!.email,
            });
          }
        }

        for (let i = 0; i < body.media.length; i++) {
          const m = body.media[i];
          await tx.insert(productMedia).values({
            id: `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            productId,
            url: m.url,
            altText: m.altText ?? body.titleEn,
            sortOrder: m.sortOrder ?? i,
            isPrimary: m.isPrimary || i === 0,
          });
        }

        for (const tier of body.comboTiers) {
          await tx.insert(comboTiers).values({
            id: `cmb_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            productId,
            qty: tier.minQty,
            discountBdt: tier.discountBdt,
            titleEn: tier.labelEn,
            titleBn: tier.labelBn,
          });
        }
      });

      await enqueueProductOutboxEvent('product.upserted', productId);
      void syncProductToMeilisearch(productId).catch(() => undefined);
      invalidatePublicCache([`/api/v1/products/${body.slug}`]);

      const [hydrated] = await hydrateProductsByIds([productId], true);
      res.status(201).json({ product: hydrated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admin/products/:id',
  requireAdmin,
  validateBody(productUpsertSchema.partial()),
  async (req, res, next) => {
    try {
      const db = getDb();
      const productId = req.params.id;
      const [existing] = await db
        .select()
        .from(products)
        .where(eq(products.id, productId))
        .limit(1);
      if (!existing) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');

      const b = req.body;
      await db.transaction(async (tx) => {
        await tx
          .update(products)
          .set({
            ...(b.slug !== undefined ? { slug: b.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-') } : {}),
            ...(b.titleEn !== undefined ? { titleEn: b.titleEn } : {}),
            ...(b.titleBn !== undefined ? { titleBn: b.titleBn } : {}),
            ...(b.descriptionEn !== undefined ? { descriptionEn: b.descriptionEn } : {}),
            ...(b.descriptionBn !== undefined ? { descriptionBn: b.descriptionBn } : {}),
            ...(b.categoryId !== undefined ? { categoryId: b.categoryId } : {}),
            ...(b.subcategoryId !== undefined ? { subcategoryId: b.subcategoryId } : {}),
            ...(b.brandName !== undefined ? { brandName: b.brandName } : {}),
            ...(b.priceBdt !== undefined ? { priceBdt: b.priceBdt } : {}),
            ...(b.compareAtPriceBdt !== undefined ? { compareAtBdt: b.compareAtPriceBdt } : {}),
            ...(b.availability !== undefined ? { availability: b.availability } : {}),
            ...(b.status !== undefined ? { status: b.status } : {}),
            ...(b.featured !== undefined ? { isPremiumSeller: Boolean(b.featured) } : {}),
            ...(b.trending !== undefined ? { isNew: Boolean(b.trending) } : {}),
            ...(b.flashSale !== undefined ? { flashSale: b.flashSale } : {}),
            ...(b.freeDelivery !== undefined ? { freeDelivery: b.freeDelivery } : {}),
            ...(b.visualPreset !== undefined ? { visualPreset: b.visualPreset } : {}),
            ...(b.banglishTokens !== undefined ? { banglishTokens: b.banglishTokens } : {}),
            ...(b.specs !== undefined ? { specs: b.specs } : {}),
            ...(Array.isArray(b.media) && b.media[0]?.url ? { imageUrl: b.media[0].url } : {}),
            updatedAt: new Date(),
          })
          .where(eq(products.id, productId));

        if (Array.isArray(b.variants) && b.variants.length > 0) {
          for (const v of b.variants) {
            if (v.id) {
              await tx
                .update(productVariants)
                .set({
                  sku: v.sku,
                  label: v.label,
                  size: v.size ?? null,
                  color: v.color ?? null,
                  priceBdt: v.priceBdt,
                  compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
                  stockQty: v.stockQty,
                  updatedAt: new Date(),
                })
                .where(and(eq(productVariants.id, v.id), eq(productVariants.productId, productId)));
            } else {
              const varId = `var_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
              await tx.insert(productVariants).values({
                id: varId,
                productId,
                sku: v.sku,
                label: v.label,
                size: v.size ?? null,
                color: v.color ?? null,
                priceBdt: v.priceBdt,
                compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
                stockQty: v.stockQty,
              });
            }
          }
        }

        if (Array.isArray(b.media)) {
          await tx.delete(productMedia).where(eq(productMedia.productId, productId));
          for (let i = 0; i < b.media.length; i++) {
            const m = b.media[i];
            await tx.insert(productMedia).values({
              id: `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
              productId,
              url: m.url,
              altText: m.altText ?? existing.titleEn,
              sortOrder: m.sortOrder ?? i,
              isPrimary: m.isPrimary || i === 0,
            });
          }
        }

        if (Array.isArray(b.comboTiers)) {
          await tx.delete(comboTiers).where(eq(comboTiers.productId, productId));
          for (const tier of b.comboTiers) {
            await tx.insert(comboTiers).values({
              id: `cmb_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
              productId,
              qty: tier.minQty,
              discountBdt: tier.discountBdt,
              titleEn: tier.labelEn,
              titleBn: tier.labelBn,
            });
          }
        }
      });

      await enqueueProductOutboxEvent('product.upserted', productId);
      void syncProductToMeilisearch(productId).catch(() => undefined);
      invalidatePublicCache([`/api/v1/products/${existing.slug}`]);

      const [hydrated] = await hydrateProductsByIds([productId], true);
      res.json({ product: hydrated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/admin/products/:id',
  requireAdmin,
  requireAdminRole(['owner', 'manager']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(products)
        .where(eq(products.id, req.params.id))
        .limit(1);
      if (!existing) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');

      await db
        .update(products)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(products.id, existing.id));

      await enqueueProductOutboxEvent('product.deleted', existing.id);
      void syncProductToMeilisearch(existing.id).catch(() => undefined);
      invalidatePublicCache([`/api/v1/products/${existing.slug}`]);

      res.json({ ok: true, archivedId: existing.id });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admin/variants/:id/stock',
  requireAdmin,
  validateBody(
    z.object({
      delta: z.number().int().refine((n) => n !== 0, 'Delta must be non-zero'),
      reason: z.enum(['manual_restock', 'pos_sale', 'damage_writeoff', 'order_return_restock']).default('manual_restock'),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const result = await db.transaction(async (tx) => {
        const [variant] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, req.params.id))
          .for('update');
        if (!variant) throw new HttpError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');

        const nextQty = variant.stockQty + req.body.delta;
        if (nextQty < 0) {
          throw new HttpError(409, 'NEGATIVE_STOCK', `Resulting stock (${nextQty}) cannot be negative.`);
        }

        await tx
          .update(productVariants)
          .set({ stockQty: nextQty, updatedAt: new Date() })
          .where(eq(productVariants.id, variant.id));

        await tx.insert(stockMovements).values({
          id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          productId: variant.productId,
          productTitle: variant.label,
          variantId: variant.id,
          variantSku: variant.sku,
          deltaQty: req.body.delta,
          balanceAfter: nextQty,
          reason: req.body.reason,
          actor: req.admin!.email,
        });

        return { variantId: variant.id, productId: variant.productId, stockQty: nextQty };
      });

      await enqueueProductOutboxEvent('stock.updated', result.productId);
      void syncProductToMeilisearch(result.productId).catch(() => undefined);
      invalidatePublicCache();

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Categories, Subcategories & Brands CRUD ----------

router.get('/admin/categories', requireAdmin, async (_req, res, next) => {
  try {
    const items = await listCategoriesWithSubcategories();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/categories',
  requireAdmin,
  validateBody(
    z.object({
      slug: z.string().trim().min(2).max(80),
      nameEn: z.string().trim().min(2).max(120),
      nameBn: z.string().trim().min(2).max(120),
      iconKey: z.string().default('bags'),
      sortOrder: z.number().int().default(0),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const id = `cat_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
      const [created] = await db
        .insert(categories)
        .values({
          id,
          slug: req.body.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          nameEn: req.body.nameEn,
          nameBn: req.body.nameBn,
          iconKey: req.body.iconKey,
          sortOrder: req.body.sortOrder,
        })
        .returning();
      invalidatePublicCache();
      res.status(201).json({ item: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admin/categories/:id',
  requireAdmin,
  validateBody(
    z.object({
      nameEn: z.string().trim().min(2).max(120).optional(),
      nameBn: z.string().trim().min(2).max(120).optional(),
      iconKey: z.string().optional(),
      sortOrder: z.number().int().optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [updated] = await db
        .update(categories)
        .set(req.body)
        .where(eq(categories.id, req.params.id))
        .returning();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Category not found.');
      invalidatePublicCache();
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/categories/:id', requireAdmin, async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(categories).where(eq(categories.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/subcategories',
  requireAdmin,
  validateBody(
    z.object({
      categoryId: z.string().min(1),
      slug: z.string().trim().min(2).max(80),
      nameEn: z.string().trim().min(2).max(120),
      nameBn: z.string().trim().min(2).max(120),
      imageUrl: z.string().min(1).refine((v) => v.startsWith('http://') || v.startsWith('https://') || v.startsWith('/'), 'Valid URL or path required').optional().nullable(),
      visualPreset: z.string().default('fashion'),
      sortOrder: z.number().int().default(0),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const id = `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
      const [created] = await db
        .insert(subcategories)
        .values({
          id,
          categoryId: req.body.categoryId,
          slug: req.body.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          nameEn: req.body.nameEn,
          nameBn: req.body.nameBn,
          imageUrl: req.body.imageUrl ?? null,
          visualPreset: req.body.visualPreset,
          sortOrder: req.body.sortOrder,
        })
        .returning();
      invalidatePublicCache();
      res.status(201).json({ item: created });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/subcategories/:id', requireAdmin, async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(subcategories).where(eq(subcategories.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/brands', requireAdmin, async (_req, res, next) => {
  try {
    const items = await listBrands();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/brands',
  requireAdmin,
  validateBody(
    z.object({
      slug: z.string().trim().min(2).max(80),
      name: z.string().trim().min(1).max(120),
      logoUrl: z.string().url().optional().nullable(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const id = `brd_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
      const [created] = await db
        .insert(brands)
        .values({
          id,
          slug: req.body.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          name: req.body.name,
          logoUrl: req.body.logoUrl ?? null,
        })
        .returning();
      invalidatePublicCache();
      res.status(201).json({ item: created });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/brands/:id', requireAdmin, async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(brands).where(eq(brands.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Hero Slides CRUD ----------

router.get('/admin/hero-slides', requireAdmin, async (_req, res, next) => {
  try {
    const items = await listHeroSlides(false);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

const heroSlideSchema = z.object({
  eyebrowEn: z.string().trim().max(120).default(''),
  eyebrowBn: z.string().trim().max(120).default(''),
  titleEn: z.string().trim().min(2).max(180),
  titleBn: z.string().trim().min(2).max(180),
  subtitleEn: z.string().trim().max(300).default(''),
  subtitleBn: z.string().trim().max(300).default(''),
  ctaLabelEn: z.string().trim().min(1).max(80).default('Shop Now'),
  ctaLabelBn: z.string().trim().min(1).max(80).default('এখনই কিনুন'),
  ctaPath: z.string().trim().min(1).max(180).default('/shop'),
  secondaryLabelEn: z.string().trim().max(80).default('Categories'),
  secondaryLabelBn: z.string().trim().max(80).default('ক্যাটাগরি'),
  secondaryPath: z.string().trim().max(180).default('/categories'),
  imageUrl: z.string().min(1).refine((v) => v.startsWith('http://') || v.startsWith('https://') || v.startsWith('/'), 'Valid URL or path required').optional().nullable(),
  bgTone: z.string().default('from-[#06718B] via-[#045C73] to-[#0B3C49]'),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});

router.post('/admin/hero-slides', requireAdmin, validateBody(heroSlideSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const id = `hero_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const [created] = await db
      .insert(heroSlides)
      .values({ id, ...req.body, imageUrl: req.body.imageUrl ?? null })
      .returning();
    invalidatePublicCache();
    res.status(201).json({ item: created });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/admin/hero-slides/:id',
  requireAdmin,
  validateBody(heroSlideSchema.partial()),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [updated] = await db
        .update(heroSlides)
        .set({ ...req.body, updatedAt: new Date() })
        .where(eq(heroSlides.id, req.params.id))
        .returning();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Hero slide not found.');
      invalidatePublicCache();
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/hero-slides/:id', requireAdmin, async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(heroSlides).where(eq(heroSlides.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Coupons CRUD ----------

router.get('/admin/coupons', requireAdmin, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.select().from(coupons).orderBy(asc(coupons.code));
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/coupons',
  requireAdmin,
  validateBody(
    z.object({
      code: z.string().trim().min(2).max(40),
      discountBdt: z.number().int().min(0),
      minSubtotalBdt: z.number().int().min(0).default(0),
      label: z.string().trim().min(1).max(180),
      active: z.boolean().default(true),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const code = req.body.code.toUpperCase();
      const [item] = await db
        .insert(coupons)
        .values({
          code,
          discountBdt: req.body.discountBdt,
          minSubtotalBdt: req.body.minSubtotalBdt,
          label: req.body.label,
          active: req.body.active,
        })
        .onConflictDoUpdate({
          target: coupons.code,
          set: {
            discountBdt: req.body.discountBdt,
            minSubtotalBdt: req.body.minSubtotalBdt,
            label: req.body.label,
            active: req.body.active,
          },
        })
        .returning();
      invalidatePublicCache();
      res.status(201).json({ item });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/coupons/:code', requireAdmin, async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(coupons).where(eq(coupons.code, req.params.code.toUpperCase()));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Store Settings ----------

function listAdminSecrets() {
  const env = getEnv();
  return [
    {
      group: 'Customer Auth',
      envKey: 'Google Sign-In (GIS)',
      configured: Boolean(env.GOOGLE_CLIENT_ID),
      purpose: 'Google Identity Services one-tap & button sign-in',
    },
    ...getSecretStatusChecklist(),
  ];
}

router.get('/admin/settings', requireAdmin, async (_req, res, next) => {
  try {
    const settings = await getStoreSettings();
    const secrets = listAdminSecrets();
    res.json({ success: true, settings, secrets, data: { settings, secrets } });
  } catch (err) {
    next(err);
  }
});

const handleSaveSettings: RequestHandler = async (req, res, next) => {
  try {
    const settings = await saveStoreSettings(req.body);
    const secrets = listAdminSecrets();
    invalidatePublicCache();
    res.json({ success: true, settings, secrets, data: { settings, secrets } });
  } catch (err) {
    next(err);
  }
};

router.patch('/admin/settings', requireAdmin, handleSaveSettings);
router.put('/admin/settings', requireAdmin, handleSaveSettings);

// ---------- Orders Fulfillment, Call Logs, Live Courier Dispatch & Multi-Item POS ----------

router.patch(
  '/admin/orders/:id/status',
  requireAdmin,
  validateBody(
    z.object({
      status: z.enum([
        'pending',
        'call_confirmed',
        'no_answer',
        'hold',
        'processing',
        'packed',
        'handed_to_courier',
        'in_transit',
        'delivered',
        'partial_delivered',
        'cancelled',
        'returned',
      ]),
      note: z.string().max(400).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const updated = await updateOrderStatus({
        orderId: req.params.id,
        status: req.body.status,
        note: req.body.note,
        actor: req.admin!.email,
      });
      res.json({ order: updated.order, restocked: updated.restocked });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/orders/:id/call-log',
  requireAdmin,
  validateBody(
    z.object({
      outcome: z.enum(['confirmed', 'no_answer', 'busy', 'cancelled', 'address_updated']),
      note: z.string().max(400).default(''),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [order] = await db.select().from(orders).where(eq(orders.id, req.params.id)).limit(1);
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');

      const [log] = await db
        .insert(orderCallLogs)
        .values({
          id: `call_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          orderId: order.id,
          actor: req.admin!.name,
          outcome: req.body.outcome,
          note: req.body.note,
        })
        .returning();

      if (req.body.outcome === 'confirmed' && order.status === 'pending') {
        await updateOrderStatus({
          orderId: order.id,
          status: 'call_confirmed',
          actor: req.admin!.email,
        });
      }

      res.status(201).json({ callLog: log });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/orders/dispatch',
  requireAdmin,
  validateBody(
    z.object({
      orderId: z.string().min(1),
      courier: z.enum(['steadfast', 'pathao', 'redx', 'own_rider']),
      itemWeightKg: z.number().min(0.1).max(30).optional(),
      note: z.string().max(250).optional(),
      manualTrackingCode: z.string().max(80).optional(),
      pathaoCityId: z.number().int().positive().optional(),
      pathaoZoneId: z.number().int().positive().optional(),
      pathaoAreaId: z.number().int().positive().optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [order] = await db
        .select()
        .from(orders)
        .where(or(eq(orders.id, req.body.orderId), eq(orders.orderNo, req.body.orderId)))
        .limit(1);
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');

      const items = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      const totalQty = items.reduce((s, it) => s + it.qty, 0) || 1;
      const itemDesc = items.map((it) => `${it.titleEn} (${it.variantLabel}) x${it.qty}`).join(', ');

      const codAmount = Math.max(0, order.totalBdt - order.advanceRequiredBdt);
      const result = await dispatchOrderToCourier({
        orderId: order.id,
        orderNo: order.orderNo,
        courier: req.body.courier,
        customerName: order.customerName,
        phone: order.phone,
        address: order.address,
        district: order.district,
        codAmountBdt: codAmount,
        itemDescription: itemDesc || order.orderNo,
        itemQuantity: totalQty,
        itemWeightKg: req.body.itemWeightKg,
        note: req.body.note,
        manualTrackingCode: req.body.manualTrackingCode,
        pathaoCityId: req.body.pathaoCityId,
        pathaoZoneId: req.body.pathaoZoneId,
        pathaoAreaId: req.body.pathaoAreaId,
      });

      res.json({ shipment: result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/couriers/pathao/price-plan',
  requireAdmin,
  validateBody(
    z.object({
      recipientCityId: z.number().int().positive(),
      recipientZoneId: z.number().int().positive(),
      itemWeightKg: z.number().min(0.1).max(30).default(0.5),
      deliveryType: z.union([z.literal(48), z.literal(12)]).optional(),
      itemType: z.union([z.literal(1), z.literal(2)]).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const quote = await calculatePathaoPricePlan(req.body);
      res.json({ quote });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/pos/orders',
  requireAdmin,
  validateBody(
    z.object({
      customerName: z.string().trim().min(2).max(120).default('Walk-in Customer'),
      phone: z.string().trim().min(10).max(20),
      district: z.string().trim().min(2).max(60).default('Dhaka'),
      upazila: z.string().trim().max(80).default('Showroom Counter'),
      address: z.string().trim().max(240).default('Showroom Counter Sale'),
      paymentMethod: z.enum(['cod', 'bkash', 'nagad', 'card', 'pos_cash']).default('pos_cash'),
      couponCode: z.string().trim().max(40).optional(),
      note: z.string().trim().max(300).optional(),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            variantId: z.string().min(1),
            qty: z.number().int().min(1).max(50),
          })
        )
        .min(1),
    })
  ),
  async (req, res, next) => {
    try {
      const result = await createOrderAtomic({
        customerName: req.body.customerName,
        phone: req.body.phone,
        district: req.body.district,
        upazila: req.body.upazila,
        address: req.body.address,
        paymentMethod: req.body.paymentMethod,
        couponCode: req.body.couponCode,
        paymentGatewayNote: req.body.note,
        items: req.body.items,
        channel: 'pos_phone',
        actor: req.admin!.email,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/admin/cod-settlements', requireAdmin, async (_req, res, next) => {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(codSettlementBatches)
      .orderBy(desc(codSettlementBatches.settledAt));
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/admin/cod-settlements',
  requireAdmin,
  validateBody(
    z.object({
      courier: z.enum(['steadfast', 'pathao', 'redx', 'own_rider']),
      referenceNo: z.string().trim().min(2).max(100),
      totalCollectedBdt: z.number().int().min(0),
      courierFeeBdt: z.number().int().min(0).default(0),
      codChargeBdt: z.number().int().min(0).default(0),
      orderCount: z.number().int().min(1),
      status: z.enum(['settled', 'pending']).default('settled'),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const net = Math.max(
        0,
        req.body.totalCollectedBdt - req.body.courierFeeBdt - req.body.codChargeBdt
      );
      const [created] = await db
        .insert(codSettlementBatches)
        .values({
          id: `cod_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
          batchCode: req.body.referenceNo,
          courierProvider: req.body.courier,
          orderCount: req.body.orderCount,
          grossCodBdt: req.body.totalCollectedBdt,
          courierFeeBdt: req.body.courierFeeBdt,
          codChargeBdt: req.body.codChargeBdt,
          netPayoutBdt: net,
          status: req.body.status,
        })
        .returning();
      res.status(201).json({ item: created });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/admin/search/reindex', requireAdmin, async (_req, res, next) => {
  try {
    const result = await reindexAllProductsToMeilisearch();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
