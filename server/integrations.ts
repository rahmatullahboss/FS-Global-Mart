import type {
  CourierProvider,
  CourierQuoteOption,
  DeliveryQuoteResult,
  IntegrationReadiness,
  PaymentMethod,
  SecretStatusItem,
  StoreSettings,
} from '../src/shared/types';
import { resolveDeliveryRate } from '../src/shared/settings';

export function getIntegrationReadiness(): IntegrationReadiness {
  return {
    smsConfigured: Boolean(process.env.SMS_API_KEY?.trim() && process.env.SMS_SENDER_ID?.trim()),
    bkashConfigured: Boolean(process.env.BKASH_APP_KEY?.trim() && process.env.BKASH_APP_SECRET?.trim()),
    nagadConfigured: Boolean(process.env.NAGAD_MERCHANT_ID?.trim() && process.env.NAGAD_PRIVATE_KEY?.trim()),
    sslcommerzConfigured: Boolean(
      process.env.SSLCOMMERZ_STORE_ID?.trim() && process.env.SSLCOMMERZ_STORE_PASSWD?.trim()
    ),
    steadfastConfigured: Boolean(
      process.env.STEADFAST_API_KEY?.trim() && process.env.STEADFAST_SECRET_KEY?.trim()
    ),
    pathaoConfigured: Boolean(
      process.env.PATHAO_CLIENT_ID?.trim() && process.env.PATHAO_CLIENT_SECRET?.trim()
    ),
    redxConfigured: Boolean(process.env.REDX_API_TOKEN?.trim()),
  };
}

export function getSecretStatusChecklist(): SecretStatusItem[] {
  const has = (key: string) => Boolean(process.env[key]?.trim());
  return [
    { group: 'Core Security', envKey: 'ADMIN_PASSCODE', configured: has('ADMIN_PASSCODE'), purpose: 'Optional env override for admin sign-in passcode' },
    { group: 'Core Security', envKey: 'SESSION_SECRET', configured: has('SESSION_SECRET'), purpose: 'Server signing secret for production deployments' },
    { group: 'Database', envKey: 'DATABASE_URL', configured: has('DATABASE_URL'), purpose: 'PostgreSQL connection URL (Cloud SQL / VPS / Hyperdrive)' },
    { group: 'SMS OTP', envKey: 'SMS_API_KEY', configured: has('SMS_API_KEY'), purpose: 'BD SMS gateway API key (BulkSMSBD / SSL Wireless / Greenweb)' },
    { group: 'SMS OTP', envKey: 'SMS_SENDER_ID', configured: has('SMS_SENDER_ID'), purpose: 'Approved sender ID for customer OTP & order alerts' },
    { group: 'Payments', envKey: 'BKASH_APP_KEY', configured: has('BKASH_APP_KEY'), purpose: 'bKash Tokenized Checkout app key' },
    { group: 'Payments', envKey: 'BKASH_APP_SECRET', configured: has('BKASH_APP_SECRET'), purpose: 'bKash Tokenized Checkout app secret' },
    { group: 'Payments', envKey: 'NAGAD_MERCHANT_ID', configured: has('NAGAD_MERCHANT_ID'), purpose: 'Nagad merchant ID' },
    { group: 'Payments', envKey: 'NAGAD_PRIVATE_KEY', configured: has('NAGAD_PRIVATE_KEY'), purpose: 'Nagad merchant signing key' },
    { group: 'Payments', envKey: 'SSLCOMMERZ_STORE_ID', configured: has('SSLCOMMERZ_STORE_ID'), purpose: 'SSLCommerz store ID' },
    { group: 'Payments', envKey: 'SSLCOMMERZ_STORE_PASSWD', configured: has('SSLCOMMERZ_STORE_PASSWD'), purpose: 'SSLCommerz store password' },
    { group: 'Couriers', envKey: 'STEADFAST_API_KEY', configured: has('STEADFAST_API_KEY'), purpose: 'Steadfast Packzy API key (/create_order, /get_balance)' },
    { group: 'Couriers', envKey: 'STEADFAST_SECRET_KEY', configured: has('STEADFAST_SECRET_KEY'), purpose: 'Steadfast Packzy secret key' },
    { group: 'Couriers', envKey: 'PATHAO_CLIENT_ID', configured: has('PATHAO_CLIENT_ID'), purpose: 'Pathao OAuth client ID (enables live /price-plan quotes)' },
    { group: 'Couriers', envKey: 'PATHAO_CLIENT_SECRET', configured: has('PATHAO_CLIENT_SECRET'), purpose: 'Pathao OAuth client secret' },
    { group: 'Couriers', envKey: 'PATHAO_ACCESS_TOKEN', configured: has('PATHAO_ACCESS_TOKEN'), purpose: 'Pathao bearer token for live /merchant/price-plan calls' },
    { group: 'Couriers', envKey: 'REDX_API_TOKEN', configured: has('REDX_API_TOKEN'), purpose: 'RedX Open API JWT token (enables live /charge_calculator)' },
  ];
}

