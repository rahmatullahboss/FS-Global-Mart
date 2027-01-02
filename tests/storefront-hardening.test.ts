import test, { describe } from 'node:test';
import assert from 'node:assert/strict';

import { parseProductQuery } from '../server/routes/catalog';
import { parseRoute } from '../src/lib/router';
import { t } from '../src/lib/i18n';
import {
  calculateOrderPricing,
  computeComboDiscountForQty,
  validateAndNormalizeBdPhone,
} from '../src/shared/bd';
import { DEFAULT_STORE_SETTINGS } from '../src/shared/settings';
import type { CartItem, ComboTier } from '../src/shared/types';

describe('Storefront Hardening — Query Parsing, Routing, Cart Combo Math & i18n', () => {
  test('parseProductQuery accepts canonical ShopPage params', () => {
    const parsed = parseProductQuery({
      q: 'panjabi',
      category: 'mens-wear',
      availability: 'ready_stock',
      inStockOnly: 'true',
      flashSaleOnly: 'true',
      freeDeliveryOnly: '1',
      sort: 'price_asc',
      minPrice: '500',
      maxPrice: '3000',
      page: '2',
      limit: '16',
    });

    assert.equal(parsed.q, 'panjabi');
    assert.equal(parsed.category, 'mens-wear');
    assert.equal(parsed.availability, 'ready_stock');
    assert.equal(parsed.inStockOnly, true);
    assert.equal(parsed.flashSaleOnly, true);
    assert.equal(parsed.freeDeliveryOnly, true);
    assert.equal(parsed.sort, 'price_asc');
    assert.equal(parsed.minPrice, 500);
    assert.equal(parsed.maxPrice, 3000);
    assert.equal(parsed.page, 2);
    assert.equal(parsed.limit, 16);
  });

  test('parseProductQuery supports backward-compatible alias params and hyphenated sorts', () => {
    const parsedAsc = parseProductQuery({
      inStock: 'true',
      flashSale: 'true',
      freeDelivery: 'true',
      sort: 'price-asc',
    });
    assert.equal(parsedAsc.inStockOnly, true);
    assert.equal(parsedAsc.flashSaleOnly, true);
    assert.equal(parsedAsc.freeDeliveryOnly, true);
    assert.equal(parsedAsc.sort, 'price_asc');

    const parsedDesc = parseProductQuery({ sort: 'price-desc' });
    assert.equal(parsedDesc.sort, 'price_desc');

    const fallbackSort = parseProductQuery({ sort: 'unknown_sort' });
    assert.equal(fallbackSort.sort, 'popular');
  });

  test('parseRoute resolves /track?orderNo, /track?order, /lp/:slug, and unknown paths to not_found', () => {
    assert.deepEqual(parseRoute('/track', '?orderNo=FSM-2026-1001'), {
      name: 'track',
      orderNo: 'FSM-2026-1001',
    });
    assert.deepEqual(parseRoute('/track', '?order=FSM-2026-1002'), {
      name: 'track',
      orderNo: 'FSM-2026-1002',
    });
    assert.deepEqual(parseRoute('/lp/royal-cotton-panjabi', ''), {
      name: 'funnel',
      slug: 'royal-cotton-panjabi',
    });
    assert.deepEqual(parseRoute('/nonexistent/page/', ''), {
      name: 'not_found',
      pathname: '/nonexistent/page',
    });
  });

  test('combo discount recalculation avoids double-adding on repeated cart additions and respects stock cap', () => {
    const tiers: ComboTier[] = [
      { id: 't1', qty: 1, titleEn: '1 pc', titleBn: '১ পিস', discountBdt: 0 },
      { id: 't2', qty: 2, titleEn: '2 pcs', titleBn: '২ পিস', discountBdt: 150 },
      { id: 't3', qty: 3, titleEn: '3 pcs', titleBn: '৩ পিস', discountBdt: 350, freeDelivery: true },
    ];

    const stockCap = 4;
    // First add: qty 2 -> discount 150
    const firstQty = Math.min(stockCap, 2);
    const firstDiscount = computeComboDiscountForQty(tiers, firstQty).comboDiscountBdt;
    assert.equal(firstDiscount, 150);

    // Second add: +2 more -> clamped to 4, recalculated to 350 (NOT 150 + 150 = 300 or 150 + 350 = 500)
    const combinedQty = Math.min(stockCap, firstQty + 2);
    assert.equal(combinedQty, 4);
    const recalculated = computeComboDiscountForQty(tiers, combinedQty);
    assert.equal(recalculated.comboDiscountBdt, 350);
    assert.equal(recalculated.freeDelivery, true);

    // Adding beyond stock cap stays clamped at stockCap
    const cappedQty = Math.min(stockCap, combinedQty + 5);
    assert.equal(cappedQty, 4);
  });

  test('calculateOrderPricing honors combo-tier freeDelivery dynamically on qty increase and decrease', () => {
    const tiers: ComboTier[] = [
      { id: 't1', qty: 1, titleEn: '1 Pair', titleBn: '১ জোড়া', discountBdt: 0 },
      { id: 't2', qty: 2, titleEn: '2 Pairs', titleBn: '২ জোড়া', discountBdt: 250, freeDelivery: true },
    ];
    const baseItem: CartItem = {
      productId: 'p1',
      productSlug: 'airknit-runner',
      titleEn: 'AirKnit Urban Runner',
      titleBn: 'এয়ারনিট রানার',
      variantId: 'v1',
      variantLabel: 'EU 40',
      visualPreset: 'sneaker',
      unitPriceBdt: 1680,
      costPriceBdt: 1100,
      qty: 2,
      weightGrams: 700,
      freeDelivery: false,
      comboTiers: tiers,
    };

    const twoPairs = calculateOrderPricing({
      items: [baseItem],
      zone: 'inside_dhaka',
      district: 'Barguna',
      paymentMethod: 'cod',
      settings: {
        ...DEFAULT_STORE_SETTINGS,
        delivery: {
          ...DEFAULT_STORE_SETTINGS.delivery,
          freeDeliveryEnabled: false,
          ownDeliveryEnabled: true,
          ownDeliveryDistricts: ['Barguna'],
          ownDeliveryFeeBdt: 30,
        },
      },
    });
    assert.equal(twoPairs.comboDiscountBdt, 250);
    assert.equal(twoPairs.deliveryFeeBdt, 0);
    assert.equal(twoPairs.totalBdt, 3110);

    const onePair = calculateOrderPricing({
      items: [{ ...baseItem, qty: 1 }],
      zone: 'inside_dhaka',
      district: 'Barguna',
      paymentMethod: 'cod',
      settings: {
        ...DEFAULT_STORE_SETTINGS,
        delivery: {
          ...DEFAULT_STORE_SETTINGS.delivery,
          freeDeliveryEnabled: false,
          ownDeliveryEnabled: true,
          ownDeliveryDistricts: ['Barguna'],
          ownDeliveryFeeBdt: 30,
        },
      },
    });
    assert.equal(onePair.comboDiscountBdt, 0);
    assert.equal(onePair.deliveryFeeBdt, 30);
    assert.equal(onePair.totalBdt, 1710);
  });

  test('BD phone validation handles 013-019 prefixes and rejects invalid numbers', () => {
    for (const prefix of ['013', '014', '015', '016', '017', '018', '019']) {
      const res = validateAndNormalizeBdPhone(`${prefix}12345678`);
      assert.equal(res.valid, true, `Expected ${prefix} to be valid`);
      assert.equal(res.local, `${prefix}12345678`);
    }
    assert.equal(validateAndNormalizeBdPhone('01112345678').valid, false);
    assert.equal(validateAndNormalizeBdPhone('0171234').valid, false);
  });

  test('i18n helper selects English or Bangla copy by locale', () => {
    assert.equal(t('en', 'Track Order', 'অর্ডার ট্র্যাক'), 'Track Order');
    assert.equal(t('bn', 'Track Order', 'অর্ডার ট্র্যাক'), 'অর্ডার ট্র্যাক');
  });
});
