import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ne, or } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  customerAddresses,
  customers,
  orders,
  supportTickets,
} from '../db/schema';
import { asyncHandler, AppError, ok } from '../middleware/errorHandler';
import { validateBody } from '../middleware/validate';
import {
  clearSessionCookie,
  createSession,
  CUSTOMER_COOKIE,
  extractBearerOrCookieToken,
  hashPassword,
  requireCustomer,
  resolveCustomerFromRequest,
  revokeSession,
  setSessionCookie,
  verifyPassword,
} from '../middleware/auth';
import { rateLimit, rejectHoneypot, verifyTurnstile } from '../middleware/rateLimit';
import { sendCachedJson, setPrivateNoStore } from '../middleware/cache';
import { hydrateOrdersByIds } from '../services/orders';
import { hydrateProductsByIds } from '../services/catalog';
import { getEnv } from '../config/env';
import { validateAndNormalizeBdPhone } from '../../src/shared/bd';

export const accountRouter = Router();

async function buildCustomerSessionResponse(
  res: import('express').Response,
  customer: typeof customers.$inferSelect
) {
  const db = getDb();
  const addrRows = await db
    .select()
    .from(customerAddresses)
    .where(eq(customerAddresses.customerId, customer.id))
    .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));

  const session = await createSession({
    kind: 'customer',
    subjectId: customer.id,
    phone: customer.phone ?? undefined,
  });
  setSessionCookie(res, CUSTOMER_COOKIE, session.rawToken, 14 * 24 * 60 * 60 * 1000);

  return {
    token: session.rawToken,
    user: {
      id: customer.id,
      phone: customer.phone ?? '',
      name: customer.name,
      email: customer.email ?? '',
      walletBalanceBdt: customer.walletBalanceBdt,
      addresses: addrRows.map((a) => ({
        id: a.id,
        label: a.label,
        recipientName: a.recipientName,
        phone: a.phone,
        district: a.district,
        upazila: a.upazila,
        address: a.address,
        isDefault: a.isDefault,
      })),
      createdAt: customer.createdAt.toISOString(),
    },
  };
}

accountRouter.get(
  '/auth/config',
  asyncHandler(async (req, res) => {
    const env = getEnv();
    sendCachedJson(
      req,
      res,
      ok({
        googleClientId: env.GOOGLE_CLIENT_ID ?? null,
        turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
      }),
      { maxAgeSeconds: 300, sMaxAgeSeconds: 600, staleWhileRevalidateSeconds: 1800 }
    );
  })
);

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().email('Valid email address is required.').max(160).optional(),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  website: z.string().optional(),
  turnstileToken: z.string().optional(),
});

accountRouter.post(
  '/auth/register',
  rateLimit({ keyPrefix: 'cust-reg', maxRequests: 10, windowSeconds: 600 }),
  rejectHoneypot,
  verifyTurnstile,
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof registerSchema>;

    let normalizedPhone: string | null = null;
    if (body.phone && body.phone.trim()) {
      const parsed = validateAndNormalizeBdPhone(body.phone);
      if (!parsed.valid) {
        throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
      }
      normalizedPhone = parsed.local;
    }

    const normalizedEmail = body.email ? body.email.trim().toLowerCase() : null;
    if (!normalizedPhone && !normalizedEmail) {
      throw new AppError(
        400,
        'IDENTIFIER_REQUIRED',
        'Provide either a Bangladesh mobile number or an email address.'
      );
    }

    const db = getDb();
    if (normalizedPhone) {
      const [dupPhone] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.phone, normalizedPhone))
        .limit(1);
      if (dupPhone) {
        throw new AppError(409, 'PHONE_EXISTS', 'An account with this mobile number already exists.');
      }
    }
    if (normalizedEmail) {
      const [dupEmail] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.email, normalizedEmail))
        .limit(1);
      if (dupEmail) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }
    }

    const custId = `cust-${crypto.randomUUID()}`;
    const passHash = hashPassword(body.password);

    const [created] = await db
      .insert(customers)
      .values({
        id: custId,
        phone: normalizedPhone,
        email: normalizedEmail,
        name: body.name.trim(),
        passwordHash: passHash,
      })
      .returning();

    const payload = await buildCustomerSessionResponse(res, created);
    res.status(201).json(ok(payload));
  })
);

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(160).optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(160).optional(),
  password: z.string().min(6).max(128),
});

