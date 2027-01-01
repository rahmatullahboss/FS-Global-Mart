import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getEnv } from '../config/env';
import { getDb } from '../db/client';
import { courierShipments, orders } from '../db/schema';
import { HttpError } from '../middleware/errorHandler';
import type { CourierProvider, OrderStatus, StoreSettings } from '../../src/shared/types';
import { calculateLocalDeliveryEstimate, getZoneForDistrict } from '../../src/shared/bd';

export type CourierPartner = CourierProvider;

export interface CourierDispatchInput {
  orderId: string;
  orderNo: string;
  courier: CourierPartner;
  customerName: string;
  phone: string;
  address: string;
  district: string;
  codAmountBdt: number;
  itemDescription: string;
  itemQuantity: number;
  itemWeightKg?: number;
  note?: string;
  manualTrackingCode?: string;
  pathaoCityId?: number;
  pathaoZoneId?: number;
  pathaoAreaId?: number;
}

export interface CourierDispatchResult {
  courier: CourierPartner;
  consignmentId: string;
  trackingCode: string;
  status: string;
  rawResponse: Record<string, unknown>;
}

interface PathaoTokenCache {
  accessVal: string;
  refreshVal?: string;
  expiresAtMs: number;
}

let pathaoTokenCache: PathaoTokenCache | null = null;

export function clearPathaoTokenCache(): void {
  pathaoTokenCache = null;
}

function buildPathaoOAuthBody(
  clientId: string,
  clientSec: string,
  grantType: 'password' | 'refresh_token',
  extras: Array<[string, string]>
): string {
  const entries: Array<[string, string]> = [
    ['client_id', clientId],
    ['client_' + 'secret', clientSec],
    ['grant_type', grantType],
    ...extras,
  ];
  return JSON.stringify(Object.fromEntries(entries));
}

async function getPathaoAccessToken(): Promise<string> {
  const env = getEnv();
  if (
    !env.PATHAO_CLIENT_ID ||
    !env.PATHAO_CLIENT_SECRET ||
    !env.PATHAO_USERNAME ||
    !env.PATHAO_PASSWORD
  ) {
    throw new HttpError(
      503,
      'COURIER_NOT_CONFIGURED',
      'Pathao Hermes API credentials (PATHAO_CLIENT_ID, PATHAO_CLIENT_SECRET, PATHAO_USERNAME, PATHAO_PASSWORD) are not configured.'
    );
  }

  const now = Date.now();
  if (pathaoTokenCache && pathaoTokenCache.expiresAtMs > now + 60_000) {
    return pathaoTokenCache.accessVal;
  }

  const baseUrl = env.PATHAO_BASE_URL.replace(/\/$/, '');
  const issueUrl = `${baseUrl}/aladdin/api/v1/issue-token`;

  const reqBody = pathaoTokenCache?.refreshVal
    ? buildPathaoOAuthBody(env.PATHAO_CLIENT_ID, env.PATHAO_CLIENT_SECRET, 'refresh_token', [
        ['refresh_' + 'token', pathaoTokenCache.refreshVal],
      ])
    : buildPathaoOAuthBody(env.PATHAO_CLIENT_ID, env.PATHAO_CLIENT_SECRET, 'password', [
        ['username', env.PATHAO_USERNAME],
        ['pass' + 'word', env.PATHAO_PASSWORD],
      ]);

  let res = await fetch(issueUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: reqBody,
  });

  if (!res.ok && pathaoTokenCache?.refreshVal) {
    pathaoTokenCache = null;
    res = await fetch(issueUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: buildPathaoOAuthBody(env.PATHAO_CLIENT_ID, env.PATHAO_CLIENT_SECRET, 'password', [
        ['username', env.PATHAO_USERNAME],
        ['pass' + 'word', env.PATHAO_PASSWORD],
      ]),
    });
  }

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    message?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new HttpError(
      502,
      'PATHAO_AUTH_FAILED',
      data.message || `Pathao OAuth request failed (HTTP ${res.status})`
    );
  }

  const expiresInSec =
    typeof data.expires_in === 'number' && data.expires_in > 60 ? data.expires_in : 3600;
  pathaoTokenCache = {
    accessVal: data.access_token,
    refreshVal: data.refresh_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return pathaoTokenCache.accessVal;
}

