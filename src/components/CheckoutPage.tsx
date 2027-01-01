import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { trackInitiateCheckout } from '../lib/analytics';
import { apiHeaders } from '../lib/clientStore';
import {
  calculateOrderPricing,
  formatBdt,
  validateAndNormalizeBdPhone,
} from '../shared/bd';
import { ALL_BD_DISTRICTS, resolveDeliveryRate } from '../shared/settings';
import type {
  ApiEnvelope,
  CartItem,
  CouponItem,
  OrderRecord,
  PaymentMethod,
  RiskAssessment,
  StoreSettings,
  UserAccount,
} from '../shared/types';
import { ProductVisual } from './ProductVisual';

const sortedDistricts = [...ALL_BD_DISTRICTS].sort((a, b) =>
  a.district.localeCompare(b.district)
);

interface CheckoutPageProps {
  items: CartItem[];
  coupons: CouponItem[];
  settings: StoreSettings;
  initialCoupon?: string;
  user: UserAccount | null;
  onOrderPlaced: (order: OrderRecord) => void;
  onNavigate: (path: string) => void;
}

export function CheckoutPage({
  items,
  coupons,
  settings,
  initialCoupon = '',
  user,
  onOrderPlaced,
  onNavigate,
}: CheckoutPageProps) {
  const activeItems = items.filter((i) => i.selected !== false);
  const initialDist = user?.addresses[0]?.district ?? settings.delivery.homeDistrict ?? 'Dhaka';
  const initialDistObj =
    ALL_BD_DISTRICTS.find((d) => d.district === initialDist) ?? ALL_BD_DISTRICTS[0]!;
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [district, setDistrict] = useState(initialDist);
  const [upazila, setUpazila] = useState(
    user?.addresses[0]?.upazila ?? initialDistObj.upazilas[0] ?? 'Sadar'
  );
  const [address, setAddress] = useState(user?.addresses[0]?.address ?? '');
  const [couponCode, setCouponCode] = useState(initialCoupon);
  const enabledMethods = (
    [
      { id: 'cod', enabled: settings.payments.codEnabled, title: 'Cash on Delivery', sub: 'Pay upon delivery' },
      {
        id: 'partial_cod',
        enabled: settings.payments.partialCodEnabled,
        title: 'Partial Advance COD',
        sub:
          settings.payments.partialCodAdvanceMode === 'fixed_amount'
            ? `Advance ${formatBdt(settings.payments.partialCodFixedAdvanceBdt)}`
            : 'Advance delivery fee',
      },
      {
        id: 'bkash',
        enabled: settings.payments.bkashEnabled,
        title: 'bKash MFS',
        sub: settings.payments.prepaidDiscountBdt > 0 ? `Save ${formatBdt(settings.payments.prepaidDiscountBdt)} instant` : 'Mobile payment',
      },
      {
        id: 'nagad',
        enabled: settings.payments.nagadEnabled,
        title: 'Nagad MFS',
        sub: settings.payments.prepaidDiscountBdt > 0 ? `Save ${formatBdt(settings.payments.prepaidDiscountBdt)} instant` : 'Mobile payment',
      },
      {
        id: 'sslcommerz',
        enabled: settings.payments.sslcommerzEnabled,
        title: 'Card / SSLCommerz',
        sub: settings.payments.prepaidDiscountBdt > 0 ? `Save ${formatBdt(settings.payments.prepaidDiscountBdt)} instant` : 'Cards & banking',
      },
    ] as const
  ).filter((m) => m.enabled);
  const defaultMethod: PaymentMethod = enabledMethods[0]?.id ?? 'cod';
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(defaultMethod);
  const [risk, setRisk] = useState<RiskAssessment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(null);
  const [honeypot, setHoneypot] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  // Regenerate idempotencyKey only when the cart contents change
  const cartSignature = activeItems.map((i) => `${i.variantId}:${i.qty}`).join('|');
  useEffect(() => {
    setIdempotencyKey(`chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }, [cartSignature]);

  useEffect(() => {
    if (activeItems.length > 0) {
      const subtotal = activeItems.reduce((sum, i) => sum + i.unitPriceBdt * i.qty, 0);
      trackInitiateCheckout(activeItems, subtotal);
    }
  }, [cartSignature]);

  const selectedDistrictObj =
    ALL_BD_DISTRICTS.find((d) => d.district === district) ?? ALL_BD_DISTRICTS[0]!;
  const effectiveMethod: PaymentMethod = enabledMethods.some((m) => m.id === paymentMethod)
    ? paymentMethod
    : defaultMethod;
  const resolvedRate = resolveDeliveryRate({
    district,
    weightKg: Math.max(0.1, activeItems.reduce((sum, i) => sum + i.weightGrams * i.qty, 0) / 1000),
    subtotalBdt: activeItems.reduce((sum, i) => sum + i.unitPriceBdt * i.qty, 0),
    freeDeliveryFlag: activeItems.some((i) => i.freeDelivery),
    settings,
  });

  const pricing = calculateOrderPricing({
    items: activeItems,
    zone: resolvedRate.zone,
    district,
    paymentMethod: effectiveMethod,
    couponCode,
    requirePartialAdvance: settings.payments.codRiskCheckEnabled && risk?.requirePartialAdvance,
    dynamicCoupons: coupons,
    settings,
  });

  // Debounced incomplete checkout capture + live risk score check
  useEffect(() => {
    const parsed = validateAndNormalizeBdPhone(phone);
    if (!parsed.valid || activeItems.length === 0) return;

    const timer = setTimeout(() => {
      void fetch('/api/v1/checkout/incomplete', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({
          sessionId: `web-${parsed.local}`,
          phone: parsed.local,
          customerName: name || 'Guest Shopper',
          district,
          upazila,
          address,
          items: activeItems,
          estimatedTotalBdt: pricing.totalBdt,
        }),
      });

      void fetch('/api/v1/risk-check', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ phone: parsed.local, orderTotalBdt: pricing.subtotalBdt }),
      })
        .then((r) => r.json() as Promise<ApiEnvelope<RiskAssessment>>)
        .then((json) => {
          if (json.success && json.data) setRisk(json.data);
        });
    }, 550);

    return () => clearTimeout(timer);
  }, [phone, name, district, upazila, address, pricing.subtotalBdt, pricing.totalBdt, activeItems.length]);

  if (confirmedOrder) {
    return (
      <div className="max-w-[680px] mx-auto px-4 lg:px-6 py-10">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-5 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-[#11222B]">Order Confirmed!</h1>
            <p className="text-sm text-[#5A6D78]">
              Order No: <strong className="font-mono text-[#06718B]">{confirmedOrder.orderNo}</strong>
            </p>
          </div>
          <div className="bg-[#F4F8FA] rounded-xl p-4 text-left text-xs space-y-1.5 tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">Recipient</span>
              <span className="font-semibold text-[#11222B]">{confirmedOrder.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">Mobile</span>
              <span className="font-mono">{confirmedOrder.phone}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">Delivery Address</span>
              <span className="text-right max-w-[260px]">
                {confirmedOrder.address}, {confirmedOrder.upazila}, {confirmedOrder.district}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">Payment Method</span>
              <span className="uppercase font-semibold">{confirmedOrder.paymentMethod.replace('_', ' ')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">Payment Status</span>
              <span className={`uppercase font-semibold ${confirmedOrder.paymentStatus === 'paid' ? 'text-emerald-700' : confirmedOrder.paymentStatus === 'pending_verification' ? 'text-amber-700' : 'text-[#5A6D78]'}`}>
                {confirmedOrder.paymentStatus.replaceAll('_', ' ')}
              </span>
            </div>
            <div className="border-t border-[#DCE5EB] pt-2 flex justify-between text-sm font-bold">
              <span>Payable Total</span>
              <span className="text-[#CF2345]">{formatBdt(confirmedOrder.totalBdt)}</span>
            </div>
          </div>
          {confirmedOrder.paymentStatus === 'pending_verification' && confirmedOrder.paymentGatewayNote && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-left leading-relaxed">
              <strong>Payment Verification Pending:</strong> {confirmedOrder.paymentGatewayNote}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(`/track`)}
              className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
            >
              Track Shipment
            </button>
            {user && (
              <button
                type="button"
                onClick={() => onNavigate('/account/orders')}
                className="px-5 py-2.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
              >
                My Orders
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-5 py-2.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeItems.length === 0) {
    return (
      <div className="max-w-[700px] mx-auto px-4 lg:px-6 py-16 text-center space-y-4">
        <h1 className="text-xl font-bold text-[#11222B]">No items selected for checkout</h1>
        <button
          type="button"
          onClick={() => onNavigate('/cart')}
          className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold"
        >
          Return to Cart
        </button>
      </div>
    );
  }

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/checkout', {
        method: 'POST',
        credentials: 'include',
        headers: apiHeaders({ 'Idempotency-Key': idempotencyKey }),
        body: JSON.stringify({
          idempotencyKey,
          website: honeypot,
          channel: 'storefront',
          customerName: name,
          phone,
          district,
          upazila,
          address,
          paymentMethod: effectiveMethod,
          couponCode,
          items: activeItems,
        }),
      });
      const json = (await res.json()) as ApiEnvelope<{ order: OrderRecord }>;
      if (!json.success || !json.data) {
        setError(json.error?.message ?? 'Order could not be placed.');
        return;
      }
      setConfirmedOrder(json.data.order);
      onOrderPlaced(json.data.order);
    } catch {
      setError('Network error. Please retry placing your order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      <div className="border-b border-[#E4EBF0] pb-4">
        <h1 className="text-2xl font-bold text-[#11222B]">1-Page Checkout (Bangladesh)</h1>
        <p className="text-xs text-[#5A6D78]">
          Atomic stock reservation · Anti-fraud courier check · bKash, Nagad &amp; Cash on Delivery
        </p>
      </div>

      <form onSubmit={handlePlaceOrder} className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="sr-only"
          aria-hidden="true"
        />
        <div className="space-y-5">
          {/* Saved Address Quick Picker */}
          {user && user.addresses.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
              <div className="text-sm font-bold text-[#11222B]">Saved Addresses</div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {user.addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setName(addr.recipientName);
                      setPhone(addr.phone);
                      setDistrict(addr.district);
                      setUpazila(addr.upazila);
                      setAddress(addr.address);
                    }}
                    className="p-3 rounded-xl border border-[#D5DFE6] hover:border-[#06718B] text-left text-xs space-y-0.5"
                  >
                    <div className="font-bold text-[#06718B]">{addr.label}</div>
                    <div className="text-[#11222B]">{addr.address}</div>
                    <div className="text-[#6B7E89]">
                      {addr.upazila}, {addr.district} · {addr.phone}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Recipient Details */}
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4">
            <h2 className="text-base font-bold text-[#11222B]">Delivery Information</h2>
            <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
              <div className="space-y-1">
                <label htmlFor="chk-name" className="font-semibold text-[#2B3E48]">Full Name</label>
                <input
                  id="chk-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Tanvir Ahmed"
                  className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="chk-phone" className="font-semibold text-[#2B3E48]">BD Mobile Number</label>
                <input
                  id="chk-phone"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="chk-district" className="font-semibold text-[#2B3E48]">District</label>
                <select
                  id="chk-district"
                  value={district}
                  onChange={(e) => {
                    const nextDist = e.target.value;
                    setDistrict(nextDist);
                    const found = ALL_BD_DISTRICTS.find((d) => d.district === nextDist);
                    if (found?.upazilas[0]) setUpazila(found.upazilas[0]);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district} ({d.division})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="chk-upazila" className="font-semibold text-[#2B3E48]">Area / Upazila</label>
                <select
                  id="chk-upazila"
                  value={upazila}
                  onChange={(e) => setUpazila(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
                >
                  {selectedDistrictObj.upazilas.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1 text-xs">
              <label htmlFor="chk-address" className="font-semibold text-[#2B3E48]">House, Road &amp; Landmark</label>
              <textarea
                id="chk-address"
                required
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House 18, Road 7/A, near Satmasjid Road"
                className="w-full p-3 rounded-lg border border-[#D5DFE6]"
              />
            </div>

            {risk && (risk.requirePartialAdvance || risk.level === 'blocked' || risk.level === 'high') && (
              <div className="p-3 rounded-xl text-xs flex items-start gap-2.5 bg-amber-50 text-amber-900 border border-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-semibold">
                    {risk.level === 'blocked'
                      ? 'Cash on Delivery unavailable for this number'
                      : 'Partial delivery advance required for this order'}
                  </div>
                  <div>{risk.reasons[0]}</div>
                </div>
              </div>
            )}
          </div>

          {/* Payment Method */}
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
            <h2 className="text-base font-bold text-[#11222B]">Payment Method</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {enabledMethods.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    effectiveMethod === pm.id
                      ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B]'
                      : 'bg-white border-[#D5DFE6] text-[#425560]'
                  }`}
                >
                  <div className="font-bold">{pm.title}</div>
                  <div className="text-[11px] opacity-80">{pm.sub}</div>
                </button>
              ))}
            </div>
            {(effectiveMethod === 'bkash' || effectiveMethod === 'nagad' || effectiveMethod === 'partial_cod') && (
              <div className="p-3 rounded-xl bg-[#F4F8FA] border border-[#DCE5EB] text-xs text-[#2B3E48] space-y-1">
                {settings.payments.bkashMerchantNumber && (effectiveMethod === 'bkash' || effectiveMethod === 'partial_cod') && (
                  <div><strong>bKash Number:</strong> <span className="font-mono">{settings.payments.bkashMerchantNumber}</span></div>
                )}
                {settings.payments.nagadMerchantNumber && (effectiveMethod === 'nagad' || effectiveMethod === 'partial_cod') && (
                  <div><strong>Nagad Number:</strong> <span className="font-mono">{settings.payments.nagadMerchantNumber}</span></div>
                )}
                {settings.payments.paymentInstructionNote && (
                  <p className="text-[#5A6D78]">{settings.payments.paymentInstructionNote}</p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Summary */}
        <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4 lg:sticky lg:top-[116px]">
          <h2 className="text-base font-bold text-[#11222B]">Order Review</h2>
          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {activeItems.map((item) => (
              <div key={item.variantId} className="flex items-center gap-2.5 text-xs">
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#F3F6F8] shrink-0">
                  <ProductVisual src={item.imageUrl} alt={item.titleEn} preset={item.visualPreset} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[#11222B] truncate">{item.titleEn}</div>
                  <div className="text-[#6B7E89]">
                    {item.variantLabel} × {item.qty}
                  </div>
                </div>
                <span className="font-bold tabular-nums shrink-0">
                  {formatBdt(item.unitPriceBdt * item.qty)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder={
                coupons.some((c) => c.active)
                  ? `Coupon code (${coupons
                      .filter((c) => c.active)
                      .slice(0, 2)
                      .map((c) => c.code)
                      .join(' / ')})`
                  : 'Enter coupon code'
              }
              className="w-full px-3 py-2 rounded-lg border border-[#D5DFE6] text-xs font-mono"
            />
          </div>

          <div className="space-y-1.5 text-xs text-[#425560] tabular-nums border-t border-[#EEF3F6] pt-3">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatBdt(pricing.subtotalBdt)}</span>
            </div>
            {pricing.comboDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Combo Savings</span>
                <span>-{formatBdt(pricing.comboDiscountBdt)}</span>
              </div>
            )}
            {pricing.couponDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Coupon ({pricing.couponApplied})</span>
                <span>-{formatBdt(pricing.couponDiscountBdt)}</span>
              </div>
            )}
            {pricing.prepaidDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Prepaid MFS Bonus</span>
                <span>-{formatBdt(pricing.prepaidDiscountBdt)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span>{resolvedRate.labelEn}</span>
              <span>{pricing.deliveryFeeBdt === 0 ? 'Free' : formatBdt(pricing.deliveryFeeBdt)}</span>
            </div>
            {pricing.vatBdt > 0 && (
              <div className="flex justify-between">
                <span>VAT ({settings.payments.vatPct}%)</span>
                <span>{formatBdt(pricing.vatBdt)}</span>
              </div>
            )}
            <div className="border-t border-[#EEF3F6] pt-2.5 flex justify-between text-base font-bold text-[#11222B]">
              <span>Total</span>
              <span className="text-[#CF2345]">{formatBdt(pricing.totalBdt)}</span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-[#CF2345] text-white text-sm font-bold hover:bg-[#B21D3A] disabled:opacity-50"
          >
            {submitting ? 'Confirming Order...' : `Place Order · ${formatBdt(pricing.totalBdt)}`}
          </button>
        </aside>
      </form>
    </div>
  );
}
