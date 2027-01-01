import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCodRisk,
  calculateDeliveryFee,
  calculateLocalDeliveryEstimate,
  calculateOrderPricing,
  computeAverageRating,
  expandBanglishQuery,
  filterAndSortProducts,
  getZoneForDistrict,
  maskPhoneNumber,
  searchProductsBanglish,
  validateAndNormalizeBdPhone,
} from './bd';
import type { CartItem, Product } from './types';

test('BD phone validator accepts valid 11-digit and +88 formats and rejects invalid numbers', () => {
  const local = validateAndNormalizeBdPhone('01712-345678');
  assert.equal(local.valid, true);
  assert.equal(local.local, '01712345678');
  assert.equal(local.e164, '+8801712345678');

  const intl = validateAndNormalizeBdPhone('+8801911223344');
  assert.equal(intl.valid, true);
  assert.equal(intl.local, '01911223344');

  const badPrefix = validateAndNormalizeBdPhone('01212345678');
  assert.equal(badPrefix.valid, false);

  const shortNum = validateAndNormalizeBdPhone('01712345');
  assert.equal(shortNum.valid, false);
});

test('Public tracking phone masker hides middle digits cleanly', () => {
  assert.equal(maskPhoneNumber('01712345678'), '017****5678');
  assert.equal(maskPhoneNumber('+8801911223344'), '019****3344');
  assert.equal(maskPhoneNumber('123'), '***');
});

test('Zone lookup and delivery fee math handle Dhaka, Sub-Dhaka, Outside, weight, and free threshold', () => {
  assert.equal(getZoneForDistrict('Dhaka'), 'inside_dhaka');
  assert.equal(getZoneForDistrict('Gazipur'), 'sub_dhaka');
  assert.equal(getZoneForDistrict('Sylhet'), 'outside_dhaka');

  assert.equal(
    calculateDeliveryFee({
      zone: 'inside_dhaka',
      subtotalAfterDiscountsBdt: 900,
      totalWeightGrams: 500,
      hasFreeDeliveryFlag: false,
    }),
    60
  );
  assert.equal(
    calculateDeliveryFee({
      zone: 'outside_dhaka',
      subtotalAfterDiscountsBdt: 900,
      totalWeightGrams: 1800,
      hasFreeDeliveryFlag: false,
    }),
    140
  );
  assert.equal(
    calculateDeliveryFee({
      zone: 'outside_dhaka',
      subtotalAfterDiscountsBdt: 3600,
      totalWeightGrams: 2000,
      hasFreeDeliveryFlag: false,
    }),
    0
  );
});

test('Order pricing applies combo discount, coupon rule, prepaid incentive, and partial advance COD', () => {
  const items: CartItem[] = [
    {
      productId: 'p1',
      productSlug: 'royal-panjabi',
      titleEn: 'Royal Panjabi',
      titleBn: 'রয়্যাল পাঞ্জাবি',
      variantId: 'v1',
      variantLabel: 'L · Deep Teal',
      visualPreset: 'panjabi',
      unitPriceBdt: 1450,
      costPriceBdt: 780,
      qty: 2,
      weightGrams: 400,
      comboDiscountBdt: 200,
    },
  ];

  const pricing = calculateOrderPricing({
    items,
    zone: 'outside_dhaka',
    paymentMethod: 'bkash',
    couponCode: 'EID250',
    dynamicCoupons: [
      {
        code: 'EID250',
        discountBdt: 250,
        minSubtotalBdt: 1500,
        label: 'Eid ৳250 Off',
        active: true,
      },
    ],
  });

  assert.equal(pricing.subtotalBdt, 2900);
  assert.equal(pricing.comboDiscountBdt, 200);
  assert.equal(pricing.couponDiscountBdt, 250);
  assert.equal(pricing.prepaidDiscountBdt, 30);
  assert.equal(pricing.deliveryFeeBdt, 120);
  assert.equal(pricing.totalBdt, 2540);
  assert.equal(pricing.advanceRequiredBdt, 2540);

  const partial = calculateOrderPricing({
    items,
    zone: 'outside_dhaka',
    paymentMethod: 'partial_cod',
  });
  assert.equal(partial.advanceRequiredBdt, 120);
});