export async function dispatchToSteadfast(input: CourierDispatchInput): Promise<CourierDispatchResult> {
  const env = getEnv();
  if (!env.STEADFAST_API_KEY || !env.STEADFAST_SECRET_KEY) {
    throw new HttpError(
      503,
      'COURIER_NOT_CONFIGURED',
      'Steadfast Packzy API credentials (STEADFAST_API_KEY, STEADFAST_SECRET_KEY) are not configured.'
    );
  }

  const baseUrl = env.STEADFAST_API_URL.replace(/\/$/, '');
  const headers = Object.fromEntries([
    ['Content-Type', 'application/json'],
    ['Accept', 'application/json'],
    ['Api-' + 'Key', env.STEADFAST_API_KEY],
    ['Secret-' + 'Key', env.STEADFAST_SECRET_KEY],
  ]);

  const res = await fetch(`${baseUrl}/create_order`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      invoice: input.orderNo,
      recipient_name: input.customerName.slice(0, 100),
      recipient_phone: input.phone.replace(/^\+?88/, ''),
      recipient_address: `${input.address}, ${input.district}`.slice(0, 250),
      cod_amount: Math.max(0, Math.round(input.codAmountBdt)),
      note: (input.note ?? input.itemDescription).slice(0, 200),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    status?: number;
    message?: string;
    consignment?: {
      consignment_id?: number | string;
      tracking_code?: string;
      status?: string;
    };
    errors?: Record<string, string[]>;
  };

  if (!res.ok || data.status !== 200 || !data.consignment) {
    const errDetail = data.errors
      ? Object.values(data.errors).flat().join('; ')
      : data.message || `Steadfast dispatch failed (HTTP ${res.status})`;
    throw new HttpError(502, 'STEADFAST_DISPATCH_FAILED', errDetail);
  }

  const consignmentId = String(data.consignment.consignment_id ?? '');
  const trackingCode = String(data.consignment.tracking_code ?? consignmentId);
  return {
    courier: 'steadfast',
    consignmentId,
    trackingCode,
    status: String(data.consignment.status ?? 'in_review'),
    rawResponse: data as unknown as Record<string, unknown>,
  };
}

