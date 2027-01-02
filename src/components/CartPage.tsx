import { useState } from 'react';
import { ArrowRight, ShoppingBag, Trash2 } from 'lucide-react';
import { calculateOrderPricing, formatBdt } from '../shared/bd';
import type { CartItem, CouponItem, Locale, StoreSettings } from '../shared/types';
import { ProductVisual } from './ProductVisual';

interface CartPageProps {
  locale: Locale;
  items: CartItem[];
  coupons: CouponItem[];
  settings: StoreSettings;
  onUpdateQty: (variantId: string, delta: number) => void;
  onRemoveItem: (variantId: string) => void;
  onToggleSelect: (variantId: string) => void;
  onToggleSelectAll: (selected: boolean) => void;
  onApplyCouponAndCheckout: (couponCode: string) => void;
  onNavigate: (path: string) => void;
}

export function CartPage({
  locale,
  items,
  coupons,
  settings,
  onUpdateQty,
  onRemoveItem,
  onToggleSelect,
  onToggleSelectAll,
  onApplyCouponAndCheckout,
  onNavigate,
}: CartPageProps) {
  const [couponInput, setCouponInput] = useState('');
  const selectedItems = items.filter((i) => i.selected !== false);
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const totalWeightKg =
    selectedItems.reduce((sum, i) => sum + i.weightGrams * i.qty, 0) / 1000;

  const pricing = calculateOrderPricing({
    items: selectedItems,
    zone: 'inside_dhaka',
    district: settings.delivery.homeDistrict,
    paymentMethod: 'cod',
    couponCode: couponInput,
    dynamicCoupons: coupons,
    settings,
  });

  const trimmedCoupon = couponInput.trim().toUpperCase();
  const matchedCoupon = trimmedCoupon
    ? coupons.find((c) => c.code.toUpperCase() === trimmedCoupon)
    : undefined;
  const couponFeedback = (() => {
    if (!trimmedCoupon) return null;
    if (pricing.couponApplied && pricing.couponDiscountBdt > 0) {
      return {
        ok: true,
        text:
          locale === 'bn'
            ? `কুপন ${pricing.couponApplied} প্রয়োগ হয়েছে (-${formatBdt(pricing.couponDiscountBdt)})`
            : `Coupon ${pricing.couponApplied} applied (-${formatBdt(pricing.couponDiscountBdt)})`,
      };
    }
    if (!matchedCoupon) {
      return {
        ok: false,
        text: locale === 'bn' ? 'কুপন কোডটি সঠিক নয়।' : 'Invalid coupon code.',
      };
    }
    if (!matchedCoupon.active) {
      return {
        ok: false,
        text: locale === 'bn' ? 'এই কুপনটি বর্তমানে সক্রিয় নয়।' : 'This coupon is currently inactive.',
      };
    }
    if (pricing.subtotalBdt < matchedCoupon.minSubtotalBdt) {
      const needed = matchedCoupon.minSubtotalBdt - pricing.subtotalBdt;
      return {
        ok: false,
        text:
          locale === 'bn'
            ? `এই কুপনের জন্য ন্যূনতম ${formatBdt(matchedCoupon.minSubtotalBdt)} অর্ডার প্রয়োজন (আরও ${formatBdt(needed)} যোগ করুন)।`
            : `Minimum order of ${formatBdt(matchedCoupon.minSubtotalBdt)} required (add ${formatBdt(needed)} more).`,
      };
    }
    return null;
  })();

  if (items.length === 0) {
    return (
      <div className="max-w-[900px] mx-auto px-4 lg:px-6 py-16 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-[#E6F4F7] text-[#06718B] flex items-center justify-center">
          <ShoppingBag className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-[#11222B]">
          {locale === 'bn' ? 'আপনার শপিং কার্ট খালি' : 'Your shopping cart is empty'}
        </h1>
        <p className="text-xs text-[#5A6D78]">
          {locale === 'bn'
            ? 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারিতে ফ্যাশন, জুতা, ঘড়ি ও নিত্যপ্রয়োজনীয় পণ্য দেখুন।'
            : 'Explore ready-stock fashion, footwear, watches, and daily essentials with nationwide Cash on Delivery.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70]"
        >
          {locale === 'bn' ? 'কেনাকাটা শুরু করুন' : 'Start Shopping'}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      <div className="border-b border-[#E4EBF0] pb-4 flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#11222B]">Shopping Cart</h1>
          <p className="text-xs text-[#5A6D78] tabular-nums">
            {items.length} line items · {selectedItems.reduce((s, i) => s + i.qty, 0)} selected units
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="text-xs font-semibold text-[#06718B] hover:underline"
        >
          Continue Shopping
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start min-w-0">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden min-w-0">
          <div className="px-4 py-3 bg-[#F4F8FA] border-b border-[#E4EBF0] flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 font-semibold text-[#11222B] cursor-pointer">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={(e) => onToggleSelectAll(e.target.checked)}
                className="accent-[#06718B]"
              />
              Select All ({items.length})
            </label>
            <span className="text-[#5A6D78] tabular-nums">
              Est. weight: <strong>{totalWeightKg.toFixed(2)} kg</strong>
            </span>
          </div>

          <div className="divide-y divide-[#EEF3F6]">
            {items.map((item) => {
              const title = locale === 'bn' ? item.titleBn : item.titleEn;
              const isSelected = item.selected !== false;
              return (
                <div key={item.variantId} className="p-4 flex gap-3 sm:gap-4 items-start">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(item.variantId)}
                    aria-label={`Select ${title}`}
                    className="mt-2 accent-[#06718B]"
                  />
                  <a
                    href={`/product/${item.productSlug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/product/${item.productSlug}`);
                    }}
                    className="w-20 h-20 rounded-xl overflow-hidden bg-[#F3F6F8] shrink-0"
                  >
                    <ProductVisual src={item.imageUrl} alt={title} preset={item.visualPreset} />
                  </a>

                  <div className="flex-1 min-w-0 space-y-1">
                    <a
                      href={`/product/${item.productSlug}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(`/product/${item.productSlug}`);
                      }}
                      className="text-sm font-semibold text-[#11222B] hover:text-[#06718B] line-clamp-2"
                    >
                      {title}
                    </a>
                    <div className="text-xs text-[#6B7E89]">
                      {item.variantLabel} · {((item.weightGrams * item.qty) / 1000).toFixed(2)} kg
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <div className="flex items-center border border-[#D5DFE6] rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.variantId, -1)}
                          className="w-8 h-8 text-sm font-bold hover:bg-[#F4F6F8]"
                          aria-label="Decrease quantity"
                        >
                          -
                        </button>
                        <span className="w-9 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                        <button
                          type="button"
                          disabled={item.maxStockQty !== undefined && item.qty >= item.maxStockQty}
                          onClick={() => onUpdateQty(item.variantId, 1)}
                          className="w-8 h-8 text-sm font-bold hover:bg-[#F4F6F8] disabled:opacity-40"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-[#CF2345] tabular-nums">
                          {formatBdt(item.unitPriceBdt * item.qty - (item.comboDiscountBdt ?? 0))}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.variantId)}
                          aria-label={`Remove ${title}`}
                          className="p-1.5 text-[#8B9BA5] hover:text-[#CF2345]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Summary Panel */}
        <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4 lg:sticky lg:top-[116px] min-w-0">
          <h2 className="text-base font-bold text-[#11222B]">Order Summary</h2>
          <div className="space-y-2 text-xs text-[#425560] tabular-nums">
            <div className="flex justify-between">
              <span>Subtotal ({selectedItems.length} items)</span>
              <span className="font-semibold text-[#11222B]">{formatBdt(pricing.subtotalBdt)}</span>
            </div>
            {pricing.comboDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Combo Discount</span>
                <span>-{formatBdt(pricing.comboDiscountBdt)}</span>
              </div>
            )}
            {pricing.couponDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Coupon ({pricing.couponApplied})</span>
                <span>-{formatBdt(pricing.couponDiscountBdt)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Est. Delivery ({settings.delivery.homeDistrict})</span>
              <span>{pricing.deliveryFeeBdt === 0 ? 'Free' : formatBdt(pricing.deliveryFeeBdt)}</span>
            </div>
            {pricing.vatBdt > 0 && (
              <div className="flex justify-between">
                <span>VAT ({settings.payments.vatPct}%)</span>
                <span>{formatBdt(pricing.vatBdt)}</span>
              </div>
            )}
            <div className="border-t border-[#EEF3F6] pt-2.5 flex justify-between text-sm font-bold text-[#11222B]">
              <span>Estimated Total</span>
              <span className="text-[#CF2345]">{formatBdt(pricing.totalBdt)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cart-coupon" className="text-xs font-semibold text-[#11222B]">
              {locale === 'bn' ? 'প্রোমো / কুপন কোড' : 'Promo / Coupon Code'}
            </label>
            <input
              id="cart-coupon"
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder={locale === 'bn' ? 'কুপন কোড লিখুন' : 'Enter coupon code'}
              className="w-full px-3 py-2 rounded-lg border border-[#D5DFE6] text-xs font-mono"
            />
            {couponFeedback && (
              <p
                className={`text-[11px] font-medium ${
                  couponFeedback.ok ? 'text-emerald-700' : 'text-[#CF2345]'
                }`}
              >
                {couponFeedback.text}
              </p>
            )}
            {coupons.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {coupons.slice(0, 3).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setCouponInput(c.code)}
                    className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F4F8FA] text-[#06718B] hover:bg-[#E6F4F7]"
                  >
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={selectedItems.length === 0}
            onClick={() => onApplyCouponAndCheckout(couponInput)}
            className="w-full h-11 rounded-xl bg-[#CF2345] text-white text-sm font-semibold hover:bg-[#B21D3A] disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            Proceed to Checkout
            <ArrowRight className="w-4 h-4" />
          </button>
          <p className="text-[11px] text-[#6B7E89] text-center">
            Final delivery fee is calculated on your district at checkout.
            {settings.delivery.freeDeliveryEnabled && settings.delivery.freeDeliveryThresholdBdt > 0
              ? ` Free delivery over ${formatBdt(settings.delivery.freeDeliveryThresholdBdt)}.`
              : ''}
          </p>
        </aside>
      </div>
    </div>
  );
}