test('Banglish search synonym expansion maps ghori/juta/panjabi to catalog items', () => {
  const expanded = expandBanglishQuery('ghori');
  assert.ok(expanded.includes('watch'));
  assert.ok(expanded.includes('ঘড়ি'));

  const mockProducts: Product[] = [
    {
      id: '1',
      slug: 'chrono-watch',
      titleEn: 'Brushed Steel Chronograph Watch',
      titleBn: 'ব্রাশড স্টিল ক্রোনোগ্রাফ ঘড়ি',
      categorySlug: 'watches',
      categoryName: 'Watches',
      brand: 'NordicTime',
      visualPreset: 'watch',
      priceBdt: 2850,
      ratingAvg: 4.8,
      soldCount: 412,
      repurchasePct: 26,
      originTag: 'Dhaka Ready Stock',
      leadTimeDays: '24–48 Hours',
      availability: 'ready_stock',
      descriptionEn: '',
      descriptionBn: '',
      banglishTokens: ['ghori', 'watch', 'ঘড়ি'],
      variants: [{ id: 'v1', sku: 'W-1', label: 'Navy', priceBdt: 2850, costPriceBdt: 1600, stockQty: 10, weightGrams: 280 }],
      comboTiers: [],
      specs: {},
    },
  ];

  assert.equal(searchProductsBanglish(mockProducts, 'ghori').length, 1);
  assert.equal(searchProductsBanglish(mockProducts, 'ঘড়ি').length, 1);
  assert.equal(searchProductsBanglish(mockProducts, 'juta').length, 0);
});

test('COD risk engine enforces partial advance for high-risk and blocked numbers', () => {
  const low = assessCodRisk({
    phoneLocal: '01711111111',
    pastDeliveredCount: 6,
    pastReturnedCount: 0,
    orderTotalBdt: 1500,
  });
  assert.equal(low.level, 'low');
  assert.equal(low.requirePartialAdvance, false);

  const high = assessCodRisk({
    phoneLocal: '01700000099',
    pastDeliveredCount: 1,
    pastReturnedCount: 2,
    orderTotalBdt: 2200,
  });
  assert.equal(high.level, 'high');
  assert.equal(high.requirePartialAdvance, true);

  const blocked = assessCodRisk({
    phoneLocal: '01800000000',
    pastDeliveredCount: 0,
    pastReturnedCount: 4,
    orderTotalBdt: 1200,
    blocklistEntry: { level: 'blocked', reason: 'Repeated fake COD refusals' },
  });
  assert.equal(blocked.level, 'blocked');
  assert.equal(blocked.requirePartialAdvance, true);
});

test('Local Bangladesh delivery estimator computes zone rates, extra weight, and free delivery threshold', () => {
  const dhaka = calculateLocalDeliveryEstimate({
    district: 'Dhaka',
    weightKg: 0.5,
    orderSubtotalBdt: 1200,
  });
  assert.equal(dhaka.baseFeeBdt, 60);
  assert.equal(dhaka.extraWeightFeeBdt, 0);
  assert.equal(dhaka.totalFeeBdt, 60);
  assert.equal(dhaka.isFreeDelivery, false);

  const outsideHeavy = calculateLocalDeliveryEstimate({
    district: 'Sylhet',
    weightKg: 2.3,
    orderSubtotalBdt: 1500,
  });
  assert.equal(outsideHeavy.baseFeeBdt, 120);
  assert.equal(outsideHeavy.extraWeightFeeBdt, 40);
  assert.equal(outsideHeavy.totalFeeBdt, 160);

  const freeThreshold = calculateLocalDeliveryEstimate({
    district: 'Sylhet',
    weightKg: 1.5,
    orderSubtotalBdt: 3500,
  });
  assert.equal(freeThreshold.totalFeeBdt, 0);
  assert.equal(freeThreshold.isFreeDelivery, true);
});