accountRouter.post(
  '/auth/login',
  rateLimit({ keyPrefix: 'cust-login', maxRequests: 15, windowSeconds: 600 }),
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof loginSchema>;
    const rawId = (body.identifier || body.email || body.phone || '').trim();
    if (!rawId) {
      throw new AppError(400, 'IDENTIFIER_REQUIRED', 'Mobile number or email is required.');
    }

    const db = getDb();
    let customer: typeof customers.$inferSelect | undefined;

    if (rawId.includes('@')) {
      const [row] = await db
        .select()
        .from(customers)
        .where(eq(customers.email, rawId.toLowerCase()))
        .limit(1);
      customer = row;
    } else {
      const parsed = validateAndNormalizeBdPhone(rawId);
      if (!parsed.valid) {
        throw new AppError(400, 'INVALID_CREDENTIALS', 'Enter a valid BD mobile number or email.');
      }
      const [row] = await db
        .select()
        .from(customers)
        .where(eq(customers.phone, parsed.local))
        .limit(1);
      customer = row;
    }

    if (!customer || !customer.passwordHash || !verifyPassword(body.password, customer.passwordHash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect mobile/email or password.');
    }

    const payload = await buildCustomerSessionResponse(res, customer);
    res.json(ok(payload));
  })
);

const googleAuthSchema = z.object({
  credential: z.string().min(20),
});

// Google Identity Services (GIS) sign-in — verifies ID token using Client ID only (no Client Secret)
accountRouter.post(
  '/auth/google',
  rateLimit({ keyPrefix: 'cust-google', maxRequests: 20, windowSeconds: 600 }),
  validateBody(googleAuthSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const env = getEnv();
    if (!env.GOOGLE_CLIENT_ID) {
      throw new AppError(
        503,
        'GOOGLE_AUTH_NOT_CONFIGURED',
        'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID on the server.'
      );
    }

    const { credential } = req.body as z.infer<typeof googleAuthSchema>;
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!verifyRes.ok) {
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google sign-in token is invalid or expired.');
    }

    const info = (await verifyRes.json()) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      exp?: string | number;
    };

    const validIss = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
    const emailVerified = info.email_verified === true || info.email_verified === 'true';
    const expMs = Number(info.exp ?? 0) * 1000;

    if (
      !info.sub ||
      !info.email ||
      !validIss ||
      !emailVerified ||
      info.aud !== env.GOOGLE_CLIENT_ID ||
      expMs <= Date.now()
    ) {
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google token verification failed.');
    }

    const email = info.email.trim().toLowerCase();
    const displayName = (info.name || email.split('@')[0] || 'Valued Customer').trim().slice(0, 100);
    const db = getDb();

    let [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.googleSub, info.sub))
      .limit(1);

    if (!customer) {
      const [byEmail] = await db
        .select()
        .from(customers)
        .where(eq(customers.email, email))
        .limit(1);
      if (byEmail) {
        const [linked] = await db
          .update(customers)
          .set({
            googleSub: info.sub,
            avatarUrl: info.picture ?? byEmail.avatarUrl,
            name: byEmail.name === 'Valued Customer' ? displayName : byEmail.name,
          })
          .where(eq(customers.id, byEmail.id))
          .returning();
        customer = linked;
      } else {
        const custId = `cust-${crypto.randomUUID()}`;
        const [created] = await db
          .insert(customers)
          .values({
            id: custId,
            email,
            name: displayName,
            googleSub: info.sub,
            avatarUrl: info.picture ?? null,
          })
          .returning();
        customer = created;
      }
    }

    const payload = await buildCustomerSessionResponse(res, customer);
    res.json(ok(payload));
  })
);

accountRouter.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    const raw = extractBearerOrCookieToken(req, CUSTOMER_COOKIE);
    await revokeSession(raw);
    clearSessionCookie(res, CUSTOMER_COOKIE);
    res.json(ok({ loggedOut: true }));
  })
);

