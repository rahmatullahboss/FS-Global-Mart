import type {
  AvailabilityMode,
  CartItem,
  CouponItem,
  DeliveryZone,
  DeliveryZoneRule,
  PaymentMethod,
  Product,
  ProductReview,
  RiskAssessment,
  RiskLevel,
  StoreSettings,
} from './types';
import { ALL_BD_DISTRICTS, DEFAULT_STORE_SETTINGS, resolveDeliveryRate } from './settings';

export const BD_PHONE_REGEX = /^(?:\+?88)?(01[3-9]\d{8})$/;

export const FREE_DELIVERY_THRESHOLD_BDT = 3500;

export const BD_DIVISIONS_DISTRICTS = ALL_BD_DISTRICTS;

export const BANGLISH_SYNONYMS: Record<string, string[]> = {
  panjabi: ['পাঞ্জাবি', 'punjabi', 'kurta', 'কুর্তা', 'eid panjabi', 'mens wear', 'shirt', 'polo'],
  ghori: ['ঘড়ি', 'watch', 'watches', 'smartwatch', 'chrono', 'wristwatch', 'pocket watch'],
  juta: ['জুতা', 'shoe', 'shoes', 'sneaker', 'sneakers', 'runner', 'footwear', 'heels', 'formal'],
  bag: ['ব্যাগ', 'bags', 'tote', 'backpack', 'purse', 'handbag', 'wallet'],
  tshirt: ['টি-শার্ট', 't-shirt', 'tee', 'polo', 'shirt'],
  churi: ['চুড়ি', 'jewelry', 'jewellery', 'bracelet', 'necklace', 'earring', 'pearl', 'গহনা', 'ring'],
  gohona: ['গহনা', 'jewelry', 'necklace', 'earring', 'gold', 'pearl', 'ring', 'bracelet'],
  choshma: ['চশমা', 'eyewear', 'sunglass', 'sunglasses', 'glasses', 'frame'],
  kosmetik: ['কসমেটিক', 'beauty', 'skincare', 'serum', 'makeup', 'cosmetics', 'lipstick'],
  baccha: ['বাচ্চা', 'baby', 'kids', 'infant', 'child', 'stroller', 'toy'],
  headphone: ['হেডফোন', 'earbuds', 'gadget', 'gadgets', 'audio', 'গ্যাজেট', 'speaker', 'charger'],
  sari: ['শাড়ি', 'saree', 'women', 'women wear', 'three piece', 'থ্রি পিস', 'dress', 'abaya'],
};

export function computeComboDiscountForQty(
  comboTiers: Array<{ id: string; qty: number; discountBdt: number; freeDelivery?: boolean }> | undefined,
  qty: number
): { comboTierId?: string; comboDiscountBdt: number; freeDelivery?: boolean } {
  if (!comboTiers || comboTiers.length === 0 || qty <= 0) {
    return { comboDiscountBdt: 0 };
  }
  const eligible = [...comboTiers]
    .filter((tier) => qty >= tier.qty)
    .sort((a, b) => b.qty - a.qty);
  if (eligible.length === 0) {
    return { comboDiscountBdt: 0 };
  }
  const best = eligible[0];
  return {
    comboTierId: best.id,
    comboDiscountBdt: Math.max(0, best.discountBdt),
    freeDelivery: best.freeDelivery,
  };
}

export const DELIVERY_ZONE_RULES: DeliveryZoneRule[] = [
  {
    zone: 'inside_dhaka',
    labelEn: 'Inside Dhaka Metro',
    labelBn: 'ঢাকা সিটির ভেতরে',
    baseFeeBdt: 60,
    extraKgFeeBdt: 20,
    freeAboveBdt: FREE_DELIVERY_THRESHOLD_BDT,
    etaLabel: '24–48 Hours',
    codAvailable: true,
    openBoxCheck: true,
    notes: 'Home delivery across Dhaka Metro with open-box check before paying the rider.',
  },
  {
    zone: 'sub_dhaka',
    labelEn: 'Sub-Dhaka (Gazipur, Savar, Narayanganj)',
    labelBn: 'সাব-ঢাকা (গাজীপুর, সাভার, নারায়ণগঞ্জ)',
    baseFeeBdt: 100,
    extraKgFeeBdt: 20,
    freeAboveBdt: FREE_DELIVERY_THRESHOLD_BDT,
    etaLabel: '48 Hours',
    codAvailable: true,
    openBoxCheck: true,
    notes: 'Express hub dispatch from our Dhanmondi warehouse with SMS tracking alerts.',
  },
  {
    zone: 'outside_dhaka',
    labelEn: 'Outside Dhaka (All 64 Districts)',
    labelBn: 'ঢাকার বাইরে (সারা দেশের ৬৪ জেলা)',
    baseFeeBdt: 120,
    extraKgFeeBdt: 20,
    freeAboveBdt: FREE_DELIVERY_THRESHOLD_BDT,
    etaLabel: '2–4 Business Days',
    codAvailable: true,
    openBoxCheck: true,
    notes: 'Nationwide doorstep delivery via Steadfast, Pathao, and RedX couriers.',
  },
];

