import { Router, type RequestHandler } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { getEnv } from '../config/env';
import { getDb, getPool } from '../db/client';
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
  sessions,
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
  requireAdminPermission,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from '../middleware/auth';
import {
  ADMIN_ROLES,
  ALL_ADMIN_PERMISSIONS,
  hasPermission,
  isValidAdminPermission,
  resolveEffectivePermissions,
  type AdminPermission,
  type AdminRole,
} from '../../src/shared/permissions';
import { HttpError } from '../middleware/errorHandler';
import { rateLimit } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { purgeCloudflareCache } from '../middleware/cache';
import { validateAndNormalizeBdPhone } from '../../src/shared/bd';
import {
  generateCompactBarcodeCandidate,
  normalizeAvailability,
} from '../../src/shared/productLabel';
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
      isActive: true,
      useCustomPermissions: false,
      permissions: [],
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
      admin: {
        id,
        email,
        name: req.body.name.trim(),
        phone: null,
        role: 'owner',
        isActive: true,
        useCustomPermissions: false,
        permissions: resolveEffectivePermissions('owner', false, []),
      },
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

    if (!admin.isActive) {
      throw new HttpError(
        403,
        'ACCOUNT_DISABLED',
        'Your staff account has been suspended. Please contact the store owner.'
      );
    }

    await db
      .update(adminUsers)
      .set({ lastLoginAt: new Date() })
      .where(eq(adminUsers.id, admin.id));

    const effectivePermissions = resolveEffectivePermissions(
      admin.role,
      admin.useCustomPermissions,
      admin.permissions
    );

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
      admin: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        phone: admin.phone ?? null,
        role: admin.role,
        isActive: admin.isActive,
        useCustomPermissions: admin.useCustomPermissions,
        permissions: effectivePermissions,
      },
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
      phone: req.admin!.phone,
      role: req.admin!.role,
      isActive: req.admin!.isActive,
      useCustomPermissions: req.admin!.useCustomPermissions,
      permissions: req.admin!.permissions,
    },
  });
});