export async function dispatchSmsOtp(phoneE164: string, code: string): Promise<{
  sent: boolean;
  provider: string;
  message: string;
}> {
  const provider = (process.env.SMS_PROVIDER ?? '').trim().toLowerCase();
  const apiKey = process.env.SMS_API_KEY?.trim();
  const senderId = process.env.SMS_SENDER_ID?.trim();

  if (!apiKey || !senderId) {
    return {
      sent: false,
      provider: 'unconfigured',
      message: 'SMS gateway is not configured. Set SMS_API_KEY and SMS_SENDER_ID in Settings -> Secrets to send live OTPs.',
    };
  }

  return {
    sent: false,
    provider: provider || 'custom_bd_sms',
    message: `SMS adapter placeholder for ${phoneE164.slice(-4)} (code length ${code.length}). Connect your live provider endpoint before enabling customer OTP sign-in.`,
  };
}

export function resolveInitialPaymentState(method: PaymentMethod): {
  paymentStatus: 'unpaid' | 'pending_verification';
  gatewayNote?: string;
} {
  if (method === 'cod') {
    return { paymentStatus: 'unpaid' };
  }
  if (method === 'partial_cod') {
    return {
      paymentStatus: 'pending_verification',
      gatewayNote: 'Delivery fee advance required via bKash/Nagad before courier dispatch.',
    };
  }

  const readiness = getIntegrationReadiness();
  const configured =
    (method === 'bkash' && readiness.bkashConfigured) ||
    (method === 'nagad' && readiness.nagadConfigured) ||
    (method === 'sslcommerz' && readiness.sslcommerzConfigured);

  return {
    paymentStatus: 'pending_verification',
    gatewayNote: configured
      ? `Awaiting verified ${method.toUpperCase()} server callback/IPN confirmation.`
      : `${method.toUpperCase()} gateway keys are not configured yet. Order saved as Pending Verification until payment is confirmed manually or API keys are added.`,
  };
}

export function isCourierConfigured(provider: CourierProvider): boolean {
  if (provider === 'own_rider') return true;
  const r = getIntegrationReadiness();
  if (provider === 'steadfast') return r.steadfastConfigured;
  if (provider === 'pathao') return r.pathaoConfigured;
  return r.redxConfigured;
}

/**
 * Fetches live courier delivery charge quotes when supported by the provider's official API
 * and when credentials are configured in server environment secrets.
 * - Pathao Hermes API: POST /aladdin/api/v1/merchant/price-plan
 * - RedX Open API: GET /v1.0.0-beta/charge/charge_calculator
 * - Steadfast Packzy V1: No public pre-order quote API; uses configured store zone rates.
 */
