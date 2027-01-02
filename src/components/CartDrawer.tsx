import React, { useEffect } from 'react';
import { Minus, Plus, ShoppingBag, Trash2, X, ArrowRight, Truck } from 'lucide-react';
import { computeComboDiscountForQty } from '../shared/bd';
import type { CartItem, Locale as Lang } from '../shared/types';

interface CartDrawerProps {
  open: boolean;
  lang: Lang;
  items: CartItem[];
  freeDeliveryMinBdt: number;
  onClose: () => void;
  onUpdateQty: (variantId: string, nextQty: number) => void;
  onRemoveItem: (variantId: string) => void;
  onCheckout: () => void;
  onViewCart?: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  lang,
  items,
  freeDeliveryMinBdt,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onCheckout,
  onViewCart,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const subtotal = items.reduce((sum, item) => sum + item.unitPriceBdt * item.qty, 0);
  const comboSavings = items.reduce(
    (sum, item) =>
      sum +
      (item.comboTiers
        ? computeComboDiscountForQty(item.comboTiers, item.qty).comboDiscountBdt
        : (item.comboDiscountBdt || 0)),
    0
  );
  const netSubtotal = Math.max(0, subtotal - comboSavings);
  const hasFreeDeliveryItem = items.some(
    (item) =>
      Boolean(item.freeDelivery) ||
      Boolean(computeComboDiscountForQty(item.comboTiers, item.qty).freeDelivery)
  );
  const freeRemaining = hasFreeDeliveryItem ? 0 : Math.max(0, freeDeliveryMinBdt - netSubtotal);
  const progressPct =
    hasFreeDeliveryItem || freeDeliveryMinBdt <= 0
      ? 100
      : Math.min(100, Math.round((netSubtotal / freeDeliveryMinBdt) * 100));

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
      />

      <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#06718B]/10 text-[#06718B]">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {lang === 'bn' ? 'আপনার শপিং ব্যাগ' : 'Your Shopping Bag'}
              </h2>
              <p className="text-xs text-slate-500">
                {items.reduce((s, i) => s + i.qty, 0)}{' '}
                {lang === 'bn' ? 'টি আইটেম' : 'items'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart drawer"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Free Delivery Progress */}
        {freeDeliveryMinBdt > 0 && items.length > 0 && (
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <Truck className="h-4 w-4 text-[#06718B]" />
              {freeRemaining === 0 ? (
                <span className="text-emerald-700 font-semibold">
                  {lang === 'bn'
                    ? 'অভিনন্দন! আপনি ফ্রি ডেলিভারি আনলক করেছেন।'
                    : 'Unlocked! You qualify for Free Delivery.'}
                </span>
              ) : (
                <span>
                  {lang === 'bn'
                    ? `ফ্রি ডেলিভারির জন্য আরও ৳${freeRemaining.toLocaleString()} যোগ করুন`
                    : `Add ৳${freeRemaining.toLocaleString()} more for Free Delivery`}
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-[#06718B] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="h-12 w-12 text-slate-300 mb-3" />
              <p className="text-sm font-semibold text-slate-700">
                {lang === 'bn' ? 'আপনার ব্যাগটি খালি' : 'Your bag is empty'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {lang === 'bn'
                  ? 'পছন্দের পণ্য যোগ করে দ্রুত অর্ডার করুন।'
                  : 'Add items from our catalog to start checkout.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-4">
              {items.map((item) => {
                const maxStock = item.maxStockQty ?? 99;
                const atStockCap = item.qty >= maxStock;
                return (
                  <li
                    key={item.variantId}
                    className="flex gap-3 rounded-xl border border-slate-200 p-3 bg-white"
                  >
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-slate-100 border border-slate-200">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.titleEn}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-slate-400">
                          FSG
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="truncate text-sm font-semibold text-slate-900">
                          {lang === 'bn' ? item.titleBn : item.titleEn}
                        </h3>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.variantId)}
                          aria-label="Remove item"
                          className="text-slate-400 hover:text-[#CF2345]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{item.variantLabel}</p>

                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.variantId, item.qty - 1)}
                            className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-bold text-slate-900">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            disabled={atStockCap}
                            onClick={() => onUpdateQty(item.variantId, item.qty + 1)}
                            className="px-2 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="text-right">
                          <p className="text-sm font-bold text-slate-900">
                            ৳{(item.unitPriceBdt * item.qty - (item.comboDiscountBdt || 0)).toLocaleString()}
                          </p>
                          {(item.comboDiscountBdt ?? 0) > 0 && (
                            <p className="text-[11px] font-medium text-emerald-700">
                              {lang === 'bn'
                                ? `কম্বো ছাড় -৳${item.comboDiscountBdt ?? 0}`
                                : `Combo -৳${item.comboDiscountBdt ?? 0}`}
                            </p>
                          )}
                        </div>
                      </div>

                      {atStockCap && (
                        <p className="mt-1 text-[11px] text-amber-700">
                          {lang === 'bn'
                            ? `সর্বোচ্চ স্টক সীমা (${maxStock}টি)`
                            : `Max available stock reached (${maxStock})`}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 space-y-3">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'bn' ? 'সাবটোটাল' : 'Subtotal'}</span>
                <span>৳{subtotal.toLocaleString()}</span>
              </div>
              {comboSavings > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>{lang === 'bn' ? 'কম্বো সেভিংস' : 'Combo Savings'}</span>
                  <span>-৳{comboSavings.toLocaleString()}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 pt-1 border-t border-slate-200">
                <span>{lang === 'bn' ? 'মোট (ডেলিভারি ছাড়া)' : 'Total (excl. delivery)'}</span>
                <span>৳{netSubtotal.toLocaleString()}</span>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={onCheckout}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#CF2345] px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-[#b81d3b] transition"
              >
                <span>{lang === 'bn' ? 'চেকআউট করুন' : 'Proceed to Checkout'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              {onViewCart && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewCart();
                  }}
                  className="flex w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition"
                >
                  {lang === 'bn' ? 'সম্পূর্ণ কার্ট দেখুন' : 'View Full Cart'}
                </button>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