export function calculateLocalDeliveryEstimate(params: {
  district: string;
  weightKg: number;
  orderSubtotalBdt?: number;
  freeDeliveryFlag?: boolean;
  settings?: StoreSettings;
}): {
  zone: DeliveryZone;
  rule: DeliveryZoneRule;
  billableWeightKg: number;
  baseFeeBdt: number;
  extraWeightFeeBdt: number;
  totalFeeBdt: number;
  isFreeDelivery: boolean;
  etaLabel: string;
  appliedRuleSource: string;
  codAvailable: boolean;
  openBoxCheck: boolean;
} {
  const s = params.settings ?? DEFAULT_STORE_SETTINGS;
  const resolved = resolveDeliveryRate({
    district: params.district,
    weightKg: params.weightKg,
    subtotalBdt: params.orderSubtotalBdt,
    freeDeliveryFlag: params.freeDeliveryFlag,
    settings: s,
  });
  const billableWeightKg = Math.round(Math.max(0.1, Number.isFinite(params.weightKg) ? params.weightKg : 0.5) * 100) / 100;
  const rule: DeliveryZoneRule = {
    zone: resolved.zone,
    labelEn: resolved.labelEn,
    labelBn: resolved.labelBn,
    baseFeeBdt: resolved.baseFeeBdt,
    extraKgFeeBdt: resolved.extraKgFeeBdt,
    freeAboveBdt: s.delivery.freeDeliveryEnabled ? s.delivery.freeDeliveryThresholdBdt : 0,
    etaLabel: resolved.etaLabel,
    codAvailable: resolved.codAvailable,
    openBoxCheck: resolved.openBoxCheck,
    notes: resolved.appliedRuleSource === 'own_rider' ? 'Own local rider dispatch.' : 'Nationwide courier coverage.',
  };

  return {
    zone: resolved.zone,
    rule,
    billableWeightKg,
    baseFeeBdt: resolved.baseFeeBdt,
    extraWeightFeeBdt: resolved.extraWeightFeeBdt,
    totalFeeBdt: resolved.totalFeeBdt,
    isFreeDelivery: resolved.isFreeDelivery,
    etaLabel: resolved.etaLabel,
    appliedRuleSource: resolved.appliedRuleSource,
    codAvailable: resolved.codAvailable,
    openBoxCheck: resolved.openBoxCheck,
  };
}

export function validateAndNormalizeBdPhone(raw: string): {
  valid: boolean;
  local: string;
  e164: string;
} {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  const match = BD_PHONE_REGEX.exec(cleaned);
  if (!match || !match[1]) {
    return { valid: false, local: '', e164: '' };
  }
  const local = match[1];
  return {
    valid: true,
    local,
    e164: `+88${local}`,
  };
}

export function maskPhoneNumber(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('880')) {
    digits = digits.slice(2);
  }
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

export function getZoneForDistrict(district: string): DeliveryZone {
  const found = BD_DIVISIONS_DISTRICTS.find(
    (entry) => entry.district.toLowerCase() === district.trim().toLowerCase()
  );
  return found ? found.zone : 'outside_dhaka';
}

export function getDeliveryZoneLabel(zone: DeliveryZone): string {
  if (zone === 'own_rider') return 'Own Local Rider';
  if (zone === 'home_district') return 'Home District Delivery';
  if (zone === 'nearby_district') return 'Nearby District Delivery';
  if (zone === 'custom_override') return 'Custom District Rate';
  if (zone === 'inside_dhaka') return 'Inside Dhaka (24–48h)';
  if (zone === 'sub_dhaka') return 'Sub-Dhaka (48h)';
  return 'Outside Dhaka (2–4 days)';
}

