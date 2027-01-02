import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { OrderRecord, StoreSettings } from '../shared/types';
import { BarcodeSvg } from './BarcodeSvg';

export type PrintMode = 'thermal' | 'a4' | 'sticker';
type ThermalWidth = '80mm' | '58mm';
type StickerPreset = '100x150' | '75x100' | '100x100' | 'custom';

const STICKER_PRESETS: Record<
  Exclude<StickerPreset, 'custom'>,
  { label: string; widthMm: number; heightMm: number }
> = {
  '100x150': { label: '100 × 150 mm (4×6" Standard)', widthMm: 100, heightMm: 150 },
  '75x100': { label: '75 × 100 mm (3×4" Compact)', widthMm: 75, heightMm: 100 },
  '100x100': { label: '100 × 100 mm (4×4" Square)', widthMm: 100, heightMm: 100 },
};

interface AdminPrintModalProps {
  order: OrderRecord;
  mode: PrintMode;
  settings: StoreSettings;
  onChangeMode: (mode: PrintMode) => void;
  onClose: () => void;
}

export function AdminPrintModal({
  order,
  mode,
  settings,
  onChangeMode,
  onClose,
}: AdminPrintModalProps) {
  const [thermalWidth, setThermalWidth] = useState<ThermalWidth>('80mm');
  const [stickerPreset, setStickerPreset] = useState<StickerPreset>('100x150');
  const [customWidthMm, setCustomWidthMm] = useState(100);
  const [customHeightMm, setCustomHeightMm] = useState(150);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      document.getElementById('fsg-print-page-style')?.remove();
    };
  }, [onClose]);

  const barcodeValue = order.consignmentId || order.orderNo;
  const barcodeEncoding = /^(?:[0-9]{2})+$/.test(barcodeValue.trim()) ? 'Code 128-C' : 'Code 128-B';

  const activeStickerDims =
    stickerPreset === 'custom'
      ? {
          widthMm: Math.max(40, Math.min(210, Number(customWidthMm) || 100)),
          heightMm: Math.max(30, Math.min(297, Number(customHeightMm) || 150)),
        }
      : STICKER_PRESETS[stickerPreset];

  const activeSizeLabel =
    mode === 'thermal'
      ? thermalWidth === '58mm'
        ? '58 mm Thermal Roll (54 mm printable)'
        : '80 mm Thermal Roll (76 mm printable)'
      : mode === 'a4'
        ? 'A4 Invoice (210 × 297 mm)'
        : `${activeStickerDims.widthMm} × ${activeStickerDims.heightMm} mm Courier Sticker`;

  const advanceBdt = Math.max(0, order.advanceRequiredBdt ?? 0);
  const isFullyPaid = order.paymentStatus === 'paid';
  const isPartialPaid = order.paymentStatus === 'partial_paid' && advanceBdt > 0;
  const codCollectBdt = isFullyPaid
    ? 0
    : isPartialPaid
      ? Math.max(0, order.totalBdt - advanceBdt)
      : order.totalBdt;

  const handlePrint = () => {
    const existing = document.getElementById('fsg-print-page-style');
    if (existing) existing.remove();

    const styleEl = document.createElement('style');
    styleEl.id = 'fsg-print-page-style';

    let pageCss = '';
    if (mode === 'thermal') {
      const rollW = thermalWidth === '58mm' ? 58 : 80;
      const printW = thermalWidth === '58mm' ? 54 : 76;
      const fontPx = thermalWidth === '58mm' ? 10 : 11;
      pageCss = `
        @page { size: ${rollW}mm auto; margin: 2mm; }
        @media print {
          body.print-receipt-mode .print-receipt-root {
            width: ${printW}mm !important;
            max-width: ${printW}mm !important;
            font-size: ${fontPx}px !important;
            padding: 2mm !important;
          }
        }
      `;
    } else if (mode === 'sticker') {
      const w = activeStickerDims.widthMm;
      const h = activeStickerDims.heightMm;
      pageCss = `
        @page { size: ${w}mm ${h}mm; margin: 2mm; }
        @media print {
          body.print-receipt-mode .print-receipt-root {
            width: ${Math.max(36, w - 4)}mm !important;
            max-width: ${Math.max(36, w - 4)}mm !important;
            min-height: ${Math.max(26, h - 4)}mm !important;
            padding: 3mm !important;
            border: 1px solid #11222B !important;
          }
        }
      `;
    } else {
      pageCss = `
        @page { size: A4; margin: 8mm; }
        @media print {
          body.print-receipt-mode .print-receipt-root {
            width: 194mm !important;
            max-width: 194mm !important;
            padding: 6mm !important;
          }
        }
      `;
    }

    styleEl.textContent = pageCss;
    document.head.appendChild(styleEl);

    const classes = ['print-receipt-mode', mode === 'thermal' ? 'print-thermal-80mm' : 'print-a4'];
    document.body.classList.add(...classes);
    const cleanup = () => {
      document.body.classList.remove(...classes);
      document.getElementById('fsg-print-page-style')?.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Print order document"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white rounded-2xl p-4 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Top Mode Tabs */}
        <div className="flex items-center justify-between gap-2 no-print">
          <div className="flex flex-wrap gap-1.5">
            {(['thermal', 'a4', 'sticker'] as PrintMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeMode(m)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  mode === m ? 'bg-[#06718B] text-white' : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E6F4F7]'
                }`}
              >
                {m === 'thermal'
                  ? 'Thermal Receipt'
                  : m === 'a4'
                    ? 'A4 Invoice'
                    : 'Courier Sticker'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8] hover:text-[#11222B] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Paper Size Selector & Barcode Spec Bar */}
        <div className="rounded-xl bg-[#F4F8FA] border border-[#E4EBF0] p-3 space-y-2.5 text-xs no-print">
          {mode === 'thermal' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#2B3E48]">Thermal Paper Width:</span>
              <div className="flex gap-1.5">
                {(['80mm', '58mm'] as ThermalWidth[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setThermalWidth(w)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                      thermalWidth === w
                        ? 'bg-[#06718B] text-white border-[#06718B]'
                        : 'bg-white text-[#425560] border-[#D5DFE6]'
                    }`}
                  >
                    {w} Roll
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'sticker' && (
            <div className="space-y-2">
              <div className="font-semibold text-[#2B3E48]">Courier Label Size (mm):</div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(STICKER_PRESETS) as Array<Exclude<StickerPreset, 'custom'>>).map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setStickerPreset(preset)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                        stickerPreset === preset
                          ? 'bg-[#06718B] text-white border-[#06718B]'
                          : 'bg-white text-[#425560] border-[#D5DFE6]'
                      }`}
                    >
                      {STICKER_PRESETS[preset].label}
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => setStickerPreset('custom')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                    stickerPreset === 'custom'
                      ? 'bg-[#06718B] text-white border-[#06718B]'
                      : 'bg-white text-[#425560] border-[#D5DFE6]'
                  }`}
                >
                  Custom (mm)
                </button>
              </div>
              {stickerPreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="space-y-0.5 text-[11px] text-[#5A6D78]">
                    <span>Width (40–210 mm)</span>
                    <input
                      type="number"
                      min={40}
                      max={210}
                      value={customWidthMm}
                      onChange={(e) => setCustomWidthMm(Number(e.target.value))}
                      className="w-full h-8 px-2 rounded-md border border-[#D5DFE6] bg-white text-[#11222B] font-mono"
                    />
                  </label>
                  <label className="space-y-0.5 text-[11px] text-[#5A6D78]">
                    <span>Height (30–297 mm)</span>
                    <input
                      type="number"
                      min={30}
                      max={297}
                      value={customHeightMm}
                      onChange={(e) => setCustomHeightMm(Number(e.target.value))}
                      className="w-full h-8 px-2 rounded-md border border-[#D5DFE6] bg-white text-[#11222B] font-mono"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A6D78] pt-1 border-t border-[#E4EBF0]">
            <span>
              Size: <strong className="text-[#11222B]">{activeSizeLabel}</strong>
            </span>
            <span>
              Barcode: <strong className="text-[#06718B] font-mono">{barcodeEncoding}</strong>
            </span>
          </div>
        </div>

        {/* Printable Document Preview */}
        <div
          className={`print-receipt-root border border-[#11222B] rounded-lg p-4 sm:p-5 mx-auto bg-white text-[#11222B] ${
            mode === 'thermal'
              ? thermalWidth === '58mm'
                ? 'max-w-[240px] font-mono text-[10px]'
                : 'max-w-[300px] font-mono text-[11px]'
              : mode === 'sticker'
                ? 'max-w-[340px] text-xs'
                : 'w-full text-xs'
          }`}
        >
          <div className="text-center border-b border-dashed border-[#5A6D78] pb-2 mb-3">
            {settings.store.logoUrl && (
              <img
                src={settings.store.logoUrl}
                alt={settings.store.storeName}
                className="h-8 mx-auto mb-1 object-contain"
              />
            )}
            <div className="font-display font-bold text-base">{settings.store.storeName}</div>
            <div className="text-[11px] text-[#5A6D78]">
              {settings.store.addressEn} · {settings.store.helplinePhone}
            </div>
          </div>

          <div className="space-y-1 mb-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span>
                <strong>Order:</strong> {order.orderNo}
              </span>
              {order.courierProvider && (
                <span className="px-1.5 py-0.5 rounded bg-[#E6F4F7] text-[#06718B] text-[10px] font-bold uppercase">
                  {order.courierProvider}
                </span>
              )}
            </div>
            <div>
              <strong>Customer:</strong> {order.customerName}
            </div>
            <div>
              <strong>Phone:</strong> {order.phone}
            </div>
            <div>
              <strong>Address:</strong> {order.address}
              {order.upazila ? `, ${order.upazila}` : ''}, {order.district}
            </div>
            {order.consignmentId && (
              <div>
                <strong>Consignment:</strong>{' '}
                <span className="font-mono">{order.consignmentId}</span>
              </div>
            )}
          </div>

          {mode !== 'sticker' && (
            <div className="border-t border-dashed border-[#5A6D78] pt-2 space-y-1">
              {order.items.map((item) => (
                <div key={item.variantId} className="flex justify-between gap-2">
                  <span>
                    {item.titleEn} ({item.variantLabel}) × {item.qty}
                  </span>
                  <span className="tabular-nums shrink-0">
                    {formatBdt(item.unitPriceBdt * item.qty)}
                  </span>
                </div>
              ))}
              <div className="border-t border-dashed border-[#D5DFE6] pt-1.5 mt-1.5 space-y-0.5 text-[11px]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatBdt(order.subtotalBdt)}</span>
                </div>
                {(order.comboDiscountBdt ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Combo Discount</span>
                    <span className="tabular-nums">-{formatBdt(order.comboDiscountBdt)}</span>
                  </div>
                )}
                {(order.couponDiscountBdt ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Coupon Discount</span>
                    <span className="tabular-nums">-{formatBdt(order.couponDiscountBdt)}</span>
                  </div>
                )}
                {(order.prepaidDiscountBdt ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Prepaid Bonus</span>
                    <span className="tabular-nums">-{formatBdt(order.prepaidDiscountBdt)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span className="tabular-nums">
                    {order.deliveryFeeBdt === 0 ? 'Free' : formatBdt(order.deliveryFeeBdt)}
                  </span>
                </div>
              </div>
              <div className="flex justify-between font-bold border-t border-dashed border-[#5A6D78] pt-2 mt-2">
                <span>TOTAL ({order.paymentMethod.replace('_', ' ').toUpperCase()})</span>
                <span className="tabular-nums">{formatBdt(order.totalBdt)}</span>
              </div>
              {advanceBdt > 0 && !isFullyPaid && (
                <div className="space-y-0.5 text-[11px] pt-1">
                  <div className="flex justify-between text-[#06718B] font-semibold">
                    <span>{isPartialPaid ? 'Advance Paid' : 'Advance Required'}</span>
                    <span className="tabular-nums">{formatBdt(advanceBdt)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Cash Due on Delivery</span>
                    <span className="tabular-nums">{formatBdt(Math.max(0, order.totalBdt - advanceBdt))}</span>
                  </div>
                </div>
              )}
              <div className="pt-3 flex justify-center">
                <BarcodeSvg value={barcodeValue} height={thermalWidth === '58mm' ? 32 : 38} />
              </div>
              {settings.store.invoiceFooterNote && (
                <div className="text-[10px] text-[#5A6D78] text-center pt-2 border-t border-dashed border-[#D5DFE6] mt-2">
                  {settings.store.invoiceFooterNote}
                </div>
              )}
            </div>
          )}

          {mode === 'sticker' && (
            <div className="mt-3 pt-3 border-t-2 border-[#11222B] text-center space-y-2">
              <BarcodeSvg value={barcodeValue} height={52} />
              {isFullyPaid ? (
                <div className="inline-block px-3 py-1 rounded bg-emerald-100 text-emerald-800 text-xs font-bold">
                  PREPAID — PAID (৳0 DUE)
                </div>
              ) : (
                <div className="space-y-0.5">
                  <div className="text-sm font-bold">
                    COD COLLECT: {formatBdt(codCollectBdt)}
                  </div>
                  {isPartialPaid && (
                    <div className="text-[10px] text-[#5A6D78]">
                      (Advance {formatBdt(advanceBdt)} already paid)
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 no-print">
          <span className="text-[11px] text-[#6B7E89]">
            Tip: Set browser print scale to <strong>100%</strong>.
          </span>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055A70] shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Print Document
          </button>
        </div>
      </div>
    </div>
  );
}