router.post(
  '/admin/auth/change-password',
  requireAdmin,
  validateBody(
    z.object({
      currentPassword: z.string().min(6).max(128),
      newPassword: z.string().min(10).max(128),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [admin] = await db
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.id, req.admin!.id))
        .limit(1);
      if (!admin || !verifyPassword(req.body.currentPassword, admin.passwordHash)) {
        throw new HttpError(401, 'INVALID_PASSWORD', 'Current password is incorrect.');
      }
      const nextHash = hashPassword(req.body.newPassword);
      await db
        .update(adminUsers)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(adminUsers.id, admin.id));

      // Revoke all OTHER active sessions for this admin so compromised devices are logged out
      await db
        .delete(sessions)
        .where(
          and(
            eq(sessions.kind, 'admin'),
            eq(sessions.subjectId, admin.id),
            ne(sessions.tokenHash, req.admin!.sessionHash)
          )
        );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Protected Internal Docs (Never expose infra/) ----------

const DOCS_DIR = path.resolve(process.cwd(), 'docs');

router.get('/docs', requireAdmin, requireAdminPermission('settings.view'), async (_req, res, next) => {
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

router.get('/docs/:slug', requireAdmin, requireAdminPermission('settings.view'), async (req, res, next) => {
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

router.get('/admin/overview', requireAdmin, requireAdminPermission('dashboard.view'), async (req, res, next) => {
  try {
    const overview = await getAdminOverview();
    if (!hasPermission(req.admin, 'analytics.financial')) {
      res.json({
        ...overview,
        grossRevenueBdt: 0,
        cogsBdt: 0,
        courierFeeBdt: 0,
        rtoLossBdt: 0,
        netProfitBdt: 0,
        hasDeliveredCogs: false,
        financialRestricted: true,
        rtoByReason: overview.rtoByReason.map((r) => ({ ...r, lossBdt: 0 })),
        channelBreakdown: overview.channelBreakdown.map((c) => ({ ...c, revenueBdt: 0 })),
      });
      return;
    }
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

router.get('/admin/orders', requireAdmin, requireAdminPermission('orders.view'), async (req, res, next) => {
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

router.get(
  '/admin/products',
  requireAdmin,
  requireAdminPermission(['products.view', 'orders.create_manual', 'inventory.view', 'inventory.stock_in']),
  async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 24)));
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const rawStatus = typeof req.query.status === 'string' ? req.query.status : 'all';
      const status =
        rawStatus === 'active' || rawStatus === 'draft' || rawStatus === 'archived' || rawStatus === 'all'
          ? rawStatus
          : 'all';
      const data = await queryCatalogProducts({
        q,
        category,
        status,
        page,
        limit,
        includeDrafts: true,
      });
      if (!hasPermission(req.admin, 'products.view_cost')) {
        res.json({
          ...data,
          items: data.items.map((p) => ({
            ...p,
            variants: p.variants.map((v) => ({ ...v, costPriceBdt: 0 })),
          })),
        });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/admin/incomplete', requireAdmin, requireAdminPermission(['orders.view', 'orders.call_log']), async (req, res, next) => {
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
  requireAdminPermission(['orders.update_status', 'orders.call_log']),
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

router.get('/admin/movements', requireAdmin, requireAdminPermission('inventory.view'), async (req, res, next) => {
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

router.get('/admin/tickets', requireAdmin, requireAdminPermission('support.manage'), async (req, res, next) => {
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
  requireAdminPermission('support.manage'),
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
          ...(req.body.adminReply !== undefined ? { adminReply: req.body.adminReply } : {}),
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

router.get('/admin/inquiries', requireAdmin, requireAdminPermission('support.manage'), async (req, res, next) => {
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

router.patch(
  '/admin/inquiries/:id',
  requireAdmin,
  requireAdminPermission('support.manage'),
  validateBody(
    z.object({
      status: z.enum(['open', 'resolved']),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [updated] = await db
        .update(contactInquiries)
        .set({ status: req.body.status })
        .where(eq(contactInquiries.id, req.params.id))
        .returning();
      if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Inquiry not found.');
      res.json({ item: updated });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- Fraud Blocklist ----------

router.get('/admin/blocklist', requireAdmin, requireAdminPermission(['orders.block_phone', 'settings.view']), async (_req, res, next) => {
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
  requireAdminPermission('orders.block_phone'),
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

router.delete('/admin/blocklist/:phone', requireAdmin, requireAdminPermission('orders.block_phone'), async (req, res, next) => {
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
  requireAdminPermission(['products.create', 'products.edit', 'taxonomy.manage']),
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

const availabilitySchema = z
  .enum(['ready_stock', 'pre_order', 'in_stock', 'out_of_stock'])
  .default('ready_stock')
  .transform((v) => normalizeAvailability(v));

const PRINTABLE_ASCII_BARCODE_RE = /^[\x20-\x7e]+$/;

const optionalBarcodeSchema = z
  .string()
  .trim()
  .max(48)
  .refine(
    (v) => v === '' || PRINTABLE_ASCII_BARCODE_RE.test(v),
    'Barcode must contain printable ASCII characters only (Code 128 compatible).'
  )
  .nullable()
  .optional();

const variantInputSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().min(2).max(80),
  barcode: optionalBarcodeSchema,
  label: z.string().trim().min(1).max(120),
  size: z.string().trim().max(40).optional(),
  color: z.string().trim().max(40).optional(),
  priceBdt: z.number().int().min(1),
  compareAtPriceBdt: z.number().int().min(1),
  costPriceBdt: z.number().int().min(0).optional(),
  weightGrams: z.number().int().min(0).max(50000).optional(),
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
  availability: availabilitySchema,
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
  requireAdminPermission('products.create'),
  validateBody(productUpsertSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const body = req.body;
      const canViewCost = hasPermission(req.admin, 'products.view_cost');
      const productId = `prod_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const primaryImage =
        body.media?.find((m: { isPrimary?: boolean; url: string }) => m.isPrimary)?.url ??
        body.media?.[0]?.url ??
        null;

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
          imageUrl: primaryImage,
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
            barcode: v.barcode?.trim() ? v.barcode.trim() : null,
            label: v.label,
            size: v.size ?? null,
            color: v.color ?? null,
            priceBdt: v.priceBdt,
            compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
            costPriceBdt: canViewCost ? (v.costPriceBdt ?? body.costPriceBdt ?? 0) : 0,
            weightGrams: v.weightGrams ?? 500,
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

        const hasExplicitPrimary = body.media.some((m: { isPrimary?: boolean }) => m.isPrimary);
        for (let i = 0; i < body.media.length; i++) {
          const m = body.media[i];
          await tx.insert(productMedia).values({
            id: `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            productId,
            url: m.url,
            altText: m.altText ?? body.titleEn,
            sortOrder: m.sortOrder ?? i,
            isPrimary: hasExplicitPrimary ? Boolean(m.isPrimary) : i === 0,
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
  requireAdminPermission(['products.edit', 'products.archive']),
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
      const canEdit = hasPermission(req.admin, 'products.edit');
      const canArchive = hasPermission(req.admin, 'products.archive');
      const canViewCost = hasPermission(req.admin, 'products.view_cost');

      const changingArchiveState =
        b.status !== undefined &&
        b.status !== existing.status &&
        (b.status === 'archived' || existing.status === 'archived');
      if (changingArchiveState && !canArchive) {
        throw new HttpError(
          403,
          'ADMIN_FORBIDDEN',
          'Missing required permission: products.archive.'
        );
      }

      const nonStatusKeys = Object.keys(b).filter((k) => k !== 'status');
      if (nonStatusKeys.length > 0 && !canEdit) {
        throw new HttpError(
          403,
          'ADMIN_FORBIDDEN',
          'Missing required permission: products.edit.'
        );
      }

      const nextPrimaryImage = Array.isArray(b.media)
        ? b.media.find((m: { isPrimary?: boolean; url: string }) => m.isPrimary)?.url ??
          b.media[0]?.url ??
          null
        : undefined;
      const productTitleForLog = b.titleEn ?? existing.titleEn;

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
            ...(nextPrimaryImage !== undefined ? { imageUrl: nextPrimaryImage } : {}),
            updatedAt: new Date(),
          })
          .where(eq(products.id, productId));

        if (Array.isArray(b.variants) && b.variants.length > 0) {
          const keepIds: string[] = [];
          for (const v of b.variants) {
            if (v.id) {
              keepIds.push(v.id);
              const [prevVar] = await tx
                .select()
                .from(productVariants)
                .where(and(eq(productVariants.id, v.id), eq(productVariants.productId, productId)))
                .for('update');

              if (!prevVar) continue;

              const prevQty = prevVar.stockQty;
              const nextQty = v.stockQty;

              await tx
                .update(productVariants)
                .set({
                  sku: v.sku,
                  ...(v.barcode !== undefined
                    ? { barcode: v.barcode?.trim() ? v.barcode.trim() : null }
                    : {}),
                  label: v.label,
                  size: v.size ?? null,
                  color: v.color ?? null,
                  priceBdt: v.priceBdt,
                  compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
                  ...(canViewCost && v.costPriceBdt !== undefined
                    ? { costPriceBdt: v.costPriceBdt }
                    : {}),
                  ...(v.weightGrams !== undefined ? { weightGrams: v.weightGrams } : {}),
                  stockQty: nextQty,
                  updatedAt: new Date(),
                })
                .where(and(eq(productVariants.id, v.id), eq(productVariants.productId, productId)));

              const delta = nextQty - prevQty;
              if (delta !== 0) {
                await tx.insert(stockMovements).values({
                  id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
                  productId,
                  productTitle: productTitleForLog,
                  variantId: v.id,
                  variantSku: v.sku,
                  deltaQty: delta,
                  balanceAfter: nextQty,
                  reason: 'manual_restock',
                  note: 'Adjusted via product edit',
                  actor: req.admin!.email,
                });
              }
            } else {
              const varId = `var_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
              keepIds.push(varId);
              await tx.insert(productVariants).values({
                id: varId,
                productId,
                sku: v.sku,
                barcode: v.barcode?.trim() ? v.barcode.trim() : null,
                label: v.label,
                size: v.size ?? null,
                color: v.color ?? null,
                priceBdt: v.priceBdt,
                compareAtBdt: Math.max(v.priceBdt, v.compareAtPriceBdt),
                costPriceBdt: canViewCost ? (v.costPriceBdt ?? b.costPriceBdt ?? 0) : 0,
                weightGrams: v.weightGrams ?? 500,
                stockQty: v.stockQty,
              });
              if (v.stockQty > 0) {
                await tx.insert(stockMovements).values({
                  id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
                  productId,
                  productTitle: productTitleForLog,
                  variantId: varId,
                  variantSku: v.sku,
                  deltaQty: v.stockQty,
                  balanceAfter: v.stockQty,
                  reason: 'manual_restock',
                  note: 'Initial stock on variant creation',
                  actor: req.admin!.email,
                });
              }
            }
          }
          // Remove deleted variants that are not referenced by historical order items
          if (keepIds.length > 0) {
            const removed = await tx
              .select({ id: productVariants.id })
              .from(productVariants)
              .where(and(eq(productVariants.productId, productId), notInArray(productVariants.id, keepIds)));
            if (removed.length > 0) {
              const removedIds = removed.map((r) => r.id);
              const usedInOrders = await tx
                .select({ variantId: orderItems.variantId })
                .from(orderItems)
                .where(inArray(orderItems.variantId, removedIds));
              const usedSet = new Set(usedInOrders.map((u) => u.variantId));
              const deletable = removedIds.filter((id) => !usedSet.has(id));
              if (deletable.length > 0) {
                await tx
                  .delete(productVariants)
                  .where(and(eq(productVariants.productId, productId), inArray(productVariants.id, deletable)));
              }
            }
          }
        } else if (b.priceBdt !== undefined || b.compareAtPriceBdt !== undefined) {
          // Single-variant price sync when quick-editing product price without passing variants
          const existingVariants = await tx
            .select()
            .from(productVariants)
            .where(eq(productVariants.productId, productId));
          if (existingVariants.length === 1) {
            const onlyVariant = existingVariants[0]!;
            const nextPrice = b.priceBdt ?? onlyVariant.priceBdt;
            const nextCompare = Math.max(
              nextPrice,
              b.compareAtPriceBdt ?? onlyVariant.compareAtBdt
            );
            await tx
              .update(productVariants)
              .set({
                priceBdt: nextPrice,
                compareAtBdt: nextCompare,
                updatedAt: new Date(),
              })
              .where(eq(productVariants.id, onlyVariant.id));
          }
        }

        if (Array.isArray(b.media)) {
          await tx.delete(productMedia).where(eq(productMedia.productId, productId));
          const hasExplicitPrimary = b.media.some((m: { isPrimary?: boolean }) => m.isPrimary);
          for (let i = 0; i < b.media.length; i++) {
            const m = b.media[i];
            await tx.insert(productMedia).values({
              id: `med_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
              productId,
              url: m.url,
              altText: m.altText ?? existing.titleEn,
              sortOrder: m.sortOrder ?? i,
              isPrimary: hasExplicitPrimary ? Boolean(m.isPrimary) : i === 0,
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
  requireAdminPermission('products.archive'),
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
  requireAdminPermission(['inventory.stock_in', 'inventory.stock_out']),
  validateBody(
    z.object({
      delta: z.number().int().refine((n) => n !== 0, 'Delta must be non-zero'),
      reason: z.enum(['manual_restock', 'pos_sale', 'damage_writeoff', 'order_return_restock']).default('manual_restock'),
    })
  ),
  async (req, res, next) => {
    try {
      if (req.body.delta > 0 && !hasPermission(req.admin, 'inventory.stock_in')) {
        throw new HttpError(403, 'ADMIN_FORBIDDEN', 'Missing required permission: inventory.stock_in.');
      }
      if (req.body.delta < 0 && !hasPermission(req.admin, 'inventory.stock_out')) {
        throw new HttpError(403, 'ADMIN_FORBIDDEN', 'Missing required permission: inventory.stock_out.');
      }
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

// ---------- Stock Tracking & Thermal Barcodes (v1) ----------

async function allocateUniqueBarcode(
  db: ReturnType<typeof getDb>,
  explicitBarcode?: string | null
): Promise<string> {
  const cleaned = explicitBarcode?.trim();
  if (cleaned) {
    const [conflict] = await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.barcode, cleaned))
      .limit(1);
    if (conflict) {
      throw new HttpError(409, 'BARCODE_ALREADY_EXISTS', 'This barcode is already assigned to another variant.');
    }
    return cleaned;
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = generateCompactBarcodeCandidate();
    const [conflict] = await db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.barcode, candidate))
      .limit(1);
    if (!conflict) return candidate;
  }
  throw new HttpError(500, 'BARCODE_GENERATION_FAILED', 'Could not generate a unique barcode.');
}

router.get('/admin/inventory/summary', requireAdmin, requireAdminPermission('inventory.view'), async (req, res, next) => {
  try {
    const canViewCost = hasPermission(req.admin, 'products.view_cost');
    const page = Math.max(1, Number(req.query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const pgParam = (n: number) => String.fromCharCode(36) + String(n);

    const pool = getPool();
    const conditions: string[] = ["p.status <> 'archived'"];
    const params: unknown[] = [];

    if (q) {
      params.push('%' + q + '%');
      const idx = pgParam(params.length);
      conditions.push(
        '(p.title_en ILIKE ' +
          idx +
          ' OR p.title_bn ILIKE ' +
          idx +
          ' OR pv.sku ILIKE ' +
          idx +
          ' OR pv.label ILIKE ' +
          idx +
          ' OR COALESCE(pv.barcode, \'\') ILIKE ' +
          idx +
          ')'
      );
    }

    if (filter === 'low_stock') {
      conditions.push('pv.stock_qty > 0 AND pv.stock_qty <= 5');
    } else if (filter === 'out_of_stock') {
      conditions.push('pv.stock_qty <= 0');
    } else if (filter === 'no_barcode') {
      conditions.push("(pv.barcode IS NULL OR TRIM(pv.barcode) = '')");
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    const countSql =
      'SELECT COUNT(*)::int AS total ' +
      'FROM product_variants pv ' +
      'JOIN products p ON p.id = pv.product_id ' +
      whereClause;

    const countRes = await pool.query<{ total: number }>(countSql, params);
    const total = countRes.rows[0]?.total ?? 0;

    const limitPlaceholder = pgParam(params.length + 1);
    const offsetPlaceholder = pgParam(params.length + 2);

    const rowsSql =
      'SELECT ' +
      '  pv.id AS variant_id, ' +
      '  pv.product_id, ' +
      '  p.title_en AS product_title_en, ' +
      '  p.title_bn AS product_title_bn, ' +
      '  p.slug AS product_slug, ' +
      '  p.image_url, ' +
      '  p.status AS product_status, ' +
      '  pv.label AS variant_label, ' +
      '  pv.sku, ' +
      '  pv.barcode, ' +
      '  pv.size, ' +
      '  pv.color, ' +
      '  pv.price_bdt, ' +
      '  pv.compare_at_bdt, ' +
      '  pv.cost_price_bdt, ' +
      '  pv.weight_grams, ' +
      '  pv.stock_qty AS available_qty, ' +
      '  COALESCE(ord.reserved_qty, 0)::int AS reserved_qty, ' +
      '  COALESCE(ord.delivered_qty, 0)::int AS delivered_qty ' +
      'FROM product_variants pv ' +
      'JOIN products p ON p.id = pv.product_id ' +
      'LEFT JOIN (' +
      '  SELECT ' +
      '    oi.variant_id, ' +
      "    SUM(CASE WHEN o.status IN ('pending','call_confirmed','no_answer','hold','processing','packed','handed_to_courier','in_transit') THEN oi.qty ELSE 0 END) AS reserved_qty, " +
      "    SUM(CASE WHEN o.status IN ('delivered','partial_delivered') THEN oi.qty ELSE 0 END) AS delivered_qty " +
      '  FROM order_items oi ' +
      '  JOIN orders o ON o.id = oi.order_id ' +
      '  GROUP BY oi.variant_id' +
      ') ord ON ord.variant_id = pv.id ' +
      whereClause +
      ' ORDER BY pv.stock_qty ASC, p.title_en ASC, pv.label ASC, pv.id ASC ' +
      'LIMIT ' +
      limitPlaceholder +
      ' OFFSET ' +
      offsetPlaceholder;

    const rowsRes = await pool.query<{
      variant_id: string;
      product_id: string;
      product_title_en: string;
      product_title_bn: string;
      product_slug: string;
      image_url: string | null;
      product_status: string;
      variant_label: string;
      sku: string;
      barcode: string | null;
      size: string | null;
      color: string | null;
      price_bdt: number;
      compare_at_bdt: number;
      cost_price_bdt: number;
      weight_grams: number;
      available_qty: number;
      reserved_qty: number;
      delivered_qty: number;
    }>(rowsSql, [...params, limit, (page - 1) * limit]);

    const summaryRes = await pool.query<{
      total_variants: number;
      total_units: number;
      low_stock_count: number;
      out_of_stock_count: number;
      missing_barcode_count: number;
    }>(
      'SELECT ' +
        'COUNT(*)::int AS total_variants, ' +
        'COALESCE(SUM(pv.stock_qty), 0)::int AS total_units, ' +
        'COUNT(*) FILTER (WHERE pv.stock_qty > 0 AND pv.stock_qty <= 5)::int AS low_stock_count, ' +
        'COUNT(*) FILTER (WHERE pv.stock_qty <= 0)::int AS out_of_stock_count, ' +
        "COUNT(*) FILTER (WHERE pv.barcode IS NULL OR TRIM(pv.barcode) = '')::int AS missing_barcode_count " +
        'FROM product_variants pv ' +
        'JOIN products p ON p.id = pv.product_id ' +
        "WHERE p.status <> 'archived'"
    );

    const summary = summaryRes.rows[0] ?? {
      total_variants: 0,
      total_units: 0,
      low_stock_count: 0,
      out_of_stock_count: 0,
      missing_barcode_count: 0,
    };

    res.json({
      items: rowsRes.rows.map((r) => ({
        variantId: r.variant_id,
        productId: r.product_id,
        productTitleEn: r.product_title_en,
        productTitleBn: r.product_title_bn,
        productSlug: r.product_slug,
        imageUrl: r.image_url ?? undefined,
        productStatus: r.product_status,
        label: r.variant_label,
        sku: r.sku,
        barcode: r.barcode ?? null,
        size: r.size ?? undefined,
        color: r.color ?? undefined,
        priceBdt: r.price_bdt,
        compareAtBdt: r.compare_at_bdt,
        costPriceBdt: canViewCost ? r.cost_price_bdt : 0,
        weightGrams: r.weight_grams,
        stockQty: r.available_qty,
        reservedQty: r.reserved_qty,
        deliveredQty: r.delivered_qty,
      })),
      summary: {
        totalVariants: summary.total_variants,
        totalUnits: summary.total_units,
        lowStockCount: summary.low_stock_count,
        outOfStockCount: summary.out_of_stock_count,
        missingBarcodeCount: summary.missing_barcode_count,
      },
      total,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/admin/variants/by-barcode/:code',
  requireAdmin,
  requireAdminPermission([
    'inventory.view',
    'orders.create_manual',
    'inventory.stock_in',
    'inventory.stock_out',
    'inventory.barcodes',
  ]),
  async (req, res, next) => {
    try {
      const canViewCost = hasPermission(req.admin, 'products.view_cost');
      const code = decodeURIComponent(String(req.params.code ?? '')).trim();
      if (!code) {
        throw new HttpError(400, 'BARCODE_REQUIRED', 'Barcode or SKU is required.');
      }
      const db = getDb();
      const [row] = await db
        .select({
          variant: productVariants,
          product: products,
        })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .where(or(eq(productVariants.barcode, code), ilike(productVariants.sku, code)))
        .limit(1);

      if (!row) {
        throw new HttpError(404, 'VARIANT_NOT_FOUND', 'No product variant matches this barcode or SKU.');
      }

      res.json({
        item: {
          variantId: row.variant.id,
          productId: row.product.id,
          productTitleEn: row.product.titleEn,
          productTitleBn: row.product.titleBn,
          productSlug: row.product.slug,
          productStatus: row.product.status,
          imageUrl: row.product.imageUrl ?? undefined,
          label: row.variant.label,
          sku: row.variant.sku,
          barcode: row.variant.barcode ?? null,
          size: row.variant.size ?? undefined,
          color: row.variant.color ?? undefined,
          priceBdt: row.variant.priceBdt,
          compareAtBdt: row.variant.compareAtBdt,
          costPriceBdt: canViewCost ? row.variant.costPriceBdt : 0,
          weightGrams: row.variant.weightGrams,
          stockQty: row.variant.stockQty,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/variants/:id/barcode',
  requireAdmin,
  requireAdminPermission('inventory.barcodes'),
  validateBody(
    z.object({
      barcode: optionalBarcodeSchema,
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [variant] = await db
        .select()
        .from(productVariants)
        .where(eq(productVariants.id, req.params.id))
        .limit(1);
      if (!variant) throw new HttpError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');

      const assigned =
        req.body.barcode?.trim()
          ? await allocateUniqueBarcode(db, req.body.barcode.trim())
          : variant.barcode?.trim()
            ? variant.barcode.trim()
            : await allocateUniqueBarcode(db, null);

      const [updated] = await db
        .update(productVariants)
        .set({ barcode: assigned, updatedAt: new Date() })
        .where(eq(productVariants.id, variant.id))
        .returning();

      invalidatePublicCache();

      res.json({
        variantId: updated!.id,
        sku: updated!.sku,
        barcode: updated!.barcode,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/variants/barcodes/generate-missing',
  requireAdmin,
  requireAdminPermission('inventory.barcodes'),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const missingRows = await db
        .select({
          id: productVariants.id,
          sku: productVariants.sku,
          barcode: productVariants.barcode,
        })
        .from(productVariants)
        .innerJoin(products, eq(products.id, productVariants.productId))
        .where(
          and(
            ne(products.status, 'archived'),
            or(isNull(productVariants.barcode), sql`TRIM(${productVariants.barcode}) = ''`)
          )
        );

      const updatedItems: Array<{ variantId: string; sku: string; barcode: string }> = [];
      for (const row of missingRows) {
        const assigned = await allocateUniqueBarcode(db, null);
        await db
          .update(productVariants)
          .set({ barcode: assigned, updatedAt: new Date() })
          .where(eq(productVariants.id, row.id));
        updatedItems.push({ variantId: row.id, sku: row.sku, barcode: assigned });
      }

      if (updatedItems.length > 0) {
        invalidatePublicCache();
      }

      res.json({
        updatedCount: updatedItems.length,
        items: updatedItems,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/inventory/stock-in',
  requireAdmin,
  requireAdminPermission('inventory.stock_in'),
  validateBody(
    z.object({
      variantId: z.string().min(1),
      qty: z.number().int().min(1).max(100000),
      costPriceBdt: z.number().int().min(0).optional(),
      note: z.string().trim().max(300).optional(),
      autoGenerateBarcode: z.boolean().default(true),
    })
  ),
  async (req, res, next) => {
    try {
      const canViewCost = hasPermission(req.admin, 'products.view_cost');
      const db = getDb();
      const result = await db.transaction(async (tx) => {
        const [variant] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, req.body.variantId))
          .for('update');
        if (!variant) throw new HttpError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');

        const [product] = await tx
          .select({ titleEn: products.titleEn })
          .from(products)
          .where(eq(products.id, variant.productId))
          .limit(1);

        const nextQty = variant.stockQty + req.body.qty;
        let nextBarcode = variant.barcode?.trim() || null;
        if (!nextBarcode && req.body.autoGenerateBarcode) {
          for (let attempt = 0; attempt < 12; attempt++) {
            const candidate = generateCompactBarcodeCandidate();
            const [conflict] = await tx
              .select({ id: productVariants.id })
              .from(productVariants)
              .where(eq(productVariants.barcode, candidate))
              .limit(1);
            if (!conflict) {
              nextBarcode = candidate;
              break;
            }
          }
        }

        await tx
          .update(productVariants)
          .set({
            stockQty: nextQty,
            ...(canViewCost && req.body.costPriceBdt !== undefined
              ? { costPriceBdt: req.body.costPriceBdt }
              : {}),
            ...(nextBarcode ? { barcode: nextBarcode } : {}),
            updatedAt: new Date(),
          })
          .where(eq(productVariants.id, variant.id));

        await tx.insert(stockMovements).values({
          id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          productId: variant.productId,
          productTitle: product?.titleEn ?? variant.label,
          variantId: variant.id,
          variantSku: variant.sku,
          deltaQty: req.body.qty,
          balanceAfter: nextQty,
          reason: 'manual_restock',
          note: req.body.note ?? '',
          actor: req.admin!.email,
        });

        return {
          variantId: variant.id,
          productId: variant.productId,
          sku: variant.sku,
          barcode: nextBarcode ?? undefined,
          stockQty: nextQty,
        };
      });

      await enqueueProductOutboxEvent('stock.updated', result.productId);
      void syncProductToMeilisearch(result.productId).catch(() => undefined);
      invalidatePublicCache();

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/inventory/bulk-stock-in',
  requireAdmin,
  requireAdminPermission('inventory.stock_in'),
  validateBody(
    z.object({
      items: z
        .array(
          z.object({
            variantId: z.string().min(1),
            qty: z.number().int().min(1).max(100000),
            costPriceBdt: z.number().int().min(0).optional(),
          })
        )
        .min(1)
        .max(50),
      note: z.string().trim().max(300).optional(),
      autoGenerateBarcode: z.boolean().default(true),
    })
  ),
  async (req, res, next) => {
    try {
      const canViewCost = hasPermission(req.admin, 'products.view_cost');
      // Deduplicate & merge repeated variantId entries in deterministic order to avoid lock contention
      const mergedMap = new Map<string, { variantId: string; qty: number; costPriceBdt?: number }>();
      for (const raw of req.body.items as Array<{
        variantId: string;
        qty: number;
        costPriceBdt?: number;
      }>) {
        const existing = mergedMap.get(raw.variantId);
        if (existing) {
          existing.qty += raw.qty;
          if (raw.costPriceBdt !== undefined) existing.costPriceBdt = raw.costPriceBdt;
        } else {
          mergedMap.set(raw.variantId, {
            variantId: raw.variantId,
            qty: raw.qty,
            ...(raw.costPriceBdt !== undefined ? { costPriceBdt: raw.costPriceBdt } : {}),
          });
        }
      }
      const mergedItems = Array.from(mergedMap.values()).sort((a, b) =>
        a.variantId.localeCompare(b.variantId)
      );

      const db = getDb();
      const results = await db.transaction(async (tx) => {
        const allocatedInBatch = new Set<string>();
        const updatedItems: Array<{
          variantId: string;
          productId: string;
          productTitleEn: string;
          label: string;
          sku: string;
          barcode: string | null;
          priceBdt: number;
          qtyAdded: number;
          stockQty: number;
        }> = [];

        for (const entry of mergedItems) {
          const [variant] = await tx
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, entry.variantId))
            .for('update');
          if (!variant) {
            throw new HttpError(404, 'VARIANT_NOT_FOUND', `Variant ${entry.variantId} not found.`);
          }

          const [product] = await tx
            .select({ titleEn: products.titleEn })
            .from(products)
            .where(eq(products.id, variant.productId))
            .limit(1);

          const nextQty = variant.stockQty + entry.qty;
          let nextBarcode = variant.barcode?.trim() || null;
          if (!nextBarcode && req.body.autoGenerateBarcode) {
            for (let attempt = 0; attempt < 12; attempt++) {
              const candidate = generateCompactBarcodeCandidate();
              if (allocatedInBatch.has(candidate)) continue;
              const [conflict] = await tx
                .select({ id: productVariants.id })
                .from(productVariants)
                .where(eq(productVariants.barcode, candidate))
                .limit(1);
              if (!conflict) {
                nextBarcode = candidate;
                allocatedInBatch.add(candidate);
                break;
              }
            }
          }

          await tx
            .update(productVariants)
            .set({
              stockQty: nextQty,
              ...(canViewCost && entry.costPriceBdt !== undefined
                ? { costPriceBdt: entry.costPriceBdt }
                : {}),
              ...(nextBarcode ? { barcode: nextBarcode } : {}),
              updatedAt: new Date(),
            })
            .where(eq(productVariants.id, variant.id));

          await tx.insert(stockMovements).values({
            id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
            productId: variant.productId,
            productTitle: product?.titleEn ?? variant.label,
            variantId: variant.id,
            variantSku: variant.sku,
            deltaQty: entry.qty,
            balanceAfter: nextQty,
            reason: 'manual_restock',
            note: req.body.note ?? '',
            actor: req.admin!.email,
          });

          updatedItems.push({
            variantId: variant.id,
            productId: variant.productId,
            productTitleEn: product?.titleEn ?? variant.label,
            label: variant.label,
            sku: variant.sku,
            barcode: nextBarcode,
            priceBdt: variant.priceBdt,
            qtyAdded: entry.qty,
            stockQty: nextQty,
          });
        }

        return updatedItems;
      });

      const productIds = Array.from(new Set(results.map((r) => r.productId)));
      for (const pid of productIds) {
        await enqueueProductOutboxEvent('stock.updated', pid);
        void syncProductToMeilisearch(pid).catch(() => undefined);
      }
      invalidatePublicCache();

      res.status(201).json({
        items: results,
        totalUnitsAdded: results.reduce((sum, r) => sum + r.qtyAdded, 0),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/inventory/stock-out',
  requireAdmin,
  requireAdminPermission('inventory.stock_out'),
  validateBody(
    z.object({
      variantId: z.string().min(1),
      qty: z.number().int().min(1).max(100000),
      reason: z.enum(['pos_sale', 'damage_writeoff', 'manual_restock']).default('damage_writeoff'),
      note: z.string().trim().max(300).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const result = await db.transaction(async (tx) => {
        const [variant] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, req.body.variantId))
          .for('update');
        if (!variant) throw new HttpError(404, 'VARIANT_NOT_FOUND', 'Variant not found.');

        const nextQty = variant.stockQty - req.body.qty;
        if (nextQty < 0) {
          throw new HttpError(
            409,
            'NEGATIVE_STOCK',
            'Cannot deduct ' + req.body.qty + ' units; only ' + variant.stockQty + ' available.'
          );
        }

        const [product] = await tx
          .select({ titleEn: products.titleEn })
          .from(products)
          .where(eq(products.id, variant.productId))
          .limit(1);

        await tx
          .update(productVariants)
          .set({ stockQty: nextQty, updatedAt: new Date() })
          .where(eq(productVariants.id, variant.id));

        await tx.insert(stockMovements).values({
          id: `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
          productId: variant.productId,
          productTitle: product?.titleEn ?? variant.label,
          variantId: variant.id,
          variantSku: variant.sku,
          deltaQty: -req.body.qty,
          balanceAfter: nextQty,
          reason: req.body.reason,
          note: req.body.note ?? '',
          actor: req.admin!.email,
        });

        return {
          variantId: variant.id,
          productId: variant.productId,
          sku: variant.sku,
          stockQty: nextQty,
        };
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

router.get(
  '/admin/categories',
  requireAdmin,
  requireAdminPermission(['taxonomy.manage', 'products.view', 'products.create', 'products.edit']),
  async (_req, res, next) => {
    try {
      const items = await listCategoriesWithSubcategories();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/categories',
  requireAdmin,
  requireAdminPermission('taxonomy.manage'),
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
  requireAdminPermission('taxonomy.manage'),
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

router.delete('/admin/categories/:id', requireAdmin, requireAdminPermission('taxonomy.manage'), async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(categories).where(eq(categories.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23503') {
      next(
        new HttpError(
          409,
          'CATEGORY_IN_USE',
          'Cannot delete category while products are assigned to it. Reassign or archive those products first.'
        )
      );
      return;
    }
    next(err);
  }
});

router.post(
  '/admin/subcategories',
  requireAdmin,
  requireAdminPermission('taxonomy.manage'),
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

router.delete('/admin/subcategories/:id', requireAdmin, requireAdminPermission('taxonomy.manage'), async (req, res, next) => {
  try {
    const db = getDb();
    await db.delete(subcategories).where(eq(subcategories.id, req.params.id));
    invalidatePublicCache();
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/admin/brands',
  requireAdmin,
  requireAdminPermission(['taxonomy.manage', 'products.view', 'products.create', 'products.edit']),
  async (_req, res, next) => {
    try {
      const items = await listBrands();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/brands',
  requireAdmin,
  requireAdminPermission('taxonomy.manage'),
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

router.delete('/admin/brands/:id', requireAdmin, requireAdminPermission('taxonomy.manage'), async (req, res, next) => {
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

router.get('/admin/hero-slides', requireAdmin, requireAdminPermission('taxonomy.manage'), async (_req, res, next) => {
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
  ctaPath: z.string().trim().min(1).max(180).default('/products'),
  secondaryLabelEn: z.string().trim().max(80).default('Categories'),
  secondaryLabelBn: z.string().trim().max(80).default('ক্যাটাগরি'),
  secondaryPath: z.string().trim().max(180).default('/categories'),
  imageUrl: z.string().min(1).refine((v) => v.startsWith('http://') || v.startsWith('https://') || v.startsWith('/'), 'Valid URL or path required').optional().nullable(),
  bgTone: z.string().default('from-[#06718B] via-[#045C73] to-[#0B3C49]'),
  sortOrder: z.number().int().default(0),
  active: z.boolean().default(true),
});

router.post('/admin/hero-slides', requireAdmin, requireAdminPermission('taxonomy.manage'), validateBody(heroSlideSchema), async (req, res, next) => {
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
  requireAdminPermission('taxonomy.manage'),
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

router.delete('/admin/hero-slides/:id', requireAdmin, requireAdminPermission('taxonomy.manage'), async (req, res, next) => {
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

router.get('/admin/coupons', requireAdmin, requireAdminPermission('coupons.manage'), async (_req, res, next) => {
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
  requireAdminPermission('coupons.manage'),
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

router.patch(
  '/admin/coupons/:code',
  requireAdmin,
  requireAdminPermission('coupons.manage'),
  validateBody(
    z.object({
      discountBdt: z.number().int().min(0).optional(),
      minSubtotalBdt: z.number().int().min(0).optional(),
      label: z.string().trim().min(1).max(180).optional(),
      active: z.boolean().optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const db = getDb();
      const [item] = await db
        .update(coupons)
        .set(req.body)
        .where(eq(coupons.code, req.params.code.toUpperCase()))
        .returning();
      if (!item) throw new HttpError(404, 'NOT_FOUND', 'Coupon not found.');
      invalidatePublicCache();
      res.json({ item });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/admin/coupons/:code', requireAdmin, requireAdminPermission('coupons.manage'), async (req, res, next) => {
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

router.get(
  '/admin/settings',
  requireAdmin,
  requireAdminPermission(['settings.view', 'settings.edit']),
  async (req, res, next) => {
    try {
      const settings = await getStoreSettings();
      const canSeeSecrets =
        hasPermission(req.admin, 'settings.edit') || hasPermission(req.admin, 'staff.manage');
      const secrets = canSeeSecrets ? listAdminSecrets() : [];
      res.json({ success: true, settings, secrets, data: { settings, secrets } });
    } catch (err) {
      next(err);
    }
  }
);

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

router.patch('/admin/settings', requireAdmin, requireAdminPermission('settings.edit'), handleSaveSettings);
router.put('/admin/settings', requireAdmin, requireAdminPermission('settings.edit'), handleSaveSettings);

// ---------- Orders Fulfillment, Call Logs, Live Courier Dispatch & Multi-Item POS ----------

router.patch(
  '/admin/orders/:id/status',
  requireAdmin,
  requireAdminPermission('orders.update_status'),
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
      paymentStatus: z
        .enum(['unpaid', 'pending_verification', 'partial_paid', 'paid', 'refunded'])
        .optional(),
      returnReason: z
        .enum([
          'size_mismatch',
          'customer_refused',
          'wrong_number',
          'damaged',
          'late_delivery',
          'fake_order',
        ])
        .optional(),
      rtoLossBdt: z.number().int().min(0).optional(),
      note: z.string().max(400).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const updated = await updateOrderStatus({
        orderId: req.params.id,
        status: req.body.status,
        paymentStatus: req.body.paymentStatus,
        returnReason: req.body.returnReason,
        rtoLossBdt: req.body.rtoLossBdt,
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
  requireAdminPermission('orders.call_log'),
  validateBody(
    z.object({
      outcome: z.enum([
        'confirmed',
        'no_answer',
        'busy',
        'wrong_number',
        'hold',
        'address_updated',
        'cancelled',
      ]),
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

      if (order.status === 'pending' || order.status === 'no_answer' || order.status === 'hold') {
        if (req.body.outcome === 'confirmed') {
          await updateOrderStatus({
            orderId: order.id,
            status: 'call_confirmed',
            actor: req.admin!.email,
          });
        } else if (req.body.outcome === 'no_answer') {
          await updateOrderStatus({
            orderId: order.id,
            status: 'no_answer',
            actor: req.admin!.email,
          });
        } else if (req.body.outcome === 'hold') {
          await updateOrderStatus({
            orderId: order.id,
            status: 'hold',
            actor: req.admin!.email,
          });
        }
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
  requireAdminPermission('orders.dispatch_courier'),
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
  requireAdminPermission('orders.dispatch_courier'),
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
  requireAdminPermission('orders.create_manual'),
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
      zeroDeliveryFee: z.boolean().optional(),
      isShipping: z.boolean().optional(),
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
        zeroDeliveryFee: req.body.zeroDeliveryFee,
        isShipping: req.body.isShipping,
        bypassCooldown: true,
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

router.get('/admin/cod-settlements', requireAdmin, requireAdminPermission('analytics.financial'), async (_req, res, next) => {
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
  requireAdminPermission('analytics.financial'),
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

router.post('/admin/search/reindex', requireAdmin, requireAdminPermission(['settings.edit', 'products.edit']), async (_req, res, next) => {
  try {
    const result = await reindexAllProductsToMeilisearch();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ---------- Staff Accounts & Granular Permissions (RBAC) ----------

const adminRoleEnum = z.enum(ADMIN_ROLES as unknown as [AdminRole, ...AdminRole[]]);
const adminPermissionEnum = z.enum(
  ALL_ADMIN_PERMISSIONS as unknown as [AdminPermission, ...AdminPermission[]]
);

function serializeStaffRow(row: typeof adminUsers.$inferSelect) {
  const customPerms = Array.isArray(row.permissions)
    ? row.permissions.filter((p): p is AdminPermission => isValidAdminPermission(p))
    : [];
  const effectivePermissions = resolveEffectivePermissions(
    row.role,
    row.useCustomPermissions,
    customPerms
  );
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone ?? null,
    role: row.role as AdminRole,
    isActive: row.isActive,
    useCustomPermissions: row.role === 'owner' ? false : row.useCustomPermissions,
    customPermissions: row.role === 'owner' ? [] : customPerms,
    effectivePermissions,
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function countActiveOwners(db: ReturnType<typeof getDb>, excludeId?: string): Promise<number> {
  const conds = [eq(adminUsers.role, 'owner'), eq(adminUsers.isActive, true)];
  if (excludeId) {
    conds.push(ne(adminUsers.id, excludeId));
  }
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(adminUsers)
    .where(and(...conds));
  return row?.count ?? 0;
}

router.get(
  '/admin/staff',
  requireAdmin,
  requireAdminPermission('staff.manage'),
  async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db
        .select()
        .from(adminUsers)
        .orderBy(asc(adminUsers.createdAt));
      res.json({ items: rows.map(serializeStaffRow) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/staff',
  requireAdmin,
  requireAdminPermission('staff.manage'),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(160),
      phone: z.string().trim().max(24).optional().nullable(),
      role: adminRoleEnum.default('call_agent'),
      password: z.string().min(10).max(128),
      isActive: z.boolean().default(true),
      useCustomPermissions: z.boolean().default(false),
      customPermissions: z.array(adminPermissionEnum).default([]),
    })
  ),
  async (req, res, next) => {
    try {
      const actor = req.admin!;
      const targetRole = req.body.role as AdminRole;
      const useCustom = targetRole === 'owner' ? false : Boolean(req.body.useCustomPermissions);
      const customPerms: AdminPermission[] = useCustom
        ? Array.from(new Set(req.body.customPermissions as AdminPermission[]))
        : [];

      if (actor.role !== 'owner') {
        if (targetRole === 'owner') {
          throw new HttpError(
            403,
            'OWNER_ONLY_ACTION',
            'Only an Owner can create another Owner account.'
          );
        }
        if (customPerms.includes('staff.manage')) {
          throw new HttpError(
            403,
            'OWNER_ONLY_ACTION',
            'Only an Owner can grant the staff.manage permission.'
          );
        }
      }

      const db = getDb();
      const email = req.body.email.trim().toLowerCase();
      const id = `adm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const now = new Date();

      const [created] = await db
        .insert(adminUsers)
        .values({
          id,
          email,
          name: req.body.name.trim(),
          phone: req.body.phone?.trim() ? req.body.phone.trim() : null,
          role: targetRole,
          passwordHash: hashPassword(req.body.password),
          isActive: Boolean(req.body.isActive),
          useCustomPermissions: useCustom,
          permissions: customPerms,
          createdBy: actor.email,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      res.status(201).json({ item: serializeStaffRow(created!) });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/admin/staff/:id',
  requireAdmin,
  requireAdminPermission('staff.manage'),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(24).optional().nullable(),
      role: adminRoleEnum.optional(),
      isActive: z.boolean().optional(),
      useCustomPermissions: z.boolean().optional(),
      customPermissions: z.array(adminPermissionEnum).optional(),
    })
  ),
  async (req, res, next) => {
    try {
      const actor = req.admin!;
      const db = getDb();
      const [target] = await db
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.id, req.params.id))
        .limit(1);

      if (!target) {
        throw new HttpError(404, 'STAFF_NOT_FOUND', 'Staff account not found.');
      }

      const nextRole = (req.body.role ?? target.role) as AdminRole;
      const nextIsActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : target.isActive;
      const nextUseCustom =
        nextRole === 'owner'
          ? false
          : req.body.useCustomPermissions !== undefined
            ? Boolean(req.body.useCustomPermissions)
            : target.useCustomPermissions;
      const nextCustomPerms: AdminPermission[] =
        nextRole === 'owner'
          ? []
          : req.body.customPermissions !== undefined
            ? Array.from(new Set(req.body.customPermissions as AdminPermission[]))
            : Array.isArray(target.permissions)
              ? target.permissions.filter((p): p is AdminPermission => isValidAdminPermission(p))
              : [];

      const nextEffective = resolveEffectivePermissions(nextRole, nextUseCustom, nextCustomPerms);

      // Guardrail 1: Non-owner cannot modify an Owner, promote to Owner, or grant staff.manage
      if (actor.role !== 'owner') {
        if (target.role === 'owner') {
          throw new HttpError(
            403,
            'OWNER_ONLY_ACTION',
            'Only an Owner can modify an Owner account.'
          );
        }
        if (nextRole === 'owner') {
          throw new HttpError(
            403,
            'OWNER_ONLY_ACTION',
            'Only an Owner can promote a staff member to Owner.'
          );
        }
        if (nextUseCustom && nextCustomPerms.includes('staff.manage')) {
          throw new HttpError(
            403,
            'OWNER_ONLY_ACTION',
            'Only an Owner can grant the staff.manage permission.'
          );
        }
      }

      // Guardrail 2: Cannot deactivate or demote yourself or strip your own staff.manage access
      if (target.id === actor.id) {
        if (!nextIsActive) {
          throw new HttpError(
            409,
            'SELF_ACTION_FORBIDDEN',
            'You cannot suspend or deactivate your own account.'
          );
        }
        if (nextRole !== target.role) {
          throw new HttpError(
            409,
            'SELF_ACTION_FORBIDDEN',
            'You cannot change your own role.'
          );
        }
        if (!nextEffective.includes('staff.manage')) {
          throw new HttpError(
            409,
            'SELF_ACTION_FORBIDDEN',
            'You cannot remove your own staff.manage permission.'
          );
        }
      }

      // Guardrail 3: Protect the last active Owner
      const wasActiveOwner = target.role === 'owner' && target.isActive;
      const remainsActiveOwner = nextRole === 'owner' && nextIsActive;
      if (wasActiveOwner && !remainsActiveOwner) {
        const otherActiveOwners = await countActiveOwners(db, target.id);
        if (otherActiveOwners < 1) {
          throw new HttpError(
            409,
            'LAST_OWNER_PROTECTED',
            'Cannot demote or suspend the last active Owner account.'
          );
        }
      }

      const [updated] = await db
        .update(adminUsers)
        .set({
          ...(req.body.name !== undefined ? { name: req.body.name.trim() } : {}),
          ...(req.body.phone !== undefined
            ? { phone: req.body.phone?.trim() ? req.body.phone.trim() : null }
            : {}),
          role: nextRole,
          isActive: nextIsActive,
          useCustomPermissions: nextUseCustom,
          permissions: nextUseCustom ? nextCustomPerms : [],
          updatedAt: new Date(),
        })
        .where(eq(adminUsers.id, target.id))
        .returning();

      // Immediately revoke all active sessions if suspended
      if (!nextIsActive) {
        await db
          .delete(sessions)
          .where(and(eq(sessions.kind, 'admin'), eq(sessions.subjectId, target.id)));
      }

      res.json({ item: serializeStaffRow(updated!) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/staff/:id/reset-password',
  requireAdmin,
  requireAdminPermission('staff.manage'),
  validateBody(
    z.object({
      newPassword: z.string().min(10).max(128),
    })
  ),
  async (req, res, next) => {
    try {
      const actor = req.admin!;
      const db = getDb();
      const [target] = await db
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.id, req.params.id))
        .limit(1);

      if (!target) {
        throw new HttpError(404, 'STAFF_NOT_FOUND', 'Staff account not found.');
      }

      if (actor.role !== 'owner' && target.role === 'owner') {
        throw new HttpError(
          403,
          'OWNER_ONLY_ACTION',
          'Only an Owner can reset an Owner account password.'
        );
      }

      await db
        .update(adminUsers)
        .set({
          passwordHash: hashPassword(req.body.newPassword),
          updatedAt: new Date(),
        })
        .where(eq(adminUsers.id, target.id));

      // Revoke all active sessions for that staff member (preserve actor's own session if self-reset)
      const revokeConds = [eq(sessions.kind, 'admin'), eq(sessions.subjectId, target.id)];
      if (target.id === actor.id) {
        revokeConds.push(ne(sessions.tokenHash, actor.sessionHash));
      }
      await db.delete(sessions).where(and(...revokeConds));

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/admin/staff/:id',
  requireAdmin,
  requireAdminPermission('staff.manage'),
  async (req, res, next) => {
    try {
      const actor = req.admin!;
      const db = getDb();
      const [target] = await db
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.id, req.params.id))
        .limit(1);

      if (!target) {
        throw new HttpError(404, 'STAFF_NOT_FOUND', 'Staff account not found.');
      }

      if (target.id === actor.id) {
        throw new HttpError(
          409,
          'SELF_ACTION_FORBIDDEN',
          'You cannot delete your own account.'
        );
      }

      if (actor.role !== 'owner' && target.role === 'owner') {
        throw new HttpError(
          403,
          'OWNER_ONLY_ACTION',
          'Only an Owner can delete an Owner account.'
        );
      }

      if (target.role === 'owner' && target.isActive) {
        const otherActiveOwners = await countActiveOwners(db, target.id);
        if (otherActiveOwners < 1) {
          throw new HttpError(
            409,
            'LAST_OWNER_PROTECTED',
            'Cannot delete the last active Owner account.'
          );
        }
      }

      await db
        .delete(sessions)
        .where(and(eq(sessions.kind, 'admin'), eq(sessions.subjectId, target.id)));
      await db.delete(adminUsers).where(eq(adminUsers.id, target.id));

      res.json({ ok: true, deletedId: target.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