export function calculateDeliveryFee(params: {
  zone: DeliveryZone;
  subtotalAfterDiscountsBdt: number;
  totalWeightGrams: number;
  hasFreeDeliveryFlag: boolean;
  freeThresholdBdt?: number;
}): number {
  const threshold = params.freeThresholdBdt ?? FREE_DELIVERY_THRESHOLD_BDT;
  if (params.hasFreeDeliveryFlag || params.subtotalAfterDiscountsBdt >= threshold) {
    return 0;
  }
  const baseFee =
    params.zone === 'inside_dhaka' ? 60 : params.zone === 'sub_dhaka' ? 100 : 120;
  const extraKg = Math.max(0, Math.ceil((params.totalWeightGrams - 1000) / 1000));
  return baseFee + extraKg * 20;
}

export function calculateOrderPricing(params: {
  items: CartItem[];
  zone: DeliveryZone;
  district?: string;
  paymentMethod: PaymentMethod;
  couponCode?: string;
  requirePartialAdvance?: boolean;
  dynamicCoupons?: CouponItem[];
  settings?: StoreSettings;
}): {
  subtotalBdt: number;
  comboDiscountBdt: number;
  couponDiscountBdt: number;
  prepaidDiscountBdt: number;
  vatBdt: number;
  deliveryFeeBdt: number;
  totalBdt: number;
  advanceRequiredBdt: number;
  couponApplied: string | null;
  resolvedZone: DeliveryZone;
  resolvedZoneLabel: string;
} {
  const s = params.settings ?? DEFAULT_STORE_SETTINGS;
  let subtotalBdt = 0;
  let comboDiscountBdt = 0;
  let totalWeightGrams = 0;
  let hasFreeDeliveryFlag = false;

  for (const item of params.items) {
    subtotalBdt += item.unitPriceBdt * item.qty;
    const comboEval = item.comboTiers
      ? computeComboDiscountForQty(item.comboTiers, item.qty)
      : null;
    comboDiscountBdt += comboEval ? comboEval.comboDiscountBdt : (item.comboDiscountBdt ?? 0);
    totalWeightGrams += item.weightGrams * item.qty;
    if (item.freeDelivery || comboEval?.freeDelivery) hasFreeDeliveryFlag = true;
  }

  const normalizedCoupon = params.couponCode?.trim().toUpperCase() ?? '';
  const couponRule = params.dynamicCoupons?.find(
    (c) => c.active && c.code.toUpperCase() === normalizedCoupon
  );
  const afterCombo = Math.max(0, subtotalBdt - comboDiscountBdt);
  let couponDiscountBdt = 0;
  let couponApplied: string | null = null;
  if (couponRule && afterCombo >= couponRule.minSubtotalBdt) {
    couponDiscountBdt = couponRule.discountBdt;
    couponApplied = normalizedCoupon;
  }

  const afterCoupon = Math.max(0, afterCombo - couponDiscountBdt);

  let deliveryFeeBdt = 0;
  let resolvedZone: DeliveryZone = params.zone;
  let resolvedZoneLabel = getDeliveryZoneLabel(params.zone);

  if (params.items.length > 0) {
    if (params.district || params.settings) {
      const district =
        params.district ||
        (params.zone === 'inside_dhaka'
          ? 'Dhaka'
          : params.zone === 'sub_dhaka'
            ? 'Gazipur'
            : params.zone === 'home_district' || params.zone === 'own_rider'
              ? s.delivery.homeDistrict
              : 'Sylhet');
      const resolved = resolveDeliveryRate({
        district,
        weightKg: totalWeightGrams / 1000,
        subtotalBdt: afterCoupon,
        freeDeliveryFlag: hasFreeDeliveryFlag,
        settings: s,
      });
      deliveryFeeBdt = resolved.totalFeeBdt;
      resolvedZone = resolved.zone;
      resolvedZoneLabel = resolved.labelEn;
    } else {
      deliveryFeeBdt = calculateDeliveryFee({
        zone: params.zone,
        subtotalAfterDiscountsBdt: afterCoupon,
        totalWeightGrams,
        hasFreeDeliveryFlag,
      });
    }
  }

  const isPrepaid =
    params.paymentMethod === 'bkash' ||
    params.paymentMethod === 'nagad' ||
    params.paymentMethod === 'sslcommerz';
  const prepaidDiscountBdt =
    isPrepaid && afterCoupon >= 500 ? Math.max(0, s.payments.prepaidDiscountBdt) : 0;

  const taxableBase = Math.max(0, afterCoupon - prepaidDiscountBdt);
  const vatBdt =
    s.payments.vatEnabled && s.payments.vatPct > 0
      ? Math.round((taxableBase * s.payments.vatPct) / 100)
      : 0;

  const totalBdt = Math.max(0, taxableBase + vatBdt + deliveryFeeBdt);
  const partialAdvanceAmount =
    s.payments.partialCodAdvanceMode === 'fixed_amount'
      ? Math.max(0, s.payments.partialCodFixedAdvanceBdt)
      : Math.max(deliveryFeeBdt, 100);
  const advanceRequiredBdt =
    params.paymentMethod === 'partial_cod' || params.requirePartialAdvance
      ? Math.min(totalBdt, partialAdvanceAmount)
      : isPrepaid
        ? totalBdt
        : 0;

  return {
    subtotalBdt,
    comboDiscountBdt,
    couponDiscountBdt,
    prepaidDiscountBdt,
    vatBdt,
    deliveryFeeBdt,
    totalBdt,
    advanceRequiredBdt,
    couponApplied,
    resolvedZone,
    resolvedZoneLabel,
  };
}