async function fetchRedxLiveQuote(params: {
  pickupAreaId?: string;
  deliveryAreaId?: string;
  weightGrams: number;
  cashCollectionAmount: number;
}): Promise<{ deliveryCharge: number; codCharge: number } | null> {
  const token = process.env.REDX_API_TOKEN?.trim();
  if (!token || !params.pickupAreaId || !params.deliveryAreaId) return null;
  const baseUrl = process.env.REDX_BASE_URL?.trim() || 'https://openapi.redx.com.bd/v1.0.0-beta';
  const url =
    `${baseUrl}/charge/charge_calculator?delivery_area_id=${encodeURIComponent(params.deliveryAreaId)}` +
    `&pickup_area_id=${encodeURIComponent(params.pickupAreaId)}` +
    `&cash_collection_amount=${Math.round(params.cashCollectionAmount)}` +
    `&weight=${Math.max(100, Math.round(params.weightGrams))}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      headers: { 'API-ACCESS-TOKEN': `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { deliveryCharge?: number; codCharge?: number };
    if (typeof json.deliveryCharge === 'number') {
      return {
        deliveryCharge: Math.round(json.deliveryCharge),
        codCharge: typeof json.codCharge === 'number' ? Math.round(json.codCharge) : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchPathaoLiveQuote(params: {
  storeId?: string;
  recipientCityId?: string;
  recipientZoneId?: string;
  weightKg: number;
}): Promise<{ price: number; codPct: number } | null> {
  const accessToken = process.env.PATHAO_ACCESS_TOKEN?.trim();
  if (!accessToken || !params.storeId || !params.recipientCityId || !params.recipientZoneId) return null;
  const baseUrl = process.env.PATHAO_BASE_URL?.trim() || 'https://api-hermes.pathao.com';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${baseUrl}/aladdin/api/v1/merchant/price-plan`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        store_id: Number(params.storeId),
        item_type: 2,
        delivery_type: 48,
        item_weight: Math.max(0.5, Number(params.weightKg.toFixed(2))),
        recipient_city: Number(params.recipientCityId),
        recipient_zone: Number(params.recipientZoneId),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { final_price?: number; price?: number; cod_percentage?: number } };
    const price = json.data?.final_price ?? json.data?.price;
    if (typeof price === 'number') {
      return {
        price: Math.round(price),
        codPct: typeof json.data?.cod_percentage === 'number' ? json.data.cod_percentage : 1,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function buildDeliveryQuote(params: {
  district: string;
  weightKg: number;
  subtotalBdt: number;
  freeDeliveryFlag?: boolean;
  pathaoCityId?: string;
  pathaoZoneId?: string;
  redxDeliveryAreaId?: string;
  settings: StoreSettings;
}): Promise<DeliveryQuoteResult> {
  const s = params.settings;
  const resolved = resolveDeliveryRate({
    district: params.district,
    weightKg: params.weightKg,
    subtotalBdt: params.subtotalBdt,
    freeDeliveryFlag: params.freeDeliveryFlag,
    settings: s,
  });
  const readiness = getIntegrationReadiness();
  const codFeeEst = Math.round((params.subtotalBdt * s.delivery.codChargePct) / 100);
  const courierOptions: CourierQuoteOption[] = [];

  // Own Local Rider Option (when enabled and covering the district)
  const normDist = params.district.trim().toLowerCase();
  const ownCovers =
    s.delivery.ownDeliveryEnabled &&
    s.couriers.enableOwnRider &&
    s.delivery.ownDeliveryDistricts.some((d) => d.trim().toLowerCase() === normDist);
  if (ownCovers) {
    const extraKg = Math.max(0, Math.ceil(Math.max(0.1, params.weightKg) - 1));
    courierOptions.push({
      provider: 'own_rider',
      label: s.delivery.ownDeliveryLabelEn || 'Own Local Rider',
      deliveryChargeBdt: resolved.isFreeDelivery
        ? 0
        : s.delivery.ownDeliveryFeeBdt + extraKg * s.delivery.ownDeliveryExtraKgFeeBdt,
      codChargeBdt: 0,
      etaLabel: s.delivery.ownDeliveryEtaLabel,
      source: 'store_rule',
      available: true,
      note: `Direct delivery inside ${params.district} with 0% courier COD commission.`,
    });
  }

  // Pathao (supports live POST /aladdin/api/v1/merchant/price-plan)
  if (s.couriers.enablePathao) {
    const live = s.couriers.liveChargeQuoteEnabled
      ? await fetchPathaoLiveQuote({
          storeId: s.couriers.pathaoStoreId,
          recipientCityId: params.pathaoCityId,
          recipientZoneId: params.pathaoZoneId,
          weightKg: params.weightKg,
        })
      : null;
    if (live) {
      courierOptions.push({
        provider: 'pathao',
        label: 'Pathao Courier',
        deliveryChargeBdt: live.price,
        codChargeBdt: Math.round((params.subtotalBdt * live.codPct) / 100),
        etaLabel: resolved.etaLabel,
        source: 'live_api',
        available: true,
        note: `Live quote from Pathao /merchant/price-plan (${live.codPct}% COD).`,
      });
    } else {
      courierOptions.push({
        provider: 'pathao',
        label: 'Pathao Courier',
        deliveryChargeBdt: resolved.totalFeeBdt,
        codChargeBdt: codFeeEst,
        etaLabel: resolved.etaLabel,
        source: readiness.pathaoConfigured ? 'static_rate_chart' : 'not_configured',
        available: true,
        note: readiness.pathaoConfigured
          ? 'Set Pathao Store ID & city/zone mapping for live /merchant/price-plan quotes; showing store rate.'
          : 'Add PATHAO_CLIENT_ID / PATHAO_CLIENT_SECRET & PATHAO_ACCESS_TOKEN in Secrets for live quotes; showing store rate.',
      });
    }
  }

  // RedX (supports live GET /v1.0.0-beta/charge/charge_calculator)
  if (s.couriers.enableRedx) {
    const live = s.couriers.liveChargeQuoteEnabled
      ? await fetchRedxLiveQuote({
          pickupAreaId: s.couriers.redxPickupAreaId,
          deliveryAreaId: params.redxDeliveryAreaId,
          weightGrams: params.weightKg * 1000,
          cashCollectionAmount: params.subtotalBdt,
        })
      : null;
    if (live) {
      courierOptions.push({
        provider: 'redx',
        label: 'RedX Courier',
        deliveryChargeBdt: live.deliveryCharge,
        codChargeBdt: live.codCharge,
        etaLabel: resolved.etaLabel,
        source: 'live_api',
        available: true,
        note: 'Live quote from RedX /charge/charge_calculator.',
      });
    } else {
      courierOptions.push({
        provider: 'redx',
        label: 'RedX Courier',
        deliveryChargeBdt: resolved.totalFeeBdt,
        codChargeBdt: codFeeEst,
        etaLabel: resolved.etaLabel,
        source: readiness.redxConfigured ? 'static_rate_chart' : 'not_configured',
        available: true,
        note: readiness.redxConfigured
          ? 'Set RedX Pickup Area ID & delivery area ID for live quotes; showing store rate.'
          : 'Add REDX_API_TOKEN in Secrets for live RedX quotes; showing store rate.',
      });
    }
  }

  // Steadfast (Packzy V1 has NO pre-order quote API — always uses configured store rate chart)
  if (s.couriers.enableSteadfast) {
    courierOptions.push({
      provider: 'steadfast',
      label: 'Steadfast Courier',
      deliveryChargeBdt: resolved.totalFeeBdt,
      codChargeBdt: codFeeEst,
      etaLabel: resolved.etaLabel,
      source: 'static_rate_chart',
      available: true,
      note: 'Steadfast API V1 has no pre-order quote endpoint; uses your configured store zone rates.',
    });
  }

  return {
    district: params.district,
    weightKg: params.weightKg,
    subtotalBdt: params.subtotalBdt,
    zone: resolved.zone,
    zoneLabel: resolved.labelEn,
    appliedRuleSource: resolved.appliedRuleSource,
    deliveryFeeBdt: resolved.totalFeeBdt,
    baseFeeBdt: resolved.baseFeeBdt,
    extraWeightFeeBdt: resolved.extraWeightFeeBdt,
    isFreeDelivery: resolved.isFreeDelivery,
    etaLabel: resolved.etaLabel,
    codAvailable: resolved.codAvailable,
    openBoxCheck: resolved.openBoxCheck,
    courierOptions,
  };
}
