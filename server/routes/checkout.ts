import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../db/client';
import { contactInquiries, incompleteCheckouts } from '../db/schema';
import { asyncHandler, AppError, ok } from '../middleware/errorHandler';
import { validateBody } from '../middleware/validate';
import { rateLimit, rejectHoneypot, verifyTurnstile } from '../middleware/rateLimit';
import { resolveCustomerFromRequest } from '../middleware/auth';
import { setPrivateNoStore } from '../middleware/cache';
import { getStoreSettings } from '../services/catalog';
import { evaluateCustomerRisk } from '../services/risk';
import { computeLiveDeliveryQuote } from '../services/couriers';
import {
  createOrderAtomic,
  getOrderByIdOrNo,
  toPublicOrderTracking,
} from '../services/orders';
import { sendBdSms, isSmsConfigured } from '../services/sms';
import { validateAndNormalizeBdPhone } from '../../src/shared/bd';
import type { CartItem } from '../../src/shared/types';

export const checkoutRouter = Router();

const deliveryQuoteSchema = z.object({
  district: z.string().trim().min(2).max(60),
  weightKg: z.coerce.number().min(0.1).max(50).default(0.5),
  subtotalBdt: z.coerce.number().min(0).max(10_000_000).default(0),
  freeDeliveryFlag: z.boolean().optional(),
  pathaoCityId: z.coerce.number().int().positive().optional(),
  pathaoZoneId: z.coerce.number().int().positive().optional(),
});

const handleDeliveryQuote = asyncHandler(async (req, res) => {
  const source = req.method === 'GET' ? req.query : req.body;
  const parsed = deliveryQuoteSchema.safeParse(source);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Valid district is required for delivery quote.');
  }
  const body = parsed.data;
  const settings = await getStoreSettings();
  const quote = await computeLiveDeliveryQuote({
    district: body.district,
    weightKg: body.weightKg,
    subtotalBdt: body.subtotalBdt,
    freeDeliveryFlag: body.freeDeliveryFlag,
    settings,
    pathaoCityId: body.pathaoCityId,
    pathaoZoneId: body.pathaoZoneId,
  });
  res.json(ok(quote));
});

checkoutRouter.get('/delivery/quote', handleDeliveryQuote);
checkoutRouter.post('/delivery/quote', handleDeliveryQuote);

const riskCheckSchema = z.object({
  phone: z.string().trim().min(10).max(20),
  orderTotalBdt: z.coerce.number().min(0).max(10_000_000).default(0),
});

checkoutRouter.post(
  '/risk-check',
  rateLimit({ keyPrefix: 'risk-check', maxRequests: 30, windowSeconds: 300 }),
  validateBody(riskCheckSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof riskCheckSchema>;
    const phone = validateAndNormalizeBdPhone(body.phone);
    if (!phone.valid) {
      throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
    }
    const settings = await getStoreSettings();
    const assessment = await evaluateCustomerRisk({
      phoneLocal: phone.local,
      orderTotalBdt: body.orderTotalBdt,
      settings,
    });
    res.json(ok(assessment));
  })
);

const incompleteSchema = z.object({
  sessionId: z.string().trim().min(4).max(120),
  phone: z.string().trim().min(10).max(20),
  customerName: z.string().trim().max(120).optional().default(''),
  district: z.string().trim().max(60).optional().default('Dhaka'),
  upazila: z.string().trim().max(80).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  items: z.array(z.any()).max(50).optional().default([]),
  estimatedTotalBdt: z.coerce.number().min(0).max(10_000_000).optional().default(0),
  website: z.string().optional(),
});

checkoutRouter.post(
  '/checkout/incomplete',
  rateLimit({ keyPrefix: 'incomplete', maxRequests: 30, windowSeconds: 300 }),
  rejectHoneypot,
  validateBody(incompleteSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof incompleteSchema>;
    const phone = validateAndNormalizeBdPhone(body.phone);
    if (!phone.valid) {
      throw new AppError(400, 'INVALID_PHONE', 'Valid 11-digit BD mobile number is required.');
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: incompleteCheckouts.id })
      .from(incompleteCheckouts)
      .where(
        and(
          eq(incompleteCheckouts.sessionId, body.sessionId),
          eq(incompleteCheckouts.phone, phone.local)
        )
      )
      .limit(1);

    const now = new Date();
    if (existing) {
      await db
        .update(incompleteCheckouts)
        .set({
          customerName: body.customerName,
          district: body.district,
          upazila: body.upazila,
          address: body.address,
          items: body.items as CartItem[],
          estimatedTotalBdt: Math.round(body.estimatedTotalBdt),
          updatedAt: now,
        })
        .where(eq(incompleteCheckouts.id, existing.id));
      res.json(ok({ id: existing.id, saved: true }));
      return;
    }

    const id = `inc-${crypto.randomUUID()}`;
    await db.insert(incompleteCheckouts).values({
      id,
      sessionId: body.sessionId,
      phone: phone.local,
      customerName: body.customerName,
      district: body.district,
      upazila: body.upazila,
      address: body.address,
      items: body.items as CartItem[],
      estimatedTotalBdt: Math.round(body.estimatedTotalBdt),
      updatedAt: now,
    });
    res.status(201).json(ok({ id, saved: true }));
  })
);