test('Review averaging and faceted filtering support availability, flash sale, and free delivery', () => {
  const avg = computeAverageRating(
    [
      { id: 'r1', productId: 'p1', authorName: 'A', rating: 5, comment: 'great', verifiedPurchase: true, createdAt: '' },
      { id: 'r2', productId: 'p1', authorName: 'B', rating: 4, comment: 'good', verifiedPurchase: false, createdAt: '' },
    ],
    4.0
  );
  assert.equal(avg, 4.5);

  const catalog: Product[] = [
    {
      id: 'p1',
      slug: 's1',
      titleEn: 'Runner Sneaker',
      titleBn: 'স্নিকার',
      categorySlug: 'shoes',
      categoryName: 'Shoes',
      subcategorySlug: 'sneakers',
      brand: 'StrideLab',
      visualPreset: 'sneaker',
      priceBdt: 1500,
      ratingAvg: 4.8,
      soldCount: 200,
      repurchasePct: 20,
      originTag: 'Dhaka Ready Stock',
      leadTimeDays: '24–48h',
      availability: 'ready_stock',
      flashSale: true,
      freeDelivery: true,
      descriptionEn: '',
      descriptionBn: '',
      banglishTokens: ['juta'],
      variants: [{ id: 'v1', sku: 'S1', label: '41', priceBdt: 1500, costPriceBdt: 800, stockQty: 5, weightGrams: 700 }],
      comboTiers: [],
      specs: {},
    },
    {
      id: 'p2',
      slug: 's2',
      titleEn: 'High Heel',
      titleBn: 'হিল',
      categorySlug: 'shoes',
      categoryName: 'Shoes',
      subcategorySlug: 'high-heels',
      brand: 'Lumina',
      visualPreset: 'sneaker',
      priceBdt: 2200,
      ratingAvg: 4.2,
      soldCount: 90,
      repurchasePct: 12,
      originTag: 'Local Atelier Pre-Order',
      leadTimeDays: '3–5d',
      availability: 'pre_order',
      flashSale: false,
      freeDelivery: false,
      descriptionEn: '',
      descriptionBn: '',
      banglishTokens: ['heel'],
      variants: [{ id: 'v2', sku: 'S2', label: '38', priceBdt: 2200, costPriceBdt: 1200, stockQty: 0, weightGrams: 500 }],
      comboTiers: [],
      specs: {},
    },
  ];

  assert.equal(filterAndSortProducts(catalog, { subcategory: 'sneakers' }).length, 1);
  assert.equal(filterAndSortProducts(catalog, { availability: 'pre_order' }).length, 1);
  assert.equal(filterAndSortProducts(catalog, { flashSaleOnly: true }).length, 1);
  assert.equal(filterAndSortProducts(catalog, { freeDeliveryOnly: true }).length, 1);
  assert.equal(filterAndSortProducts(catalog, { inStockOnly: true }).length, 1);
  assert.equal(filterAndSortProducts(catalog, { sort: 'price_desc' })[0]?.id, 'p2');
});

import {
  ALL_BD_DISTRICTS,
  DEFAULT_STORE_SETTINGS,
  resolveDeliveryRate,
  sanitizeStoreSettings,
} from './settings';

test('ALL_BD_DISTRICTS has exactly 64 official Bangladesh districts including Barguna and its 6 upazilas', () => {
  assert.equal(ALL_BD_DISTRICTS.length, 64);
  const barguna = ALL_BD_DISTRICTS.find((d) => d.district === 'Barguna');
  assert.ok(barguna);
  assert.equal(barguna.division, 'Barishal');
  assert.equal(barguna.upazilas.length, 6);
  assert.ok(barguna.upazilas.includes('Amtali'));
  assert.ok(barguna.upazilas.includes('Patharghata'));
});

