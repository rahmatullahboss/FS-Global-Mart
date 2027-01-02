import { encodeProductBarcodePattern } from './code128';
import { formatBdt } from './bd';
import type { AvailabilityMode } from './types';

export type ThermalLabelSize = '50x25' | '50x30' | '38x25' | '40x30' | '60x40';

export interface ThermalLabelSpec {
  id: ThermalLabelSize;
  label: string;
  widthMm: number;
  heightMm: number;
  printableWidthMm: number;
  topMarginMm: number;
  textHeightMm: number;
  barGapMm: number;
  barHeightMm: number;
  bottomTextMarginMm: number;
  maxModuleMm: number;
  minModuleMm: number;
  quietModules: number;
}

export const THERMAL_LABEL_SPECS: Record<ThermalLabelSize, ThermalLabelSpec> = {
  '50x25': {
    id: '50x25',
    label: '50 × 25 mm (Standard Roll)',
    widthMm: 50,
    heightMm: 25,
    printableWidthMm: 48,
    topMarginMm: 1,
    textHeightMm: 9.7,
    barGapMm: 1.6,
    barHeightMm: 12,
    bottomTextMarginMm: 0.7,
    maxModuleMm: 0.25,
    minModuleMm: 0.19,
    quietModules: 10,
  },
  '50x30': {
    id: '50x30',
    label: '50 × 30 mm (Tall Roll)',
    widthMm: 50,
    heightMm: 30,
    printableWidthMm: 48,
    topMarginMm: 1,
    textHeightMm: 9.7,
    barGapMm: 1.6,
    barHeightMm: 12,
    bottomTextMarginMm: 2.2,
    maxModuleMm: 0.25,
    minModuleMm: 0.19,
    quietModules: 10,
  },
  '38x25': {
    id: '38x25',
    label: '38 × 25 mm (Compact Roll)',
    widthMm: 38,
    heightMm: 25,
    printableWidthMm: 34,
    topMarginMm: 2,
    textHeightMm: 6.5,
    barGapMm: 1.2,
    barHeightMm: 13,
    bottomTextMarginMm: 0.7,
    maxModuleMm: 0.25,
    minModuleMm: 0.19,
    quietModules: 10,
  },
  '40x30': {
    id: '40x30',
    label: '40 × 30 mm (Medium Roll)',
    widthMm: 40,
    heightMm: 30,
    printableWidthMm: 36,
    topMarginMm: 1.5,
    textHeightMm: 8.5,
    barGapMm: 1.5,
    barHeightMm: 14,
    bottomTextMarginMm: 1.5,
    maxModuleMm: 0.25,
    minModuleMm: 0.19,
    quietModules: 10,
  },
  '60x40': {
    id: '60x40',
    label: '60 × 40 mm (Large Roll)',
    widthMm: 60,
    heightMm: 40,
    printableWidthMm: 56,
    topMarginMm: 2,
    textHeightMm: 12,
    barGapMm: 2,
    barHeightMm: 18,
    bottomTextMarginMm: 2.5,
    maxModuleMm: 0.3,
    minModuleMm: 0.19,
    quietModules: 10,
  },
};

export interface ProductLabelGeometry {
  spec: ThermalLabelSpec;
  scanCode: string;
  pattern: string;
  encoding: 'code128c' | 'code128b';
  totalModules: number;
  moduleMm: number;
  barcodeWidthMm: number;
  barcodeStartXMm: number;
  textTopMm: number;
  barTopMm: number;
}

/**
 * Computes exact physical geometry in millimeters for a thermal barcode sticker
 * and fails closed if the barcode is too dense for reliable 203 DPI scanning.
 */
export function computeProductLabelGeometry(
  scanCode: string,
  size: ThermalLabelSize = '50x25'
): ProductLabelGeometry {
  const spec = THERMAL_LABEL_SPECS[size];
  const trimmed = scanCode.trim();
  if (!trimmed) {
    throw new Error('Barcode value is required to generate a thermal label.');
  }

  const pattern = encodeProductBarcodePattern(trimmed);
  const encoding: 'code128c' | 'code128b' = /^(?:[0-9]{2})+$/.test(trimmed) ? 'code128c' : 'code128b';
  const totalModules = pattern.length + spec.quietModules * 2;
  const rawModuleMm = spec.printableWidthMm / totalModules;

  if (rawModuleMm < spec.minModuleMm) {
    throw new Error(
      `Barcode "${trimmed}" is too dense for ${spec.widthMm}×${spec.heightMm}mm stickers ` +
        `(module width ${rawModuleMm.toFixed(3)}mm < ${spec.minModuleMm}mm minimum). ` +
        `Use a 50×25mm roll or a compact 12-digit numeric barcode.`
    );
  }

  const moduleMm = Math.min(spec.maxModuleMm, rawModuleMm);
  const barcodeWidthMm = pattern.length * moduleMm;
  const barcodeStartXMm = (spec.widthMm - barcodeWidthMm) / 2;
  const textTopMm = spec.topMarginMm;
  const barTopMm = textTopMm + spec.textHeightMm + spec.barGapMm;

  return {
    spec,
    scanCode: trimmed,
    pattern,
    encoding,
    totalModules,
    moduleMm,
    barcodeWidthMm,
    barcodeStartXMm,
    textTopMm,
    barTopMm,
  };
}

export interface ProductLabelItemInput {
  storeName: string;
  productTitle: string;
  variantLabel: string;
  sku: string;
  scanCode: string;
  priceBdt?: number;
  showPrice?: boolean;
  batchNote?: string;
  copies?: number;
}

/**
 * Formats the 4 text lines printed above the barcode:
 * 1. Store short name + Price (if enabled)
 * 2. Product Title (EN or BN)
 * 3. Variant & SKU
 * 4. Optional batch/date note
 */
export function buildProductLabelLines(item: ProductLabelItemInput): [string, string, string, string] {
  const shortStore = (item.storeName || 'FS Global Mart').trim().slice(0, 26);
  const line1 =
    item.showPrice !== false && typeof item.priceBdt === 'number' && item.priceBdt > 0
      ? `${shortStore} · ${formatBdt(item.priceBdt)}`
      : shortStore;

  const line2 = item.productTitle.trim().slice(0, 48);
  const variantPart = item.variantLabel.trim();
  const skuPart = item.sku.trim();
  const line3 = variantPart && skuPart && variantPart !== skuPart
    ? `${variantPart} · ${skuPart}`.slice(0, 44)
    : (variantPart || skuPart).slice(0, 44);
  const line4 = (item.batchNote ?? '').trim().slice(0, 36);

  return [line1, line2, line3, line4];
}

/**
 * Normalizes product availability values so legacy 'in_stock' maps cleanly to 'ready_stock'.
 */
export function normalizeAvailability(value?: string | null): AvailabilityMode {
  if (value === 'pre_order') return 'pre_order';
  return 'ready_stock';
}

/**
 * Generates a compact 12-digit numeric barcode candidate ('2001' + 8 digits).
 * Strictly 12 digits so Code128-C encodes it in 6 data symbols + overhead,
 * fitting 50x25mm, 50x30mm, and 38x25mm rolls at full 0.25mm module width.
 */
export function generateCompactBarcodeCandidate(randomDigits?: number): string {
  const num =
    typeof randomDigits === 'number' && Number.isFinite(randomDigits)
      ? Math.abs(Math.floor(randomDigits)) % 100_000_000
      : Math.floor(Math.random() * 100_000_000);
  return `2001${String(num).padStart(8, '0')}`;
}