export function expandBanglishQuery(query: string): string[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const expanded = new Set<string>(tokens);

  for (const token of tokens) {
    const direct = BANGLISH_SYNONYMS[token];
    if (direct) {
      direct.forEach((syn) => expanded.add(syn.toLowerCase()));
    }
    for (const [key, list] of Object.entries(BANGLISH_SYNONYMS)) {
      if (list.some((syn) => syn.toLowerCase().includes(token) || token.includes(key))) {
        expanded.add(key);
        list.forEach((syn) => expanded.add(syn.toLowerCase()));
      }
    }
  }
  return Array.from(expanded);
}

export function searchProductsBanglish(products: Product[], rawQuery: string): Product[] {
  const q = rawQuery.trim();
  if (!q) return products;
  const expandedTokens = expandBanglishQuery(q);

  return products.filter((product) => {
    const haystack = [
      product.titleEn,
      product.titleBn,
      product.categoryName,
      product.categorySlug,
      product.subcategoryName ?? '',
      product.subcategorySlug ?? '',
      product.brand,
      product.originTag,
      ...product.banglishTokens,
      ...product.variants.map((v) => v.sku),
    ]
      .join(' ')
      .toLowerCase();

    return expandedTokens.some((tok) => haystack.includes(tok));
  });
}

export function computeAverageRating(reviews: ProductReview[], fallback: number): number {
  if (!reviews || reviews.length === 0) return fallback;
  const total = reviews.reduce((sum, r) => sum + r.rating, 0);
  return Math.round((total / reviews.length) * 10) / 10;
}

export interface ProductFilterOptions {
  q?: string;
  category?: string;
  subcategory?: string;
  minPrice?: number;
  maxPrice?: number;
  brand?: string;
  size?: string;
  color?: string;
  availability?: AvailabilityMode | 'all';
  inStockOnly?: boolean;
  flashSaleOnly?: boolean;
  freeDeliveryOnly?: boolean;
  sort?: 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
}

export function filterAndSortProducts(
  products: Product[],
  filters: ProductFilterOptions
): Product[] {
  let list = filters.q ? searchProductsBanglish(products, filters.q) : [...products];

  if (filters.category && filters.category !== 'all') {
    list = list.filter((p) => p.categorySlug === filters.category);
  }
  if (filters.subcategory && filters.subcategory !== 'all') {
    list = list.filter((p) => p.subcategorySlug === filters.subcategory);
  }
  if (typeof filters.minPrice === 'number' && filters.minPrice > 0) {
    list = list.filter((p) => p.priceBdt >= filters.minPrice!);
  }
  if (typeof filters.maxPrice === 'number' && filters.maxPrice > 0) {
    list = list.filter((p) => p.priceBdt <= filters.maxPrice!);
  }
  if (filters.brand && filters.brand !== 'all') {
    list = list.filter((p) => p.brand.toLowerCase() === filters.brand!.toLowerCase());
  }
  if (filters.size && filters.size !== 'all') {
    const sizeNorm = filters.size.trim().toLowerCase();
    list = list.filter((p) =>
      p.variants.some((v) => (v.size ?? '').trim().toLowerCase() === sizeNorm)
    );
  }
  if (filters.color && filters.color !== 'all') {
    const colorNorm = filters.color.trim().toLowerCase();
    list = list.filter((p) =>
      p.variants.some((v) => (v.color ?? '').trim().toLowerCase() === colorNorm)
    );
  }
  if (filters.availability && filters.availability !== 'all') {
    list = list.filter((p) => p.availability === filters.availability);
  }
  if (filters.inStockOnly) {
    list = list.filter((p) => p.variants.some((v) => v.stockQty > 0));
  }
  if (filters.flashSaleOnly) {
    list = list.filter((p) => Boolean(p.flashSale));
  }
  if (filters.freeDeliveryOnly) {
    list = list.filter((p) => Boolean(p.freeDelivery));
  }

  switch (filters.sort) {
    case 'price_asc':
      list.sort((a, b) => a.priceBdt - b.priceBdt);
      break;
    case 'price_desc':
      list.sort((a, b) => b.priceBdt - a.priceBdt);
      break;
    case 'rating':
      list.sort((a, b) => b.ratingAvg - a.ratingAvg);
      break;
    case 'newest':
      list.sort((a, b) => Number(Boolean(b.isNew)) - Number(Boolean(a.isNew)) || b.soldCount - a.soldCount);
      break;
    case 'popular':
    default:
      list.sort((a, b) => b.soldCount - a.soldCount);
      break;
  }

  return list;
}