const createOrderSchema = z.object({
  idempotencyKey: z.string().trim().min(6).max(160).optional(),
  channel: z
    .enum(['storefront', 'landing_page', 'pos_phone', 'messenger', 'whatsapp', 'mobile_app'])
    .optional(),
  customerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(20),
  district: z.string().trim().min(2).max(60),
  upazila: z.string().trim().min(1).max(80),
  address: z.string().trim().min(5).max(300),
  paymentMethod: z.enum(['cod', 'partial_cod', 'bkash', 'nagad', 'sslcommerz']).optional(),
  couponCode: z.string().trim().max(32).optional(),
  paymentGatewayNote: z.string().trim().max(240).optional(),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1),
        qty: z.coerce.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(50),
});

checkoutRouter.post(
  ['/orders', '/checkout'],
  rateLimit({ keyPrefix: 'order-create', maxRequests: 15, windowSeconds: 300 }),
  rejectHoneypot,
  verifyTurnstile,
  validateBody(createOrderSchema),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const body = req.body as z.infer<typeof createOrderSchema>;
    const headerIdem =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim()
        : undefined;

    const customer = await resolveCustomerFromRequest(req);
    const { order, idempotentReplay } = await createOrderAtomic({
      ...body,
      customerId: customer?.id,
      idempotencyKey: headerIdem || body.idempotencyKey,
    });

    // Optional live SMS order confirmation if enabled & configured
    if (!idempotentReplay) {
      const settings = await getStoreSettings();
      if (settings.policies.smsOrderConfirmEnabled && isSmsConfigured()) {
        sendBdSms({
          phoneLocal: order.phone,
          message: `${settings.store.storeName}: Order ${order.orderNo} received! Total BDT ${order.totalBdt}. Track at ${settings.store.helplinePhone}.`,
        }).catch((err) => {
          console.error('[sms] Order confirmation SMS failed:', err);
        });
      }
    }

    res.status(idempotentReplay ? 200 : 201).json(
      ok({
        order: {
          ...toPublicOrderTracking(order),
          phone: order.phone,
          address: order.address,
          paymentGatewayNote: order.paymentGatewayNote,
        },
        idempotentReplay,
      })
    );
  })
);

// Public order tracking — requires BOTH orderNo AND phone match (no PII enumeration)
checkoutRouter.get(
  '/orders/track',
  rateLimit({ keyPrefix: 'order-track', maxRequests: 30, windowSeconds: 300 }),
  asyncHandler(async (req, res) => {
    setPrivateNoStore(res);
    const orderNo = typeof req.query.orderNo === 'string' ? req.query.orderNo.trim() : '';
    const phoneRaw = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';

    if (!orderNo || !phoneRaw) {
      throw new AppError(
        400,
        'TRACKING_PARAMS_REQUIRED',
        'Both Order Number and Mobile Number are required to track an order.'
      );
    }

    const phone = validateAndNormalizeBdPhone(phoneRaw);
    if (!phone.valid) {
      throw new AppError(400, 'INVALID_PHONE', 'Enter a valid 11-digit Bangladesh mobile number.');
    }

    const order = await getOrderByIdOrNo(orderNo);
    if (!order || order.phone !== phone.local) {
      throw new AppError(
        404,
        'ORDER_NOT_FOUND',
        'No matching order was found for that Order Number and Mobile Number.'
      );
    }

    res.json(ok({ order: toPublicOrderTracking(order) }));
  })
);

const contactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(10).max(20),
  email: z.string().trim().email().or(z.literal('')).optional().default(''),
  subject: z.string().trim().min(2).max(140),
  message: z.string().trim().min(5).max(1500),
  website: z.string().optional(),
});

checkoutRouter.post(
  '/contact',
  rateLimit({ keyPrefix: 'contact', maxRequests: 8, windowSeconds: 600 }),
  rejectHoneypot,
  validateBody(contactSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof contactSchema>;
    const db = getDb();
    const id = `inq-${crypto.randomUUID()}`;
    await db.insert(contactInquiries).values({
      id,
      name: body.name,
      phone: body.phone,
      email: body.email,
      subject: body.subject,
      message: body.message,
    });
    res.status(201).json(ok({ id, received: true }));
  })
);