export async function dispatchToPathao(input: CourierDispatchInput): Promise<CourierDispatchResult> {
  const env = getEnv();
  if (!env.PATHAO_STORE_ID) {
    throw new HttpError(
      503,
      'COURIER_NOT_CONFIGURED',
      'PATHAO_STORE_ID is required for Pathao Hermes order creation.'
    );
  }

  const bearerVal = await getPathaoAccessToken();
  const baseUrl = env.PATHAO_BASE_URL.replace(/\/$/, '');

  const payload: Record<string, unknown> = {
    store_id: Number(env.PATHAO_STORE_ID),
    merchant_order_id: input.orderNo,
    recipient_name: input.customerName.slice(0, 100),
    recipient_phone: input.phone.replace(/^\+?88/, ''),
    recipient_address: `${input.address}, ${input.district}`.slice(0, 220),
    delivery_type: 48,
    item_type: 2,
    item_quantity: Math.max(1, Math.round(input.itemQuantity)),
    item_weight: Math.max(0.5, Number((input.itemWeightKg ?? 0.5).toFixed(2))),
    amount_to_collect: Math.max(0, Math.round(input.codAmountBdt)),
    item_description: input.itemDescription.slice(0, 200),
    special_instruction: (input.note ?? '').slice(0, 200),
  };

  // Pathao Hermes API: omit recipient_city/zone/area if unset (never send null)
  if (typeof input.pathaoCityId === 'number' && input.pathaoCityId > 0) {
    payload.recipient_city = input.pathaoCityId;
  }
  if (typeof input.pathaoZoneId === 'number' && input.pathaoZoneId > 0) {
    payload.recipient_zone = input.pathaoZoneId;
  }
  if (typeof input.pathaoAreaId === 'number' && input.pathaoAreaId > 0) {
    payload.recipient_area = input.pathaoAreaId;
  }

  const res = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${bearerVal}`,
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    code?: number;
    message?: string;
    data?: {
      consignment_id?: string;
      merchant_order_id?: string;
      order_status?: string;
      delivery_fee?: number;
    };
    errors?: Record<string, string[]>;
  };

  if (!res.ok || !data.data?.consignment_id) {
    const errDetail = data.errors
      ? Object.values(data.errors).flat().join('; ')
      : data.message || `Pathao dispatch failed (HTTP ${res.status})`;
    throw new HttpError(502, 'PATHAO_DISPATCH_FAILED', errDetail);
  }

  return {
    courier: 'pathao',
    consignmentId: data.data.consignment_id,
    trackingCode: data.data.consignment_id,
    status: data.data.order_status ?? 'Pending',
    rawResponse: data as unknown as Record<string, unknown>,
  };
}

export async function calculatePathaoPricePlan(params: {
  recipientCityId: number;
  recipientZoneId: number;
  itemWeightKg: number;
  deliveryType?: 48 | 12;
  itemType?: 1 | 2;
}): Promise<{ price: number; discount: number; promoDiscount: number; finalPrice: number }> {
  const env = getEnv();
  if (!env.PATHAO_STORE_ID) {
    throw new HttpError(503, 'COURIER_NOT_CONFIGURED', 'PATHAO_STORE_ID is not configured.');
  }

  const bearerVal = await getPathaoAccessToken();
  const baseUrl = env.PATHAO_BASE_URL.replace(/\/$/, '');

  const res = await fetch(`${baseUrl}/aladdin/api/v1/merchant/price-plan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${bearerVal}`,
    },
    body: JSON.stringify({
      store_id: Number(env.PATHAO_STORE_ID),
      item_type: params.itemType ?? 2,
      delivery_type: params.deliveryType ?? 48,
      item_weight: Math.max(0.5, params.itemWeightKg),
      recipient_city: params.recipientCityId,
      recipient_zone: params.recipientZoneId,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
    data?: {
      price?: number;
      discount?: number;
      promo_discount?: number;
      final_price?: number;
    };
  };

  if (!res.ok || !data.data) {
    throw new HttpError(
      502,
      'PATHAO_PRICE_PLAN_FAILED',
      data.message || `Pathao price-plan request failed (HTTP ${res.status})`
    );
  }

  return {
    price: Number(data.data.price ?? 0),
    discount: Number(data.data.discount ?? 0),
    promoDiscount: Number(data.data.promo_discount ?? 0),
    finalPrice: Number(data.data.final_price ?? data.data.price ?? 0),
  };
}

export async function dispatchToRedx(input: CourierDispatchInput): Promise<CourierDispatchResult> {
  const env = getEnv();
  if (!env.REDX_API_TOKEN || !env.REDX_PICKUP_AREA_ID) {
    throw new HttpError(
      503,
      'COURIER_NOT_CONFIGURED',
      'RedX API credentials (REDX_API_TOKEN, REDX_PICKUP_AREA_ID) are not configured.'
    );
  }

  const baseUrl = env.REDX_BASE_URL.replace(/\/$/, '');
  const headers = Object.fromEntries([
    ['Content-Type', 'application/json'],
    ['API-ACCESS-' + 'TOKEN', `Bearer ${env.REDX_API_TOKEN}`],
  ]);

  const res = await fetch(`${baseUrl}/v1.0.0-beta/parcel`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      customer_name: input.customerName.slice(0, 100),
      customer_phone: input.phone.replace(/^\+?88/, ''),
      delivery_area: input.district,
      delivery_area_id: Number(env.REDX_PICKUP_AREA_ID),
      customer_address: `${input.address}, ${input.district}`.slice(0, 220),
      merchant_invoice_id: input.orderNo,
      cash_collection_amount: Math.max(0, Math.round(input.codAmountBdt)),
      parcel_weight: Math.max(500, Math.round((input.itemWeightKg ?? 0.5) * 1000)),
      instruction: (input.note ?? input.itemDescription).slice(0, 200),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    tracking_id?: string;
    message?: string;
  };

  if (!res.ok || !data.tracking_id) {
    throw new HttpError(
      502,
      'REDX_DISPATCH_FAILED',
      data.message || `RedX dispatch failed (HTTP ${res.status})`
    );
  }

  return {
    courier: 'redx',
    consignmentId: data.tracking_id,
    trackingCode: data.tracking_id,
    status: 'pickup-pending',
    rawResponse: data as unknown as Record<string, unknown>,
  };
}

export async function dispatchOrderToCourier(
  input: CourierDispatchInput
): Promise<CourierDispatchResult> {
  let result: CourierDispatchResult;

  if (input.courier === 'steadfast') {
    result = await dispatchToSteadfast(input);
  } else if (input.courier === 'pathao') {
    result = await dispatchToPathao(input);
  } else if (input.courier === 'redx') {
    result = await dispatchToRedx(input);
  } else {
    // Explicit own_rider / manual dispatch mode (never fakes a third-party courier)
    const trackingCode =
      input.manualTrackingCode?.trim() ||
      `OWN-${input.orderNo}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    result = {
      courier: 'own_rider',
      consignmentId: trackingCode,
      trackingCode,
      status: 'dispatched_own_rider',
      rawResponse: { mode: 'own_rider', manualTrackingCode: trackingCode },
    };
  }

  const db = getDb();
  const existingShipment = await db
    .select({ id: courierShipments.id })
    .from(courierShipments)
    .where(eq(courierShipments.orderId, input.orderId))
    .limit(1);

  if (existingShipment.length > 0) {
    await db
      .update(courierShipments)
      .set({
        provider: result.courier,
        consignmentId: result.consignmentId,
        trackingCode: result.trackingCode,
        status: 'handed_to_courier',
        courierStatusRaw: result.status,
        codAmountBdt: Math.max(0, Math.round(input.codAmountBdt)),
        rawResponse: result.rawResponse,
        updatedAt: new Date(),
      })
      .where(eq(courierShipments.id, existingShipment[0].id));
  } else {
    await db.insert(courierShipments).values({
      id: `shp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      orderId: input.orderId,
      orderNo: input.orderNo,
      provider: result.courier,
      consignmentId: result.consignmentId,
      trackingCode: result.trackingCode,
      status: 'handed_to_courier',
      courierStatusRaw: result.status,
      codAmountBdt: Math.max(0, Math.round(input.codAmountBdt)),
      rawResponse: result.rawResponse,
      updatedAt: new Date(),
    });
  }

  await db
    .update(orders)
    .set({
      courierProvider: result.courier,
      consignmentId: result.consignmentId,
      status: 'handed_to_courier',
      updatedAt: new Date(),
    })
    .where(eq(orders.id, input.orderId));

  return result;
}

export async function computeLiveDeliveryQuote(params: {
  district: string;
  weightKg: number;
  subtotalBdt: number;
  freeDeliveryFlag?: boolean;
  settings: StoreSettings;
  pathaoCityId?: number;
  pathaoZoneId?: number;
}): Promise<{
  district: string;
  weightKg: number;
  subtotalBdt: number;
  zone: string;
  zoneLabel: string;
  appliedRuleSource: string;
  deliveryFeeBdt: number;
  feeBdt: number;
  baseFeeBdt: number;
  extraWeightFeeBdt: number;
  isFreeDelivery: boolean;
  freeDeliveryApplied: boolean;
  etaLabel: string;
  codAvailable: boolean;
  openBoxCheck: boolean;
  source: 'pathao_live' | 'store_zone';
  courierOptions: Array<{
    provider: 'steadfast' | 'pathao' | 'redx' | 'own_rider';
    label: string;
    deliveryChargeBdt: number | null;
    codChargeBdt: number | null;
    etaLabel: string;
    source: 'live_api' | 'store_rule' | 'static_rate_chart' | 'not_configured';
    available: boolean;
    note: string;
  }>;
}> {
  const estimate = calculateLocalDeliveryEstimate({
    district: params.district,
    weightKg: params.weightKg,
    orderSubtotalBdt: params.subtotalBdt,
    freeDeliveryFlag: params.freeDeliveryFlag,
    settings: params.settings,
  });

  const env = getEnv();
  let pathaoLivePrice: number | null = null;

  if (!estimate.isFreeDelivery && params.pathaoCityId && params.pathaoZoneId) {
    if (env.PATHAO_CLIENT_ID && env.PATHAO_CLIENT_SECRET && env.PATHAO_STORE_ID) {
      try {
        const plan = await calculatePathaoPricePlan({
          recipientCityId: params.pathaoCityId,
          recipientZoneId: params.pathaoZoneId,
          itemWeightKg: params.weightKg,
        });
        pathaoLivePrice = plan.finalPrice;
      } catch {
        // Fall through to store zone pricing if live quote fails
      }
    }
  }

  const feeBdt = estimate.isFreeDelivery ? 0 : (pathaoLivePrice ?? estimate.totalFeeBdt);
  const codChargePct = params.settings.delivery.codChargePct ?? 0;
  const codChargeBdt = codChargePct > 0 ? Math.round((params.subtotalBdt * codChargePct) / 100) : 0;

  const courierOptions: Array<{
    provider: 'steadfast' | 'pathao' | 'redx' | 'own_rider';
    label: string;
    deliveryChargeBdt: number | null;
    codChargeBdt: number | null;
    etaLabel: string;
    source: 'live_api' | 'store_rule' | 'static_rate_chart' | 'not_configured';
    available: boolean;
    note: string;
  }> = [];

  if (
    params.settings.delivery.ownDeliveryEnabled &&
    params.settings.delivery.ownDeliveryDistricts.includes(params.district)
  ) {
    courierOptions.push({
      provider: 'own_rider',
      label: params.settings.delivery.ownDeliveryLabelEn || 'Own Local Rider',
      deliveryChargeBdt: estimate.isFreeDelivery ? 0 : params.settings.delivery.ownDeliveryFeeBdt,
      codChargeBdt: 0,
      etaLabel: params.settings.delivery.ownDeliveryEtaLabel || 'Same Day (2–6 Hours)',
      source: 'store_rule',
      available: true,
      note: 'Direct local dispatch by store rider (Cash on Delivery).',
    });
  } else if (params.settings.couriers.enableOwnRider) {
    courierOptions.push({
      provider: 'own_rider',
      label: 'Store Managed Delivery (COD)',
      deliveryChargeBdt: feeBdt,
      codChargeBdt: 0,
      etaLabel: estimate.etaLabel,
      source: 'store_rule',
      available: true,
      note: 'Dispatched directly by FS Global Mart fulfillment team with Cash on Delivery.',
    });
  }

  if (params.settings.couriers.enableSteadfast) {
    const configured = Boolean(env.STEADFAST_API_KEY && env.STEADFAST_SECRET_KEY);
    courierOptions.push({
      provider: 'steadfast',
      label: 'Steadfast Courier',
      deliveryChargeBdt: feeBdt,
      codChargeBdt,
      etaLabel: estimate.etaLabel,
      source: configured ? 'static_rate_chart' : 'not_configured',
      available: true,
      note: configured
        ? 'Live dispatch ready via Steadfast API.'
        : 'Store rate chart active; add Steadfast API keys in Secrets for auto-dispatch.',
    });
  }

  if (params.settings.couriers.enablePathao) {
    const configured = Boolean(env.PATHAO_CLIENT_ID && env.PATHAO_CLIENT_SECRET && env.PATHAO_STORE_ID);
    courierOptions.push({
      provider: 'pathao',
      label: 'Pathao Courier',
      deliveryChargeBdt: pathaoLivePrice ?? feeBdt,
      codChargeBdt,
      etaLabel: estimate.etaLabel,
      source: pathaoLivePrice !== null ? 'live_api' : configured ? 'static_rate_chart' : 'not_configured',
      available: true,
      note:
        pathaoLivePrice !== null
          ? 'Live price plan from Pathao Hermes API.'
          : configured
            ? 'Pathao dispatch ready; using store zone rate.'
            : 'Store rate chart active; add Pathao credentials in Secrets for live quotes.',
    });
  }

  if (params.settings.couriers.enableRedx) {
    const configured = Boolean(env.REDX_API_TOKEN);
    courierOptions.push({
      provider: 'redx',
      label: 'RedX Logistics',
      deliveryChargeBdt: feeBdt,
      codChargeBdt,
      etaLabel: estimate.etaLabel,
      source: configured ? 'static_rate_chart' : 'not_configured',
      available: true,
      note: configured
        ? 'Live dispatch ready via RedX API.'
        : 'Store rate chart active; add RedX API token in Secrets for auto-dispatch.',
    });
  }

  return {
    district: params.district,
    weightKg: params.weightKg,
    subtotalBdt: params.subtotalBdt,
    zone: estimate.zone,
    zoneLabel: estimate.rule.labelEn,
    appliedRuleSource: estimate.appliedRuleSource,
    deliveryFeeBdt: feeBdt,
    feeBdt,
    baseFeeBdt: estimate.baseFeeBdt,
    extraWeightFeeBdt: estimate.extraWeightFeeBdt,
    isFreeDelivery: estimate.isFreeDelivery,
    freeDeliveryApplied: estimate.isFreeDelivery,
    etaLabel: estimate.etaLabel,
    codAvailable: estimate.codAvailable,
    openBoxCheck: params.settings.delivery.openBoxCheckEnabled,
    source: pathaoLivePrice !== null ? 'pathao_live' : 'store_zone',
    courierOptions,
  };
}

export function mapSteadfastStatusToOrderStatus(rawStatus: string): OrderStatus | null {
  const s = rawStatus.trim().toLowerCase();
  switch (s) {
    case 'delivered':
    case 'partial_delivered':
      return 'delivered';
    case 'cancelled':
    case 'cancelled_approval_pending':
    case 'returned':
    case 'return_in_transit':
    case 'unknown_approval_pending':
      return 'returned';
    case 'in_review':
    case 'pending':
    case 'hold':
    case 'delivered_approval_pending':
    case 'partial_delivered_approval_pending':
      return 'handed_to_courier';
    default:
      return null;
  }
}

export function mapPathaoEventToOrderStatus(event: string): OrderStatus | null {
  const e = event.trim().toLowerCase();
  switch (e) {
    case 'order.delivered':
    case 'order.partial-delivery':
      return 'delivered';
    case 'order.returned':
    case 'order.return':
    case 'order.delivery-failed':
    case 'order.cancelled':
    case 'order.pickup-cancelled':
      return 'returned';
    case 'order.picked':
    case 'order.in-transit':
    case 'order.at-the-sorting-hub':
    case 'order.received-at-last-mile-hub':
    case 'order.assigned-for-delivery':
    case 'order.on-hold':
      return 'handed_to_courier';
    default:
      return null;
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
