import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeCode128BPattern,
  encodeCode128CPattern,
  encodeProductBarcodePattern,
  patternToBarRuns,
} from './code128';
import {
  buildProductLabelLines,
  computeProductLabelGeometry,
  generateCompactBarcodeCandidate,
  normalizeAvailability,
} from './productLabel';

test('Code 128-C encodes 12-digit numeric barcode in 101 modules (Start C + 6 pairs + Check + Stop)', () => {
  const pattern = encodeCode128CPattern('200100001234');
  // 11 (Start C) + 6*11 (6 digit pairs) + 11 (checksum) + 13 (stop) = 101 modules
  assert.equal(pattern.length, 101);
  assert.match(pattern, /^[01]+$/);
  // Start Code C pattern = '211232' -> '11010011100'
  assert.ok(pattern.startsWith('11010011100'));
  // Stop pattern = '2331112' -> '1100011101011'
  assert.ok(pattern.endsWith('1100011101011'));
});

test('Code 128-B encodes alphanumeric SKU with Start B and Stop pattern', () => {
  const pattern = encodeCode128BPattern('FSG-AB12');
  // 11 (Start B) + 8*11 (8 chars) + 11 (checksum) + 13 (stop) = 123 modules
  assert.equal(pattern.length, 123);
  // Start Code B pattern = '211214' -> '11010010000'
  assert.ok(pattern.startsWith('11010010000'));
  assert.ok(pattern.endsWith('1100011101011'));
});

test('encodeProductBarcodePattern auto-selects Code 128-C for even digits and Code 128-B otherwise', () => {
  const numeric = encodeProductBarcodePattern('200112345678');
  assert.equal(numeric, encodeCode128CPattern('200112345678'));

  const alpha = encodeProductBarcodePattern('SKU-001');
  assert.equal(alpha, encodeCode128BPattern('SKU-001'));

  const oddDigits = encodeProductBarcodePattern('12345');
  assert.equal(oddDigits, encodeCode128BPattern('12345'));
});

test('patternToBarRuns preserves quiet zones and total modules', () => {
  const pattern = encodeProductBarcodePattern('200100001234');
  const { bars, totalModules } = patternToBarRuns(pattern, 10);
  assert.equal(totalModules, pattern.length + 20);
  assert.ok(bars.length > 0);
  assert.equal(bars[0].x, 10);
});

test('computeProductLabelGeometry fits 12-digit numeric barcode on all 5 thermal roll sizes', () => {
  const code = '200100001234';
  for (const size of ['50x25', '50x30', '38x25', '40x30', '60x40'] as const) {
    const geom = computeProductLabelGeometry(code, size);
    assert.equal(geom.encoding, 'code128c');
    assert.equal(geom.totalModules, 121);
    assert.ok(geom.moduleMm >= geom.spec.minModuleMm);
    assert.ok(geom.moduleMm <= geom.spec.maxModuleMm);
    assert.ok(geom.barcodeStartXMm > 0);
    assert.ok(geom.barcodeStartXMm + geom.barcodeWidthMm < geom.spec.widthMm);
  }
});

test('computeProductLabelGeometry fails closed when an overly long SKU exceeds 38x25mm density limit', () => {
  // 18-char alphanumeric Code 128-B = 11 + 18*11 + 11 + 13 = 233 + 20 quiet = 253 modules
  // 34mm / 253 = 0.134mm < 0.19mm minimum -> must throw
  assert.throws(
    () => computeProductLabelGeometry('FSG-LONG-SKU-12345', '38x25'),
    /too dense/i
  );
});

test('normalizeAvailability maps legacy in_stock and defaults to ready_stock', () => {
  assert.equal(normalizeAvailability('in_stock'), 'ready_stock');
  assert.equal(normalizeAvailability('ready_stock'), 'ready_stock');
  assert.equal(normalizeAvailability('out_of_stock'), 'ready_stock');
  assert.equal(normalizeAvailability(undefined), 'ready_stock');
  assert.equal(normalizeAvailability(null), 'ready_stock');
  assert.equal(normalizeAvailability('pre_order'), 'pre_order');
});

test('generateCompactBarcodeCandidate produces valid 12-digit 2001-prefixed numeric codes', () => {
  const deterministic = generateCompactBarcodeCandidate(42);
  assert.equal(deterministic, '200100000042');
  assert.match(deterministic, /^2001[0-9]{8}$/);

  const randomCode = generateCompactBarcodeCandidate();
  assert.match(randomCode, /^2001[0-9]{8}$/);
});

test('buildProductLabelLines formats store/price, title, variant/sku, and batch note cleanly', () => {
  const withPrice = buildProductLabelLines({
    storeName: 'FS Global Mart',
    productTitle: 'Premium Cotton Panjabi',
    variantLabel: 'L · Navy',
    sku: 'FSG-PNJ-L',
    scanCode: '200100001234',
    priceBdt: 1850,
    showPrice: true,
    batchNote: 'Batch Apr-27',
  });
  assert.ok(withPrice[0].includes('FS Global Mart'));
  assert.ok(withPrice[0].includes('1,850'));
  assert.equal(withPrice[1], 'Premium Cotton Panjabi');
  assert.equal(withPrice[2], 'L · Navy · FSG-PNJ-L');
  assert.equal(withPrice[3], 'Batch Apr-27');

  const withoutPrice = buildProductLabelLines({
    storeName: 'FS Global Mart',
    productTitle: 'Silk Scarf',
    variantLabel: 'Standard',
    sku: 'Standard',
    scanCode: '200100009999',
    priceBdt: 950,
    showPrice: false,
  });
  assert.equal(withoutPrice[0], 'FS Global Mart');
  assert.equal(withoutPrice[2], 'Standard');
  assert.equal(withoutPrice[3], '');
});
