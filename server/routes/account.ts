import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client';
import {
  customerAddresses,
  customers,
  orders,
  otpChallenges,
  supportTickets,
} from '../db/schema';
import { asyncHandler, AppError, ok } from '../middleware/errorHandler';
import { validateBody } from '../middleware/validate';
import {
  clearSessionCookie,
  createSession,
  CUSTOMER_COOKIE,
  extractBearerOrCookieToken,
  hashToken,
  requireCustomer,
  revokeSession,
  setSessionCookie,
} from '../middleware/auth';
import { rateLimit, rejectHoneypot, verifyTurnstile } from '../middleware/rateLimit';
import { setPrivateNoStore } from '../middleware/cache';
import { hydrateOrdersByIds } from '../services/orders';
import { sendBdSms } from '../services/sms';
import { validateAndNormalizeBdPhone } from '../../src/shared/bd';

export const accountRouter = Router();

const requestOtpSchema = z.object({
  phone: z.string().trim().min(10).max(20),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
});

// Customer OTP request — uses real BD SMS gateway (no dummy OTP stub claiming success)
accountRouter.post(
  ['/auth/otp/request', '/auth/request-otp'],
  rateLimit({ keyPrefix: 'otp-req', maxRequests: 5, windowSeconds: 600 }),
  rejectHoneypot,
  verifyTurnstile,
  validateBody(requestOtpSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof requestOtpSchema>;
    const phone = validateAndNormalizeBdPhone(body.phone);
    if (!phone.valid) {
      throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
    }

    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    // Send via real BD SMS gateway BEFORE persisting/confirming
    const smsResult = await sendBdSms({
      phoneLocal: phone.local,
      message: `Your FS Global Mart verification code is ${code}. Valid for 5 minutes.`,
    });

    const db = getDb();
    await db
      .insert(otpChallenges)
      .values({
        phone: phone.local,
        codeHash: hashToken(`${phone.local}:${code}`),
        attempts: 0,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: otpChallenges.phone,
        set: {
          codeHash: hashToken(`${phone.local}:${code}`),
          attempts: 0,
          expiresAt,
          createdAt: new Date(),
        },
      });

    res.json(
      ok({
        sent: true,
        phone: phone.local,
        provider: smsResult.provider,
        expiresInSeconds: 300,
      })
    );
  })
);

const verifyOtpSchema = z.object({
  phone: z.string().trim().min(10).max(20),
  code: z.string().trim().length(6),
  name: z.string().trim().max(100).optional(),
});

accountRouter.post(
  ['/auth/otp/verify', '/auth/verify-otp'],
  rateLimit({ keyPrefix: 'otp-verify', maxRequests: 10, windowSeconds: 600 }),
  validateBody(verifyOtpSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof verifyOtpSchema>;
    const phone = validateAndNormalizeBdPhone(body.phone);
    if (!phone.valid) {
      throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
    }

    const db = getDb();
    const [challenge] = await db
      .select()
      .from(otpChallenges)
      .where(eq(otpChallenges.phone, phone.local))
      .limit(1);

    if (!challenge || challenge.expiresAt.getTime() < Date.now()) {
      throw new AppError(400, 'OTP_EXPIRED', 'OTP has expired or was not requested.');
    }
    if (challenge.attempts >= 5) {
      throw new AppError(429, 'OTP_LOCKED', 'Too many failed attempts. Request a new OTP.');
    }

    const candidateHash = hashToken(`${phone.local}:${body.code}`);
    if (candidateHash !== challenge.codeHash) {
      await db
        .update(otpChallenges)
        .set({ attempts: challenge.attempts + 1 })
        .where(eq(otpChallenges.phone, phone.local));
      throw new AppError(400, 'OTP_INVALID', 'Incorrect verification code.');
    }

    await db.delete(otpChallenges).where(eq(otpChallenges.phone, phone.local));

    let [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.phone, phone.local))
      .limit(1);

    if (!customer) {
      const custId = `cust-${crypto.randomUUID()}`;
      await db.insert(customers).values({
        id: custId,
        phone: phone.local,
        name: body.name?.trim() || 'Valued Customer',
      });
      [customer] = await db.select().from(customers).where(eq(customers.id, custId)).limit(1);
    }

    const addrRows = await db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.customerId, customer.id))
      .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));

    const session = await createSession({
      kind: 'customer',
      subjectId: customer.id,
      phone: customer.phone,
    });
    setSessionCookie(res, CUSTOMER_COOKIE, session.rawToken, 14 * 24 * 60 * 60 * 1000);

    res.json(
      ok({
        token: session.rawToken,
        user: {
          id: customer.id,
          phone: customer.phone,
          name: customer.name,
          email: customer.email,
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
      })
    );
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
        .where(eq(orders.phone, req.customer!.phone))
        .orderBy(desc(orders.createdAt))
        .limit(50),
      db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.userPhone, req.customer!.phone))
        .orderBy(desc(supportTickets.createdAt))
        .limit(30),
    ]);

    const customer = custRows[0];
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Account not found.');

    const customerOrders = await hydrateOrdersByIds(orderIdRows.map((r) => r.id));

    res.json(
      ok({
        user: {
          id: customer.id,
          phone: customer.phone,
          name: customer.name,
          email: customer.email,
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
});

accountRouter.patch(
  '/account/profile',
  requireCustomer,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateProfileSchema>;
    const db = getDb();
    await db
      .update(customers)
      .set({
        name: body.name,
        ...(body.email !== undefined ? { email: body.email } : {}),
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
        phone: customer.phone,
        name: customer.name,
        email: customer.email,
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
});

accountRouter.post(
  ['/account/tickets', '/support/tickets'],
  requireCustomer,
  validateBody(ticketSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof ticketSchema>;
    const db = getDb();
    const id = `tkt-${crypto.randomUUID()}`;
    const ticketNo = `TKT-${Date.now().toString().slice(-6)}`;
    const now = new Date();
    await db.insert(supportTickets).values({
      id,
      ticketNo,
      userPhone: req.customer!.phone,
      customerName: req.customer!.name,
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
        userPhone: req.customer!.phone,
        customerName: req.customer!.name,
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
    res.json(ok({ productIds }));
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
