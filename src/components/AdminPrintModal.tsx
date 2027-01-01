import { Printer, X } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { OrderRecord, StoreSettings } from '../shared/types';
import { BarcodeSvg } from './BarcodeSvg';

export type PrintMode = 'thermal' | 'a4' | 'sticker';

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
  const barcodeValue = order.consignmentId || order.orderNo;

  const handlePrint = () => {
    const classes = ['print-receipt-mode', mode === 'thermal' ? 'print-thermal-80mm' : 'print-a4'];
    document.body.classList.add(...classes);
    const cleanup = () => {
      document.body.classList.remove(...classes);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between no-print">
          <div className="flex gap-1.5">
            {(['thermal', 'a4', 'sticker'] as PrintMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeMode(m)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                  mode === m ? 'bg-[#06718B] text-white' : 'bg-[#F4F6F8] text-[#425560]'
                }`}
              >
                {m === 'thermal' ? '80mm Thermal' : m === 'a4' ? 'A4 Invoice' : 'Courier Sticker'}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="p-1 text-[#5A6D78] hover:text-[#11222B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`print-receipt-root border border-[#11222B] rounded-lg p-5 mx-auto bg-white text-[#11222B] ${
            mode === 'thermal'
              ? 'max-w-[300px] font-mono text-[11px]'
              : mode === 'sticker'
                ? 'max-w-[320px] text-xs'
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
            <div><strong>Order:</strong> {order.orderNo}</div>
            <div><strong>Customer:</strong> {order.customerName}</div>
            <div><strong>Phone:</strong> {order.phone}</div>
            <div>
              <strong>Address:</strong> {order.address}
              {order.upazila ? `, ${order.upazila}` : ''}, {order.district}
            </div>
            {order.consignmentId && (
              <div>
                <strong>Consignment:</strong> {order.consignmentId}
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
                  <span className="tabular-nums">{formatBdt(item.unitPriceBdt * item.qty)}</span>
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
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span className="tabular-nums">{formatBdt(order.deliveryFeeBdt)}</span>
                </div>
              </div>
              <div className="flex justify-between font-bold border-t border-dashed border-[#5A6D78] pt-2 mt-2">
                <span>TOTAL ({order.paymentMethod.toUpperCase()})</span>
                <span className="tabular-nums">{formatBdt(order.totalBdt)}</span>
              </div>
              <div className="pt-3 flex justify-center">
                <BarcodeSvg value={barcodeValue} height={38} />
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
              <div className="text-xs font-bold">COD COLLECT: {formatBdt(order.totalBdt)}</div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 no-print">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70]"
          >
            <Printer className="w-3.5 h-3.5" /> Print Document
          </button>
        </div>
      </div>
    </div>
  );
}