export function assessCodRisk(params: {
  phoneLocal: string;
  pastDeliveredCount: number;
  pastReturnedCount: number;
  pastCancelledCount?: number;
  orderTotalBdt: number;
  settings?: StoreSettings;
  blocklistEntry?: { level: 'high' | 'blocked'; reason: string } | null;
}): RiskAssessment {
  const s = params.settings ?? DEFAULT_STORE_SETTINGS;
  const reasons: string[] = [];

  if (params.blocklistEntry?.level === 'blocked') {
    return {
      score: 96,
      level: 'blocked',
      courierSuccessRatePct: 0,
      hasOrderHistory: false,
      pastOrderCount: 0,
      requirePartialAdvance: true,
      reasons: [params.blocklistEntry.reason || 'Phone is on the store fraud blocklist'],
    };
  }

  let score = 14;
  let successRate = 0;

  const totalPast = params.pastDeliveredCount + params.pastReturnedCount;
  const successThreshold = s.payments.riskSuccessRateThresholdPct ?? 60;

  if (totalPast > 0) {
    successRate = Math.round((params.pastDeliveredCount / totalPast) * 100);
    if (successRate < successThreshold) {
      score += 54;
      reasons.push(
        `Store delivery success ratio (${successRate}%) is below store threshold (${successThreshold}%)`
      );
    } else if (successRate < 85) {
      score += 24;
      reasons.push(`Moderate store delivery success ratio (${successRate}%)`);
    } else {
      score -= 6;
      reasons.push(`Verified repeat buyer (${successRate}% store delivery rate)`);
    }
  } else {
    score += 8;
    reasons.push('First-time buyer — no prior store order history yet');
  }

  if ((params.pastCancelledCount ?? 0) >= 3) {
    score += 20;
    reasons.push(`Multiple prior cancelled orders (${params.pastCancelledCount})`);
  }

  if (params.blocklistEntry?.level === 'high') {
    score = Math.max(score, 74);
    reasons.push(params.blocklistEntry.reason || 'Flagged in store high-risk watchlist');
  }

  const autoPartialAbove = s.payments.riskAutoPartialAboveBdt ?? 6000;
  if (autoPartialAbove > 0 && params.orderTotalBdt >= autoPartialAbove) {
    score += 18;
    reasons.push(`High-value COD parcel above ৳${autoPartialAbove.toLocaleString('en-US')}`);
  }

  const bounded = Math.max(0, Math.min(100, score));
  const level: RiskLevel =
    bounded >= 90 ? 'blocked' : bounded >= 60 ? 'high' : bounded >= 30 ? 'medium' : 'low';

  const requirePartialAdvance =
    s.payments.codRiskCheckEnabled &&
    (level === 'high' ||
      level === 'blocked' ||
      (autoPartialAbove > 0 && params.orderTotalBdt >= autoPartialAbove) ||
      (totalPast > 0 && successRate < successThreshold));

  return {
    score: bounded,
    level,
    courierSuccessRatePct: successRate,
    hasOrderHistory: totalPast > 0,
    pastOrderCount: totalPast,
    requirePartialAdvance,
    reasons,
  };
}

export function formatBdt(amount: number): string {
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

export function buildWhatsAppOrderLink(params: {
  phone?: string;
  productTitle: string;
  variantLabel: string;
  qty: number;
  priceBdt: number;
}): string {
  const merchant = params.phone ?? '8801711000222';
  const text = `Assalamu Alaikum FS Global Mart, I want to order: ${params.productTitle} (${params.variantLabel}) x${params.qty} — ${formatBdt(params.priceBdt)}. Please confirm availability.`;
  return `https://wa.me/${merchant}?text=${encodeURIComponent(text)}`;
}