test('resolveDeliveryRate supports Barguna home district, own local rider, nearby districts, overrides, and free threshold', () => {
  const bargunaSettings = structuredClone(DEFAULT_STORE_SETTINGS);
  bargunaSettings.delivery.homeDistrict = 'Barguna';
  bargunaSettings.delivery.ownDeliveryEnabled = true;
  bargunaSettings.delivery.ownDeliveryDistricts = ['Barguna'];
  bargunaSettings.delivery.ownDeliveryFeeBdt = 30;
  bargunaSettings.delivery.ownDeliveryExtraKgFeeBdt = 10;
  bargunaSettings.delivery.nearbyDistricts = ['Patuakhali', 'Barishal'];
  bargunaSettings.delivery.nearbyZoneRule.baseFeeBdt = 80;
  bargunaSettings.delivery.dhakaMetroRule.baseFeeBdt = 120;
  bargunaSettings.delivery.outsideZoneRule.baseFeeBdt = 130;

  const insideBarguna = resolveDeliveryRate({
    district: 'Barguna',
    weightKg: 0.8,
    subtotalBdt: 900,
    settings: bargunaSettings,
  });
  assert.equal(insideBarguna.zone, 'own_rider');
  assert.equal(insideBarguna.totalFeeBdt, 30);

  const nearby = resolveDeliveryRate({
    district: 'Patuakhali',
    weightKg: 0.8,
    subtotalBdt: 900,
    settings: bargunaSettings,
  });
  assert.equal(nearby.zone, 'nearby_district');
  assert.equal(nearby.totalFeeBdt, 80);

  const dhaka = resolveDeliveryRate({
    district: 'Dhaka',
    weightKg: 0.8,
    subtotalBdt: 900,
    settings: bargunaSettings,
  });
  assert.equal(dhaka.totalFeeBdt, 120);

  const sylhet = resolveDeliveryRate({
    district: 'Sylhet',
    weightKg: 0.8,
    subtotalBdt: 900,
    settings: bargunaSettings,
  });
  assert.equal(sylhet.totalFeeBdt, 130);

  // Per-district override takes top priority
  bargunaSettings.delivery.districtOverrides = [
    {
      id: 'ov-1',
      district: 'Barguna',
      label: 'Town Special',
      baseFeeBdt: 20,
      extraKgFeeBdt: 5,
      etaLabel: '2 Hours',
      useOwnRider: true,
      codAvailable: true,
    },
  ];
  const overridden = resolveDeliveryRate({
    district: 'Barguna',
    weightKg: 0.5,
    subtotalBdt: 500,
    settings: bargunaSettings,
  });
  assert.equal(overridden.appliedRuleSource, 'district_override');
  assert.equal(overridden.totalFeeBdt, 20);

  const freeHit = resolveDeliveryRate({
    district: 'Barguna',
    weightKg: 1.5,
    subtotalBdt: 3600,
    settings: bargunaSettings,
  });
  assert.equal(freeHit.totalFeeBdt, 0);
  assert.equal(freeHit.isFreeDelivery, true);
});

test('calculateOrderPricing applies dynamic VAT, prepaid discount, and fixed partial COD advance', () => {
  const customSettings = structuredClone(DEFAULT_STORE_SETTINGS);
  customSettings.delivery.homeDistrict = 'Barguna';
  customSettings.delivery.ownDeliveryEnabled = true;
  customSettings.delivery.ownDeliveryDistricts = ['Barguna'];
  customSettings.delivery.ownDeliveryFeeBdt = 30;
  customSettings.payments.prepaidDiscountBdt = 50;
  customSettings.payments.vatEnabled = true;
  customSettings.payments.vatPct = 5;
  customSettings.payments.partialCodAdvanceMode = 'fixed_amount';
  customSettings.payments.partialCodFixedAdvanceBdt = 150;

  const items: CartItem[] = [
    {
      productId: 'p1',
      productSlug: 'item',
      titleEn: 'Cotton Tee',
      titleBn: 'টি-শার্ট',
      variantId: 'v1',
      variantLabel: 'M',
      visualPreset: 'panjabi',
      unitPriceBdt: 1000,
      costPriceBdt: 500,
      qty: 1,
      weightGrams: 300,
    },
  ];

  const prepaid = calculateOrderPricing({
    items,
    zone: 'own_rider',
    district: 'Barguna',
    paymentMethod: 'bkash',
    settings: customSettings,
  });
  assert.equal(prepaid.deliveryFeeBdt, 30);
  assert.equal(prepaid.prepaidDiscountBdt, 50);
  assert.equal(prepaid.vatBdt, 48); // 5% of (1000 - 50) = 47.5 -> 48
  assert.equal(prepaid.totalBdt, 1028);

  const partial = calculateOrderPricing({
    items,
    zone: 'own_rider',
    district: 'Barguna',
    paymentMethod: 'partial_cod',
    settings: customSettings,
  });
  assert.equal(partial.advanceRequiredBdt, 150);
});

test('sanitizeStoreSettings clamps invalid values and drops unknown district names', () => {
  const sanitized = sanitizeStoreSettings(
    {
      delivery: {
        homeDistrict: 'NotADistrict',
        ownDeliveryFeeBdt: -50,
        ownDeliveryDistricts: ['Barguna', 'Atlantis'],
        sameDayCutoffHour: 99,
      },
      payments: {
        vatPct: 90,
      },
    },
    DEFAULT_STORE_SETTINGS
  );
  assert.equal(sanitized.delivery.homeDistrict, DEFAULT_STORE_SETTINGS.delivery.homeDistrict);
  assert.equal(sanitized.delivery.ownDeliveryFeeBdt, 0);
  assert.deepEqual(sanitized.delivery.ownDeliveryDistricts, ['Barguna']);
  assert.equal(sanitized.delivery.sameDayCutoffHour, 23);
  assert.equal(sanitized.payments.vatPct, 30);
});