accountRouter.get(
  ['/account', '/account/me'],
  requireCustomer,
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const db = getDb();
    const custId = req.customer!.id;

    const custPhone = req.customer!.phone;
    const orderWhere = custPhone
      ? or(eq(orders.customerId, custId), eq(orders.phone, custPhone))
      : eq(orders.customerId, custId);

    const [custRows, addrRows, orderIdRows, ticketRows] = await Promise.all([
      db.select().from(customers).where(eq(customers.id, custId)).limit(1),
      db
        .select()
        .from(customerAddresses)
        .where(eq(customerAddresses.customerId, custId))
        .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt)),
      db
        .select({ id: orders.id })
        .from(orders)
        .where(orderWhere)
        .orderBy(desc(orders.createdAt))
        .limit(50),
      custPhone
        ? db
            .select()
            .from(supportTickets)
            .where(eq(supportTickets.userPhone, custPhone))
            .orderBy(desc(supportTickets.createdAt))
            .limit(30)
        : Promise.resolve([]),
    ]);

    const customer = custRows[0];
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Account not found.');

    const customerOrders = await hydrateOrdersByIds(orderIdRows.map((r) => r.id));

    res.json(
      ok({
        user: {
          id: customer.id,
          phone: customer.phone ?? '',
          name: customer.name,
          email: customer.email ?? '',
          walletBalanceBdt: customer.walletBalanceBdt,
          addresses: addrRows.map((a) => ({
            id: a.id,
            label: a.label,
            recipientName: a.recipientName,
            phone: a.phone,
            district: a.district,
            upazila: a.upazila,
            address: a.address,
            isDefault: a.isDefault,
          })),
          createdAt: customer.createdAt.toISOString(),
        },
        orders: customerOrders,
        tickets: ticketRows.map((t) => ({
          id: t.id,
          ticketNo: t.ticketNo,
          userPhone: t.userPhone,
          customerName: t.customerName,
          subject: t.subject,
          orderNo: t.orderNo ?? undefined,
          category: t.category,
          message: t.message,
          status: t.status,
          adminReply: t.adminReply ?? undefined,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        })),
      })
    );
  })
);

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().or(z.literal('')).optional(),
  phone: z.string().trim().max(20).optional(),
});

accountRouter.patch(
  '/account/profile',
  requireCustomer,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateProfileSchema>;
    const db = getDb();
    let phoneUpdate: string | null | undefined = undefined;
    if (body.phone !== undefined) {
      if (body.phone.trim() === '') {
        phoneUpdate = null;
      } else {
        const parsed = validateAndNormalizeBdPhone(body.phone);
        if (!parsed.valid) {
          throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
        }
        phoneUpdate = parsed.local;
      }
    }
    const emailUpdate =
      body.email !== undefined
        ? body.email.trim()
          ? body.email.trim().toLowerCase()
          : null
        : undefined;

    if (phoneUpdate) {
      const [dupPhone] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.phone, phoneUpdate), ne(customers.id, req.customer!.id)))
        .limit(1);
      if (dupPhone) {
        throw new AppError(
          409,
          'PHONE_EXISTS',
          'This mobile number is already linked to another account.'
        );
      }
    }
    if (emailUpdate) {
      const [dupEmail] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.email, emailUpdate), ne(customers.id, req.customer!.id)))
        .limit(1);
      if (dupEmail) {
        throw new AppError(
          409,
          'EMAIL_EXISTS',
          'This email address is already linked to another account.'
        );
      }
    }

    await db
      .update(customers)
      .set({
        name: body.name,
        ...(emailUpdate !== undefined ? { email: emailUpdate } : {}),
        ...(phoneUpdate !== undefined ? { phone: phoneUpdate } : {}),
      })
      .where(eq(customers.id, req.customer!.id));

    const [[customer], addrRows] = await Promise.all([
      db.select().from(customers).where(eq(customers.id, req.customer!.id)).limit(1),
      db
        .select()
        .from(customerAddresses)
        .where(eq(customerAddresses.customerId, req.customer!.id))
        .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt)),
    ]);
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Account not found.');

    res.json(
      ok({
        id: customer.id,
        phone: customer.phone ?? '',
        name: customer.name,
        email: customer.email ?? '',
        walletBalanceBdt: customer.walletBalanceBdt,
        addresses: addrRows.map((a) => ({
          id: a.id,
          label: a.label,
          recipientName: a.recipientName,
          phone: a.phone,
          district: a.district,
          upazila: a.upazila,
          address: a.address,
          isDefault: a.isDefault,
        })),
        createdAt: customer.createdAt.toISOString(),
      })
    );
  })
);

const addressSchema = z.object({
  label: z.string().trim().min(1).max(40).default('Home'),
  recipientName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(10).max(20),
  district: z.string().trim().min(2).max(60),
  upazila: z.string().trim().min(1).max(80),
  address: z.string().trim().min(5).max(300),
  isDefault: z.boolean().optional().default(false),
});

accountRouter.post(
  '/account/addresses',
  requireCustomer,
  validateBody(addressSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof addressSchema>;
    const db = getDb();
    const id = `addr-${crypto.randomUUID()}`;
    if (body.isDefault) {
      await db
        .update(customerAddresses)
        .set({ isDefault: false })
        .where(eq(customerAddresses.customerId, req.customer!.id));
    }
    await db.insert(customerAddresses).values({
      id,
      customerId: req.customer!.id,
      label: body.label,
      recipientName: body.recipientName,
      phone: body.phone,
      district: body.district,
      upazila: body.upazila,
      address: body.address,
      isDefault: body.isDefault,
    });
    const addrRows = await db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, req.customer!.id))
      .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));
    res.status(201).json(
      ok(
        addrRows.map((a) => ({
          id: a.id,
          label: a.label,
          recipientName: a.recipientName,
          phone: a.phone,
          district: a.district,
          upazila: a.upazila,
          address: a.address,
          isDefault: a.isDefault,
        }))
      )
    );
  })
);

