import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Copy, ShieldAlert } from 'lucide-react';
import { trackInitiateCheckout } from '../lib/analytics';
import { apiFetch } from '../lib/clientStore';
import {
  calculateOrderPricing,
  computeComboDiscountForQty,
  formatBdt,
  validateAndNormalizeBdPhone,
} from '../shared/bd';
import { ALL_BD_DISTRICTS, resolveDeliveryRate } from '../shared/settings';
import type {
  ApiEnvelope,
  CartItem,
  CouponItem,
  Locale,
  OrderRecord,
  PaymentMethod,
  RiskAssessment,
  StoreSettings,
  UserAccount,
} from '../shared/types';
import { ProductVisual } from './ProductVisual';
import { TurnstileWidget } from './TurnstileWidget';

const sortedDistricts = [...ALL_BD_DISTRICTS].sort((a, b) =>
  a.district.localeCompare(b.district)
);

interface CheckoutPageProps {
  locale?: Locale;
  items: CartItem[];
  coupons: CouponItem[];
  settings: StoreSettings;
  initialCoupon?: string;
  user: UserAccount | null;
  turnstileSiteKey?: string | null;
  onOrderPlaced: (order: OrderRecord) => void;
  onNavigate: (path: string) => void;
}

export function CheckoutPage({
  locale = 'en',
  items,
  coupons,
  settings,
  initialCoupon = '',
  user,
  turnstileSiteKey,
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
  const [paymentGatewayNote, setPaymentGatewayNote] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [copiedOrderNo, setCopiedOrderNo] = useState(false);

  // Track which fields the user manually edited so async profile hydrate doesn't clobber them
  const dirtyRef = useRef({
    name: false,
    phone: false,
    district: false,
    upazila: false,
    address: false,
  });

  useEffect(() => {
    if (!user) return;
    const defaultAddr = user.addresses.find((a) => a.isDefault) ?? user.addresses[0];
    if (!dirtyRef.current.name && !name && (defaultAddr?.recipientName || user.name)) {
      setName(defaultAddr?.recipientName || user.name);
    }
    if (!dirtyRef.current.phone && !phone && (defaultAddr?.phone || user.phone)) {
      setPhone(defaultAddr?.phone || user.phone);
    }
    if (!dirtyRef.current.district && defaultAddr?.district) {
      setDistrict(defaultAddr.district);
      if (!dirtyRef.current.upazila && defaultAddr.upazila) {
        setUpazila(defaultAddr.upazila);
      }
    }
    if (!dirtyRef.current.address && !address && defaultAddr?.address) {
      setAddress(defaultAddr.address);
    }
  }, [user]);

  const enabledMethods = (
    [
      {
        id: 'cod',
        enabled: settings.payments.codEnabled,
        title: locale === 'bn' ? 'ক্যাশ অন ডেলিভারি' : 'Cash on Delivery',
        sub: locale === 'bn' ? 'পণ্য হাতে পেয়ে পেমেন্ট' : 'Pay upon delivery',
      },
      {
        id: 'partial_cod',
        enabled: settings.payments.partialCodEnabled,
        title: locale === 'bn' ? 'আংশিক অগ্রিম COD' : 'Partial Advance COD',
        sub:
          settings.payments.partialCodAdvanceMode === 'fixed_amount'
            ? `${locale === 'bn' ? 'অগ্রিম' : 'Advance'} ${formatBdt(settings.payments.partialCodFixedAdvanceBdt)}`
            : locale === 'bn'
              ? 'ডেলিভারি চার্জ অগ্রিম'
              : 'Advance delivery fee',
      },
      {
        id: 'bkash',
        enabled: settings.payments.bkashEnabled,
        title: 'bKash MFS',
        sub:
          settings.payments.prepaidDiscountBdt > 0
            ? `${locale === 'bn' ? 'সাশ্রয়' : 'Save'} ${formatBdt(settings.payments.prepaidDiscountBdt)}`
            : locale === 'bn'
              ? 'মোবাইল পেমেন্ট'
              : 'Mobile payment',
      },
      {
        id: 'nagad',
        enabled: settings.payments.nagadEnabled,
        title: 'Nagad MFS',
        sub:
          settings.payments.prepaidDiscountBdt > 0
            ? `${locale === 'bn' ? 'সাশ্রয়' : 'Save'} ${formatBdt(settings.payments.prepaidDiscountBdt)}`
            : locale === 'bn'
              ? 'মোবাইল পেমেন্ট'
              : 'Mobile payment',
      },
      {
        id: 'sslcommerz',
        enabled: settings.payments.sslcommerzEnabled,
        title: 'Card / SSLCommerz',
        sub:
          settings.payments.prepaidDiscountBdt > 0
            ? `${locale === 'bn' ? 'সাশ্রয়' : 'Save'} ${formatBdt(settings.payments.prepaidDiscountBdt)}`
            : locale === 'bn'
              ? 'কার্ড ও ব্যাংকিং'
              : 'Cards & banking',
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
  const hasFreeDeliveryItem = activeItems.some(
    (i) => Boolean(i.freeDelivery) || Boolean(computeComboDiscountForQty(i.comboTiers, i.qty).freeDelivery)
  );
  const netItemsSubtotal = Math.max(
    0,
    activeItems.reduce(
      (sum, i) =>
        sum +
        i.unitPriceBdt * i.qty -
        (i.comboTiers
          ? computeComboDiscountForQty(i.comboTiers, i.qty).comboDiscountBdt
          : (i.comboDiscountBdt ?? 0)),
      0
    )
  );
  const resolvedRate = resolveDeliveryRate({
    district,
    weightKg: Math.max(0.1, activeItems.reduce((sum, i) => sum + i.weightGrams * i.qty, 0) / 1000),
    subtotalBdt: netItemsSubtotal,
    freeDeliveryFlag: hasFreeDeliveryItem,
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

  const advanceRequiredBdt = pricing.advanceRequiredBdt;
  const cashDueOnDeliveryBdt = Math.max(0, pricing.totalBdt - advanceRequiredBdt);
  const phoneCheck = phone.trim() ? validateAndNormalizeBdPhone(phone) : null;

  const trimmedCoupon = couponCode.trim().toUpperCase();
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
            ? `ন্যূনতম ${formatBdt(matchedCoupon.minSubtotalBdt)} অর্ডার প্রয়োজন (আরও ${formatBdt(needed)} যোগ করুন)।`
            : `Minimum order of ${formatBdt(matchedCoupon.minSubtotalBdt)} required (add ${formatBdt(needed)} more).`,
      };
    }
    return null;
  })();

  // Debounced incomplete checkout capture + live risk score check
  useEffect(() => {
    const parsed = validateAndNormalizeBdPhone(phone);
    if (!parsed.valid || activeItems.length === 0) return;

    const timer = setTimeout(() => {
      void apiFetch('/api/v1/checkout/incomplete', {
        method: 'POST',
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
      }).catch(() => undefined);

      void apiFetch('/api/v1/risk-check', {
        method: 'POST',
        body: JSON.stringify({
          phone: parsed.local,
          orderTotalBdt: Math.max(0, pricing.subtotalBdt - pricing.comboDiscountBdt - pricing.couponDiscountBdt),
        }),
      })
        .then((r) => r.json() as Promise<ApiEnvelope<RiskAssessment>>)
        .then((json) => {
          if (json.success && json.data) setRisk(json.data);
        })
        .catch(() => undefined);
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
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold text-[#11222B]">
              {locale === 'bn' ? 'অর্ডার কনফার্ম হয়েছে!' : 'Order Confirmed!'}
            </h1>
            <div className="flex items-center justify-center gap-2 text-sm text-[#5A6D78]">
              <span>
                {locale === 'bn' ? 'অর্ডার নম্বর:' : 'Order No:'}{' '}
                <strong className="font-mono text-[#06718B]">{confirmedOrder.orderNo}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(confirmedOrder.orderNo);
                  setCopiedOrderNo(true);
                  setTimeout(() => setCopiedOrderNo(false), 2000);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#D5DFE6] bg-[#F4F8FA] text-[11px] font-semibold text-[#06718B] hover:bg-[#E6F4F7]"
              >
                <Copy className="w-3 h-3" />
                {copiedOrderNo
                  ? locale === 'bn'
                    ? 'কপি হয়েছে!'
                    : 'Copied!'
                  : locale === 'bn'
                    ? 'কপি'
                    : 'Copy'}
              </button>
            </div>
          </div>
          <div className="bg-[#F4F8FA] rounded-xl p-4 text-left text-xs space-y-1.5 tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">{locale === 'bn' ? 'প্রাপক' : 'Recipient'}</span>
              <span className="font-semibold text-[#11222B]">{confirmedOrder.customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">{locale === 'bn' ? 'মোবাইল' : 'Mobile'}</span>
              <span className="font-mono">{confirmedOrder.phone}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A6D78] shrink-0">{locale === 'bn' ? 'ডেলিভারি ঠিকানা' : 'Delivery Address'}</span>
              <span className="text-right max-w-[260px]">
                {confirmedOrder.address}, {confirmedOrder.upazila}, {confirmedOrder.district}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">{locale === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}</span>
              <span className="uppercase font-semibold">{confirmedOrder.paymentMethod.replace('_', ' ')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6D78]">{locale === 'bn' ? 'পেমেন্ট স্ট্যাটাস' : 'Payment Status'}</span>
              <span
                className={`uppercase font-semibold ${
                  confirmedOrder.paymentStatus === 'paid'
                    ? 'text-emerald-700'
                    : confirmedOrder.paymentStatus === 'pending_verification'
                      ? 'text-amber-700'
                      : 'text-[#5A6D78]'
                }`}
              >
                {confirmedOrder.paymentStatus.replaceAll('_', ' ')}
              </span>
            </div>
            <div className="border-t border-[#DCE5EB] pt-2 flex justify-between text-sm font-bold">
              <span>{locale === 'bn' ? 'মোট প্রদেয়' : 'Payable Total'}</span>
              <span className="text-[#CF2345]">{formatBdt(confirmedOrder.totalBdt)}</span>
            </div>
            {confirmedOrder.advanceRequiredBdt > 0 && (
              <>
                <div className="flex justify-between text-[#06718B] font-semibold">
                  <span>{locale === 'bn' ? 'এখন অগ্রিম প্রদেয়' : 'Advance Payable Now'}</span>
                  <span>{formatBdt(confirmedOrder.advanceRequiredBdt)}</span>
                </div>
                <div className="flex justify-between text-[#425560]">
                  <span>{locale === 'bn' ? 'ডেলিভারিতে প্রদেয়' : 'Cash Due on Delivery'}</span>
                  <span>
                    {formatBdt(Math.max(0, confirmedOrder.totalBdt - confirmedOrder.advanceRequiredBdt))}
                  </span>
                </div>
              </>
            )}
          </div>
          {confirmedOrder.paymentStatus === 'pending_verification' && confirmedOrder.paymentGatewayNote && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-left leading-relaxed">
              <strong>{locale === 'bn' ? 'পেমেন্ট ভেরিফিকেশন নোট:' : 'Payment Reference:'}</strong>{' '}
              {confirmedOrder.paymentGatewayNote}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate(`/track?orderNo=${encodeURIComponent(confirmedOrder.orderNo)}`)}
              className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
            >
              {locale === 'bn' ? 'অর্ডার ট্র্যাক করুন' : 'Track Shipment'}
            </button>
            {user && (
              <button
                type="button"
                onClick={() => onNavigate('/account/orders')}
                className="px-5 py-2.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
              >
                {locale === 'bn' ? 'আমার অর্ডারসমূহ' : 'My Orders'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-5 py-2.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
            >
              {locale === 'bn' ? 'হোমে ফিরে যান' : 'Back to Home'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeItems.length === 0) {
    return (
      <div className="max-w-[700px] mx-auto px-4 lg:px-6 py-16 text-center space-y-4">
        <h1 className="text-xl font-bold text-[#11222B]">
          {locale === 'bn' ? 'চেকআউটের জন্য কোনো পণ্য নির্বাচিত নেই' : 'No items selected for checkout'}
        </h1>
        <button
          type="button"
          onClick={() => onNavigate('/cart')}
          className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold"
        >
          {locale === 'bn' ? 'কার্টে ফিরে যান' : 'Return to Cart'}
        </button>
      </div>
    );
  }

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validateAndNormalizeBdPhone(phone).valid) {
      setError(
        locale === 'bn'
          ? '১১ সংখ্যার সঠিক বাংলাদেশি মোবাইল নম্বর দিন (013–019)।'
          : 'Please enter a valid 11-digit BD mobile number (013–019).'
      );
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setError(
        locale === 'bn'
          ? 'অনুগ্রহ করে সিকিউরিটি ভেরিফিকেশন সম্পন্ন করুন।'
          : 'Please complete the security verification first.'
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/v1/checkout', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          idempotencyKey,
          website: honeypot,
          ...(turnstileToken ? { turnstileToken } : {}),
          channel: 'storefront',
          customerName: name,
          phone,
          district,
          upazila,
          address,
          paymentMethod: effectiveMethod,
          couponCode,
          ...(paymentGatewayNote.trim() ? { paymentGatewayNote: paymentGatewayNote.trim() } : {}),
          items: activeItems.map((i) => ({ variantId: i.variantId, qty: i.qty })),
        }),
      });
      const json = (await res.json()) as ApiEnvelope<{ order: OrderRecord }>;
      if (!json.success || !json.data) {
        setError(json.error?.message ?? 'Order could not be placed.');
        setTurnstileResetKey((k) => k + 1);
        return;
      }
      setConfirmedOrder(json.data.order);
      onOrderPlaced(json.data.order);
    } catch {
      setError(
        locale === 'bn'
          ? 'নেটওয়ার্ক ত্রুটি। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Network error. Please retry placing your order.'
      );
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      <div className="border-b border-[#E4EBF0] pb-4">
        <h1 className="text-2xl font-bold text-[#11222B]">
          {locale === 'bn' ? 'দ্রুত চেকআউট (বাংলাদেশ)' : 'Fast Checkout (Bangladesh)'}
        </h1>
        <p className="text-xs text-[#5A6D78]">
          {locale === 'bn'
            ? 'সারা বাংলাদেশে নিরাপদ ডেলিভারি · বিকাশ, নগদ ও ক্যাশ অন ডেলিভারি'
            : 'Secure nationwide delivery · bKash, Nagad & Cash on Delivery'}
        </p>
      </div>

      <form
        onSubmit={handlePlaceOrder}
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-5 sm:gap-6 items-start w-full min-w-0"
      >
        <div className="space-y-5 min-w-0">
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
          {/* Saved Address Quick Picker */}
          {user && user.addresses.length > 0 && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 sm:p-5 space-y-3 min-w-0">
              <div className="text-sm font-bold text-[#11222B]">
                {locale === 'bn' ? 'সেভ করা ঠিকানা' : 'Saved Addresses'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {user.addresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      dirtyRef.current = {
                        name: true,
                        phone: true,
                        district: true,
                        upazila: true,
                        address: true,
                      };
                      setName(addr.recipientName);
                      setPhone(addr.phone);
                      setDistrict(addr.district);
                      setUpazila(addr.upazila);
                      setAddress(addr.address);
                    }}
                    className="p-3 rounded-xl border border-[#D5DFE6] hover:border-[#06718B] text-left text-xs space-y-0.5 min-w-0 transition-colors"
                  >
                    <div className="font-bold text-[#06718B]">{addr.label}</div>
                    <div className="text-[#11222B] break-words">{addr.address}</div>
                    <div className="text-[#6B7E89] break-words">
                      {addr.upazila}, {addr.district} · {addr.phone}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Recipient Details */}
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 sm:p-5 space-y-4 min-w-0">
            <h2 className="text-base font-bold text-[#11222B]">
              {locale === 'bn' ? 'ডেলিভারি তথ্য' : 'Delivery Information'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="space-y-1 min-w-0">
                <label htmlFor="chk-name" className="font-semibold text-[#2B3E48]">
                  {locale === 'bn' ? 'পূর্ণ নাম' : 'Full Name'}
                </label>
                <input
                  id="chk-name"
                  required
                  value={name}
                  onChange={(e) => {
                    dirtyRef.current.name = true;
                    setName(e.target.value);
                  }}
                  placeholder={locale === 'bn' ? 'যেমন: তানভীর আহমেদ' : 'e.g. Tanvir Ahmed'}
                  className="w-full min-w-0 h-10 px-3 rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B] focus:ring-2 focus:ring-[#06718B]/15"
                />
              </div>
              <div className="space-y-1 min-w-0">
                <label htmlFor="chk-phone" className="font-semibold text-[#2B3E48]">
                  {locale === 'bn' ? 'বাংলাদেশি মোবাইল নম্বর' : 'BD Mobile Number'}
                </label>
                <input
                  id="chk-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => {
                    dirtyRef.current.phone = true;
                    setPhone(e.target.value);
                  }}
                  placeholder="01XXXXXXXXX"
                  className={`w-full min-w-0 h-10 px-3 rounded-lg border font-mono focus:outline-none focus:ring-2 ${
                    phoneCheck
                      ? phoneCheck.valid
                        ? 'border-emerald-500 focus:ring-emerald-500/15'
                        : 'border-[#CF2345] focus:ring-[#CF2345]/15'
                      : 'border-[#D5DFE6] focus:border-[#06718B] focus:ring-[#06718B]/15'
                  }`}
                />
                {phoneCheck && (
                  <p
                    className={`text-[11px] font-medium ${
                      phoneCheck.valid ? 'text-emerald-700' : 'text-[#CF2345]'
                    }`}
                  >
                    {phoneCheck.valid
                      ? locale === 'bn'
                        ? 'সঠিক বাংলাদেশি মোবাইল নম্বর'
                        : 'Valid BD mobile number'
                      : locale === 'bn'
                        ? '১১ সংখ্যার সঠিক মোবাইল নম্বর দিন (013–019)'
                        : 'Enter an 11-digit BD number (013–019)'}
                  </p>
                )}
              </div>
              <div className="space-y-1 min-w-0">
                <label htmlFor="chk-district" className="font-semibold text-[#2B3E48]">
                  {locale === 'bn' ? 'জেলা' : 'District'}
                </label>
                <select
                  id="chk-district"
                  value={district}
                  onChange={(e) => {
                    dirtyRef.current.district = true;
                    dirtyRef.current.upazila = true;
                    const nextDist = e.target.value;
                    setDistrict(nextDist);
                    const found = ALL_BD_DISTRICTS.find((d) => d.district === nextDist);
                    if (found?.upazilas[0]) setUpazila(found.upazilas[0]);
                  }}
                  className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white focus:outline-none focus:border-[#06718B] focus:ring-2 focus:ring-[#06718B]/15"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district} ({d.division})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 min-w-0">
                <label htmlFor="chk-upazila" className="font-semibold text-[#2B3E48]">
                  {locale === 'bn' ? 'এলাকা / উপজেলা' : 'Area / Upazila'}
                </label>
                <select
                  id="chk-upazila"
                  value={upazila}
                  onChange={(e) => {
                    dirtyRef.current.upazila = true;
                    setUpazila(e.target.value);
                  }}
                  className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white focus:outline-none focus:border-[#06718B] focus:ring-2 focus:ring-[#06718B]/15"
                >
                  {selectedDistrictObj.upazilas.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1 text-xs min-w-0">
              <label htmlFor="chk-address" className="font-semibold text-[#2B3E48]">
                {locale === 'bn' ? 'বাসা, রোড ও পরিচিত স্থান' : 'House, Road & Landmark'}
              </label>
              <textarea
                id="chk-address"
                required
                rows={2}
                value={address}
                onChange={(e) => {
                  dirtyRef.current.address = true;
                  setAddress(e.target.value);
                }}
                placeholder={
                  locale === 'bn'
                    ? 'বাসা ১৮, রোড ৭/এ, সাতমসজিদ রোডের পাশে'
                    : 'House 18, Road 7/A, near Satmasjid Road'
                }
                className="w-full min-w-0 p-3 rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B] focus:ring-2 focus:ring-[#06718B]/15"
              />
            </div>

            {risk && (risk.requirePartialAdvance || risk.level === 'blocked' || risk.level === 'high') && (
              <div className="p-3 rounded-xl text-xs flex items-start gap-2.5 bg-amber-50 text-amber-900 border border-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold">
                    {risk.level === 'blocked'
                      ? locale === 'bn'
                        ? 'এই নম্বরে ক্যাশ অন ডেলিভারি প্রযোজ্য নয়'
                        : 'Cash on Delivery unavailable for this number'
                      : locale === 'bn'
                        ? 'এই অর্ডারের জন্য আংশিক ডেলিভারি অগ্রিম প্রয়োজন'
                        : 'Partial delivery advance required for this order'}
                  </div>
                  <div className="break-words">{risk.reasons[0]}</div>
                </div>
              </div>
            )}
          </div>

          {/* Payment Method */}
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 sm:p-5 space-y-3 min-w-0">
            <h2 className="text-base font-bold text-[#11222B]">
              {locale === 'bn' ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {enabledMethods.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`p-3 rounded-xl border text-left transition-colors min-w-0 ${
                    effectiveMethod === pm.id
                      ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B] ring-1 ring-[#06718B]/30'
                      : 'bg-white border-[#D5DFE6] text-[#425560] hover:border-[#06718B]/50'
                  }`}
                >
                  <div className="font-bold">{pm.title}</div>
                  <div className="text-[11px] opacity-80">{pm.sub}</div>
                </button>
              ))}
            </div>
            {(effectiveMethod === 'bkash' ||
              effectiveMethod === 'nagad' ||
              effectiveMethod === 'partial_cod' ||
              (settings.payments.codRiskCheckEnabled && Boolean(risk?.requirePartialAdvance))) && (
              <div className="p-3.5 rounded-xl bg-[#F4F8FA] border border-[#DCE5EB] text-xs text-[#2B3E48] space-y-2.5">
                {settings.payments.bkashMerchantNumber &&
                  (effectiveMethod === 'bkash' ||
                    effectiveMethod === 'partial_cod' ||
                    Boolean(risk?.requirePartialAdvance)) && (
                    <div className="break-words">
                      <strong>bKash Number:</strong>{' '}
                      <span className="font-mono">{settings.payments.bkashMerchantNumber}</span>
                    </div>
                  )}
                {settings.payments.nagadMerchantNumber &&
                  (effectiveMethod === 'nagad' ||
                    effectiveMethod === 'partial_cod' ||
                    Boolean(risk?.requirePartialAdvance)) && (
                    <div className="break-words">
                      <strong>Nagad Number:</strong>{' '}
                      <span className="font-mono">{settings.payments.nagadMerchantNumber}</span>
                    </div>
                  )}
                {settings.payments.paymentInstructionNote && (
                  <p className="text-[#5A6D78] break-words">{settings.payments.paymentInstructionNote}</p>
                )}
                <div className="space-y-1 pt-1">
                  <label htmlFor="chk-trx" className="font-semibold text-[#11222B]">
                    {locale === 'bn'
                      ? 'সেন্ডার নম্বর / ট্রানজেকশন আইডি (ঐচ্ছিক)'
                      : 'Sender Number / Transaction ID (Optional)'}
                  </label>
                  <input
                    id="chk-trx"
                    type="text"
                    value={paymentGatewayNote}
                    onChange={(e) => setPaymentGatewayNote(e.target.value)}
                    placeholder={
                      locale === 'bn'
                        ? 'যেমন: 017XXXXXXXX / TrxID 9AB23C...'
                        : 'e.g. 017XXXXXXXX / TrxID 9AB23C...'
                    }
                    className="w-full min-w-0 h-9 px-3 rounded-lg border border-[#D5DFE6] bg-white font-mono text-xs focus:outline-none focus:border-[#06718B]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Summary */}
        <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-4 sm:p-5 space-y-4 lg:sticky lg:top-[116px] min-w-0">
          <h2 className="text-base font-bold text-[#11222B]">
            {locale === 'bn' ? 'অর্ডার সারাংশ' : 'Order Review'}
          </h2>
          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {activeItems.map((item) => (
              <div key={item.variantId} className="flex items-center gap-2.5 text-xs">
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#F3F6F8] shrink-0">
                  <ProductVisual
                    src={item.imageUrl}
                    alt={locale === 'bn' ? item.titleBn : item.titleEn}
                    preset={item.visualPreset}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[#11222B] truncate">
                    {locale === 'bn' ? item.titleBn : item.titleEn}
                  </div>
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
                  ? `${locale === 'bn' ? 'কুপন কোড' : 'Coupon code'} (${coupons
                      .filter((c) => c.active)
                      .slice(0, 2)
                      .map((c) => c.code)
                      .join(' / ')})`
                  : locale === 'bn'
                    ? 'কুপন কোড লিখুন'
                    : 'Enter coupon code'
              }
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
          </div>

          <div className="space-y-1.5 text-xs text-[#425560] tabular-nums border-t border-[#EEF3F6] pt-3">
            <div className="flex justify-between">
              <span>{locale === 'bn' ? 'সাবটোটাল' : 'Subtotal'}</span>
              <span>{formatBdt(pricing.subtotalBdt)}</span>
            </div>
            {pricing.comboDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{locale === 'bn' ? 'কম্বো ছাড়' : 'Combo Savings'}</span>
                <span>-{formatBdt(pricing.comboDiscountBdt)}</span>
              </div>
            )}
            {pricing.couponDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>
                  {locale === 'bn' ? 'কুপন' : 'Coupon'} ({pricing.couponApplied})
                </span>
                <span>-{formatBdt(pricing.couponDiscountBdt)}</span>
              </div>
            )}
            {pricing.prepaidDiscountBdt > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{locale === 'bn' ? 'প্রিপেইড বোনাস' : 'Prepaid MFS Bonus'}</span>
                <span>-{formatBdt(pricing.prepaidDiscountBdt)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span>{resolvedRate.labelEn}</span>
              <span>
                {pricing.deliveryFeeBdt === 0
                  ? locale === 'bn'
                    ? 'ফ্রি'
                    : 'Free'
                  : formatBdt(pricing.deliveryFeeBdt)}
              </span>
            </div>
            {pricing.vatBdt > 0 && (
              <div className="flex justify-between">
                <span>VAT ({settings.payments.vatPct}%)</span>
                <span>{formatBdt(pricing.vatBdt)}</span>
              </div>
            )}
            <div className="border-t border-[#EEF3F6] pt-2.5 flex justify-between text-base font-bold text-[#11222B]">
              <span>{locale === 'bn' ? 'মোট' : 'Total'}</span>
              <span className="text-[#CF2345]">{formatBdt(pricing.totalBdt)}</span>
            </div>
            {advanceRequiredBdt > 0 && (
              <div className="mt-2 rounded-lg bg-[#E6F4F7] p-2.5 space-y-1 text-xs">
                <div className="flex justify-between font-bold text-[#06718B]">
                  <span>{locale === 'bn' ? 'এখন অগ্রিম প্রদেয়' : 'Advance Payable Now'}</span>
                  <span>{formatBdt(advanceRequiredBdt)}</span>
                </div>
                <div className="flex justify-between text-[#2B3E48]">
                  <span>{locale === 'bn' ? 'ডেলিভারিতে প্রদেয়' : 'Cash Due on Delivery'}</span>
                  <span>{formatBdt(cashDueOnDeliveryBdt)}</span>
                </div>
              </div>
            )}
          </div>

          <TurnstileWidget
            siteKey={turnstileSiteKey}
            onToken={setTurnstileToken}
            resetKey={turnstileResetKey}
          />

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
            {submitting
              ? locale === 'bn'
                ? 'অর্ডার কনফার্ম হচ্ছে...'
                : 'Confirming Order...'
              : `${locale === 'bn' ? 'অর্ডার কনফার্ম করুন' : 'Place Order'} · ${formatBdt(pricing.totalBdt)}`}
          </button>
        </aside>
      </form>
    </div>
  );
}
