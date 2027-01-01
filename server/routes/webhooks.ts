import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { getEnv } from '../config/env';
import { getDb } from '../db/client';
import { courierShipments, idempotencyKeys, orders } from '../db/schema';
import { HttpError } from '../middleware/errorHandler';
import {
  mapPathaoEventToOrderStatus,
  mapSteadfastStatusToOrderStatus,
  timingSafeEqualStr,
} from '../services/couriers';
import { updateOrderStatusTransactional as updateOrderStatus } from '../services/orders';

const router = Router();

/**
 * Steadfast Packzy Webhook
 * Official spec: Authorization: Bearer <STEADFAST_WEBHOOK_TOKEN>
 * Must return HTTP 200 { status: "success", message: "Webhook received successfully." }
 */
router.post(['/webhooks/steadfast', '/webhooks/courier/steadfast'], async (req, res, next) => {
  try {
    const env = getEnv();
    if (!env.STEADFAST_WEBHOOK_TOKEN) {
      throw new HttpError(
        503,
        'WEBHOOK_NOT_CONFIGURED',
        'STEADFAST_WEBHOOK_TOKEN is not configured on this server.'
      );
    }

    const authHeader = req.headers.authorization ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer || !timingSafeEqualStr(bearer, env.STEADFAST_WEBHOOK_TOKEN)) {
      throw new HttpError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid Steadfast webhook bearer token.');
    }

    const payload = (req.body ?? {}) as {
      notification_type?: string;
      consignment_id?: number | string;
      invoice?: string;
      status?: string;
      cod_amount?: number;
      delivery_charge?: number;
      tracking_message?: string;
      updated_at?: string;
    };

    const consignmentId = payload.consignment_id ? String(payload.consignment_id) : '';
    const invoice = payload.invoice ? String(payload.invoice) : '';
    const rawStatus = String(payload.status ?? '');
    const eventKey = `wh:steadfast:${consignmentId || invoice}:${rawStatus}:${payload.updated_at ?? ''}`;

    const db = getDb();
    const existingEvent = await db
      .select({ key: idempotencyKeys.key })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, eventKey))
      .limit(1);

    if (existingEvent.length > 0) {
      res.status(200).json({ status: 'success', message: 'Webhook received successfully.' });
      return;
    }

    // Locate order by consignment_id or invoice (orderNo)
    let orderId: string | null = null;
    if (consignmentId) {
      const [shipment] = await db
        .select({ orderId: courierShipments.orderId })
        .from(courierShipments)
        .where(eq(courierShipments.consignmentId, consignmentId))
        .limit(1);
      if (shipment) orderId = shipment.orderId;
    }
    if (!orderId && invoice) {
      const [order] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.orderNo, invoice))
        .limit(1);
      if (order) orderId = order.id;
    }

    if (orderId) {
      await db
        .update(courierShipments)
        .set({
          courierStatusRaw: rawStatus || 'updated',
          rawResponse: payload as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .where(eq(courierShipments.orderId, orderId));

      const mapped = mapSteadfastStatusToOrderStatus(rawStatus);
      if (mapped) {
        // updateOrderStatus triggers idempotent auto-restock when transitioning to 'returned'
        await updateOrderStatus({
          orderId,
          status: mapped,
          actor: 'webhook:steadfast',
        });
      }
    }

    await db
      .insert(idempotencyKeys)
      .values({
        key: eventKey,
        scope: 'webhook_steadfast',
        resourceId: orderId ?? consignmentId ?? invoice ?? eventKey,
        responseBody: { ok: true, orderId, rawStatus },
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      })
      .onConflictDoNothing();

    res.status(200).json({ status: 'success', message: 'Webhook received successfully.' });
  } catch (err) {
    next(err);
  }
});

/**
 * Pathao Hermes Webhook
 * Official spec:
 * - Verifies `X-Pathao-Signature` against PATHAO_WEBHOOK_SECRET
 * - Echoes `X-Pathao-Merchant-Webhook-Integration-Secret` response header
 * - Returns HTTP 202 for `event: "webhook_integration"` handshake, HTTP 200 for order events
 */
router.post(['/webhooks/pathao', '/webhooks/courier/pathao'], async (req, res, next) => {
  try {
    const env = getEnv();
    if (!env.PATHAO_WEBHOOK_SECRET) {
      throw new HttpError(
        503,
        'WEBHOOK_NOT_CONFIGURED',
        'PATHAO_WEBHOOK_SECRET is not configured on this server.'
      );
    }

    const signature = String(req.headers['x-pathao-signature'] ?? '').trim();
    if (!signature || !timingSafeEqualStr(signature, env.PATHAO_WEBHOOK_SECRET)) {
      throw new HttpError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid X-Pathao-Signature header.');
    }

    // Required Pathao verification response header
    res.setHeader('X-Pathao-Merchant-Webhook-Integration-Secret', env.PATHAO_WEBHOOK_SECRET);

    const payload = (req.body ?? {}) as {
      event?: string;
      consignment_id?: string;
      merchant_order_id?: string;
      updated_at?: string;
      collected_amount?: number;
      delivery_fee?: number;
    };

    const eventName = String(payload.event ?? '');
    if (eventName === 'webhook_integration') {
      res.status(202).json({ status: 'accepted', event: 'webhook_integration' });
      return;
    }

    const consignmentId = payload.consignment_id ? String(payload.consignment_id) : '';
    const merchantOrderId = payload.merchant_order_id ? String(payload.merchant_order_id) : '';
    const eventKey = `wh:pathao:${consignmentId || merchantOrderId}:${eventName}:${payload.updated_at ?? ''}`;

    const db = getDb();
    const existingEvent = await db
      .select({ key: idempotencyKeys.key })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, eventKey))
      .limit(1);

    if (existingEvent.length > 0) {
      res.status(200).json({ status: 'success', duplicate: true });
      return;
    }

    let orderId: string | null = null;
    if (consignmentId) {
      const [shipment] = await db
        .select({ orderId: courierShipments.orderId })
        .from(courierShipments)
        .where(eq(courierShipments.consignmentId, consignmentId))
        .limit(1);
      if (shipment) orderId = shipment.orderId;
    }
    if (!orderId && merchantOrderId) {
      const [order] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.orderNo, merchantOrderId))
        .limit(1);
      if (order) orderId = order.id;
    }

    if (orderId) {
      await db
        .update(courierShipments)
        .set({
          courierStatusRaw: eventName || 'updated',
          rawResponse: payload as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .where(eq(courierShipments.orderId, orderId));

      const mapped = mapPathaoEventToOrderStatus(eventName);
      if (mapped) {
        await updateOrderStatus({
          orderId,
          status: mapped,
          actor: 'webhook:pathao',
        });
      }
    }

    await db
      .insert(idempotencyKeys)
      .values({
        key: eventKey,
        scope: 'webhook_pathao',
        resourceId: orderId ?? consignmentId ?? merchantOrderId ?? eventKey,
        responseBody: { ok: true, orderId, eventName },
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      })
      .onConflictDoNothing();

    res.status(200).json({ status: 'success', orderId });
  } catch (err) {
    next(err);
  }
});

export default router;