accountRouter.delete(
  '/account/addresses/:id',
  requireCustomer,
  asyncHandler(async (req, res) => {
    const db = getDb();
    await db
      .delete(customerAddresses)
      .where(
        and(
          eq(customerAddresses.id, String(req.params.id)),
          eq(customerAddresses.customerId, req.customer!.id)
        )
      );
    const addrRows = await db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, req.customer!.id))
      .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));
    res.json(
      ok(
        addrRows.map((a) => ({
          id: a.id,
          label: a.label,
          recipientName: a.recipientName,
          phone: a.phone,
          district: a.district,
          upazila: a.upazila,
          address: a.address,
          isDefault: a.isDefault,
        }))
      )
    );
  })
);

const ticketSchema = z.object({
  subject: z.string().trim().min(3).max(140),
  orderNo: z.string().trim().max(40).optional(),
  category: z.enum(['order', 'delivery', 'exchange', 'refund', 'general']).default('general'),
  message: z.string().trim().min(5).max(1500),
  phone: z.string().trim().max(20).optional(),
  customerName: z.string().trim().max(100).optional(),
  website: z.string().optional(),
});

accountRouter.post(
  ['/account/tickets', '/support/tickets'],
  rateLimit({ keyPrefix: 'support-ticket', maxRequests: 12, windowSeconds: 600 }),
  rejectHoneypot,
  validateBody(ticketSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof ticketSchema>;
    const customer = await resolveCustomerFromRequest(req);

    let resolvedPhone = customer?.phone ?? '';
    if (!resolvedPhone && body.phone) {
      const parsed = validateAndNormalizeBdPhone(body.phone);
      if (!parsed.valid) {
        throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
      }
      resolvedPhone = parsed.local;
    } else if (!customer) {
      const parsed = validateAndNormalizeBdPhone(body.phone ?? '');
      if (!parsed.valid) {
        throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
      }
      resolvedPhone = parsed.local;
    }

    const resolvedName = (
      customer?.name ||
      (body.customerName && body.customerName.trim().length >= 2 ? body.customerName.trim() : '') ||
      'Guest Customer'
    ).slice(0, 100);

    const db = getDb();
    const id = `tkt-${crypto.randomUUID()}`;
    const ticketNo = `TKT-${Date.now().toString().slice(-6)}`;
    const now = new Date();
    await db.insert(supportTickets).values({
      id,
      ticketNo,
      userPhone: resolvedPhone,
      customerName: resolvedName,
      subject: body.subject,
      orderNo: body.orderNo ?? null,
      category: body.category,
      message: body.message,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    });
    res.status(201).json(
      ok({
        id,
        ticketNo,
        userPhone: resolvedPhone,
        customerName: resolvedName,
        subject: body.subject,
        orderNo: body.orderNo || undefined,
        category: body.category,
        message: body.message,
        status: 'open',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      })
    );
  })
);

function parseWishlistCookie(cookieHeader?: string): string[] {
  if (!cookieHeader) return [];
  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith('fs_wishlist='));
  if (!match) return [];
  try {
    const raw = decodeURIComponent(match.slice('fs_wishlist='.length));
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
  } catch {
    return [];
  }
}

// Cookie-backed wishlist endpoints matching storefront contract ({ productIds: string[] })
accountRouter.get(
  '/wishlist',
  asyncHandler(async (req, res) => {
    const productIds = parseWishlistCookie(req.headers.cookie);
    const shouldHydrate = req.query.hydrate === 'true' || req.query.hydrate === '1';
    if (!shouldHydrate) {
      res.json(ok({ productIds }));
      return;
    }
    const hydrated = await hydrateProductsByIds(productIds, false);
    const activeById = new Map(
      hydrated.filter((p) => (p.status ?? 'active') === 'active').map((p) => [p.id, p])
    );
    const orderedProducts = productIds
      .map((id) => activeById.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    res.json(ok({ productIds, products: orderedProducts }));
  })
);

accountRouter.post(
  '/wishlist/toggle',
  asyncHandler(async (req, res) => {
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    if (!productId) {
      throw new AppError(400, 'INVALID_PRODUCT', 'productId is required.');
    }
    const current = parseWishlistCookie(req.headers.cookie);
    const next = current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId].slice(0, 50);
    res.cookie('fs_wishlist', JSON.stringify(next), {
      httpOnly: false,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.json(ok({ productIds: next }));
  })
);
