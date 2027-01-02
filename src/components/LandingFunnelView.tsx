import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ShieldCheck,
  Star,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/clientStore';
import { applyProductJsonLd, applySeoMeta, clearProductJsonLd } from '../lib/seo';
import {
  formatBdt,
  validateAndNormalizeBdPhone,
} from '../shared/bd';
import { ALL_BD_DISTRICTS, resolveDeliveryRate } from '../shared/settings';
import type {
  ApiEnvelope,
  Locale,
  OrderRecord,
  Product,
  ProductReview,
  StoreSettings,
} from '../shared/types';
import { ProductVisual } from './ProductVisual';
import { TurnstileWidget } from './TurnstileWidget';

interface LandingFunnelViewProps {
  slug: string;
  initialProduct?: Product | null;
  locale: Locale;
  settings: StoreSettings;
  turnstileSiteKey?: string | null;
  onOrderPlaced: (order: OrderRecord) => void;
  onExitToStore: () => void;
  onNavigate?: (path: string) => void;
}

type FunnelProductPayload = Product & {
  reviews?: ProductReview[];
};

export function LandingFunnelView({
  slug,
  initialProduct,
  locale,
  settings,
  turnstileSiteKey,
  onOrderPlaced,
  onExitToStore,
  onNavigate,
}: LandingFunnelViewProps) {
  const [product, setProduct] = useState<FunnelProductPayload | null>(
    initialProduct && initialProduct.slug === slug ? initialProduct : null
  );
  const [loading, setLoading] = useState(!product);
  const [notFound, setNotFound] = useState(false);

  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [selectedTierId, setSelectedTierId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState(settings.delivery.homeDistrict || 'Dhaka');
  const [address, setAddress] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<OrderRecord | null>(null);
  const [copiedOrderNo, setCopiedOrderNo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const matchedInitial = initialProduct && initialProduct.slug === slug ? initialProduct : null;
    if (matchedInitial) {
      setProduct(matchedInitial);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setNotFound(false);
    setConfirmed(null);
    setErrorMsg(null);

    apiFetch(`/api/v1/products/${encodeURIComponent(slug)}`)
      .then((res) => res.json() as Promise<ApiEnvelope<FunnelProductPayload>>)
      .then((json) => {
        if (cancelled) return;
        if (!json.success || !json.data) {
          if (!matchedInitial) {
            setProduct(null);
            setNotFound(true);
          }
          return;
        }
        setProduct(json.data);
        applySeoMeta({
          title: `${json.data.titleEn} — Special Offer | ${settings.store.storeName}`,
          description: json.data.descriptionEn.slice(0, 155),
          canonicalPath: `/lp/${json.data.slug}`,
          imageUrl: json.data.media?.[0]?.url ?? json.data.imageUrl,
          ogType: 'product',
        });
        applyProductJsonLd(json.data);
      })
      .catch(() => {
        if (!cancelled && !matchedInitial) setNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      clearProductJsonLd();
    };
  }, [slug, initialProduct, settings.store.storeName]);

  useEffect(() => {
    if (!product) return;
    const firstInStock = product.variants.find((v) => v.stockQty > 0) ?? product.variants[0];
    setSelectedVariantId((prev) =>
      product.variants.some((v) => v.id === prev) ? prev : (firstInStock?.id ?? '')
    );
    const defaultTier = product.comboTiers[1] ?? product.comboTiers[0];
    setSelectedTierId((prev) =>
      product.comboTiers.some((t) => t.id === prev) ? prev : (defaultTier?.id ?? '')
    );
  }, [product]);

  const variant = useMemo(
    () => product?.variants.find((v) => v.id === selectedVariantId) ?? product?.variants[0],
    [product, selectedVariantId]
  );
  const tier = useMemo(
    () => product?.comboTiers.find((t) => t.id === selectedTierId) ?? product?.comboTiers[0],
    [product, selectedTierId]
  );

  const qty = tier?.qty ?? 1;
  const subtotal = (variant?.priceBdt ?? product?.priceBdt ?? 0) * qty;
  const comboDiscount = tier?.discountBdt ?? 0;
  const weightKg = Math.max(0.1, ((variant?.weightGrams ?? 400) * qty) / 1000);
  const resolved = resolveDeliveryRate({
    district,
    weightKg,
    subtotalBdt: subtotal - comboDiscount,
    freeDeliveryFlag: Boolean(product?.freeDelivery || tier?.freeDelivery),
    settings,
  });
  const deliveryFee = resolved.totalFeeBdt;
  const total = subtotal - comboDiscount + deliveryFee;
  const upazila = useMemo(
    () => ALL_BD_DISTRICTS.find((d) => d.district === district)?.upazilas[0] ?? 'Sadar',
    [district]
  );

  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `lp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    setIdempotencyKey(`lp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }, [selectedVariantId, selectedTierId]);

  // Debounced incomplete checkout lead capture for landing-page funnel
  useEffect(() => {
    if (!product || !variant) return;
    const parsed = validateAndNormalizeBdPhone(phone);
    if (!parsed.valid) return;
    const timer = setTimeout(() => {
      void apiFetch('/api/v1/checkout/incomplete', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: `lp-${product.slug}-${parsed.local}`,
          phone: parsed.local,
          customerName: customerName || 'Offer Shopper',
          district,
          upazila,
          address,
          estimatedTotalBdt: total,
          items: [
            {
              productId: product.id,
              variantId: variant.id,
              titleEn: product.titleEn,
              variantLabel: variant.label,
              qty,
              unitPriceBdt: variant.priceBdt,
            },
          ],
        }),
      }).catch(() => undefined);
    }, 650);
    return () => clearTimeout(timer);
  }, [phone, customerName, district, upazila, address, total, variant, product, qty]);

  const highlights = useMemo(() => {
    if (!product) return [];
    const specPoints = Object.entries(product.specs ?? {})
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${v}`);
    if (specPoints.length > 0) return specPoints;
    const desc = (locale === 'bn' ? product.descriptionBn : product.descriptionEn) || '';
    const sentences = desc
      .split(/[.।!?]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 10)
      .slice(0, 3);
    if (sentences.length > 0) return sentences;
    return [
      locale === 'bn'
        ? 'সারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি'
        : 'Fast nationwide Cash on Delivery across all 64 districts',
      locale === 'bn'
        ? `${settings.policies.returnWindowDays} দিনের সহজ এক্সচেঞ্জ সুবিধা`
        : `${settings.policies.returnWindowDays}-day hassle-free exchange guarantee`,
    ];
  }, [product, locale, settings.policies.returnWindowDays]);

  const faqs = useMemo(
    () => [
      {
        q:
          locale === 'bn'
            ? 'পণ্য হাতে পেয়ে চেক করে টাকা দিতে পারব?'
            : 'Can I inspect the product before paying?',
        a: settings.delivery.openBoxCheckEnabled
          ? locale === 'bn'
            ? 'হ্যাঁ, ডেলিভারি ম্যানের সামনে পণ্য চেক করে তারপর ক্যাশ অন ডেলিভারিতে পেমেন্ট করতে পারবেন।'
            : 'Yes. With Cash on Delivery nationwide, inspect your parcel in front of the delivery rider before paying.'
          : locale === 'bn'
            ? 'সারা বাংলাদেশে নিরাপদ সিলড ডেলিভারি ও সহজ রিটার্ন সুবিধা রয়েছে।'
            : 'Sealed doorstep delivery nationwide with our straightforward exchange policy.',
      },
      {
        q:
          locale === 'bn'
            ? 'সাইজ বা পণ্যে সমস্যা হলে কীভাবে এক্সচেঞ্জ করব?'
            : 'What if the size does not fit me?',
        a:
          locale === 'bn'
            ? `আমরা ${settings.policies.returnWindowDays} দিনের মধ্যে সহজ সাইজ ও প্রোডাক্ট এক্সচেঞ্জ সুবিধা দিই।`
            : `We offer a hassle-free ${settings.policies.returnWindowDays}-day exchange across Dhaka and all 64 districts.`,
      },
      {
        q: locale === 'bn' ? 'ডেলিভারি হতে কত সময় লাগে?' : 'How long does delivery take?',
        a:
          locale === 'bn'
            ? `ঢাকার ভেতরে ${settings.delivery.dhakaMetroRule.etaLabel} (৳${settings.delivery.dhakaMetroRule.baseFeeBdt}) এবং ঢাকার বাইরে ${settings.delivery.outsideZoneRule.etaLabel} (৳${settings.delivery.outsideZoneRule.baseFeeBdt})।`
            : `Inside Dhaka arrives in ${settings.delivery.dhakaMetroRule.etaLabel} (৳${settings.delivery.dhakaMetroRule.baseFeeBdt}). Outside Dhaka arrives in ${settings.delivery.outsideZoneRule.etaLabel} (৳${settings.delivery.outsideZoneRule.baseFeeBdt}).`,
      },
    ],
    [locale, settings]
  );

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        <div className="h-96 rounded-2xl bg-white border border-[#E4EBF0] animate-pulse" />
        <div className="h-64 rounded-2xl bg-white border border-[#E4EBF0] animate-pulse" />
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#11222B]">
          {locale === 'bn' ? 'অফারটি পাওয়া যায়নি' : 'Special offer not found'}
        </h1>
        <p className="text-sm text-[#5A6D78]">
          {locale === 'bn'
            ? 'এই পণ্যটির অফারটি শেষ হয়ে গেছে বা লিংকটি সঠিক নয়।'
            : 'This product offer may have ended or moved.'}
        </p>
        <button
          type="button"
          onClick={onExitToStore}
          className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055B70]"
        >
          {locale === 'bn' ? 'স্টোরে ফিরে যান' : 'Browse Storefront'}
        </button>
      </div>
    );
  }

  const outOfStock = !variant || variant.stockQty <= 0;
  const insufficientStock = !variant || qty > variant.stockQty;
  const phoneCheck = phone.trim() ? validateAndNormalizeBdPhone(phone) : null;
  const realReviews = (product.reviews ?? []).slice(0, 3);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!variant || variant.stockQty <= 0) {
      setErrorMsg(
        locale === 'bn' ? 'নির্বাচিত ভ্যারিয়েন্টটির স্টক শেষ।' : 'Selected option is currently out of stock.'
      );
      return;
    }
    if (qty > variant.stockQty) {
      setErrorMsg(
        locale === 'bn'
          ? `এই সাইজে মাত্র ${variant.stockQty} টি স্টকে আছে।`
          : `Only ${variant.stockQty} left in stock for ${variant.label}.`
      );
      return;
    }
    if (!validateAndNormalizeBdPhone(phone).valid) {
      setErrorMsg(
        locale === 'bn'
          ? '১১ সংখ্যার সঠিক মোবাইল নম্বর দিন (013–019)।'
          : 'Enter a valid 11-digit BD mobile number (013–019).'
      );
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg(
        locale === 'bn'
          ? 'অনুগ্রহ করে সিকিউরিটি ভেরিফিকেশন সম্পন্ন করুন।'
          : 'Please complete the security verification first.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/checkout', {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          channel: 'landing_page',
          website: honeypot,
          ...(turnstileToken ? { turnstileToken } : {}),
          customerName,
          phone,
          district,
          upazila,
          address,
          paymentMethod: 'cod',
          items: [
            {
              variantId: variant.id,
              qty,
            },
          ],
        }),
      });
      const json = (await res.json()) as ApiEnvelope<{ order: OrderRecord }>;
      if (!json.success || !json.data) {
        setErrorMsg(json.error?.message ?? 'Order could not be placed.');
        setTurnstileResetKey((k) => k + 1);
        return;
      }
      setConfirmed(json.data.order);
      onOrderPlaced(json.data.order);
    } catch {
      setErrorMsg(
        locale === 'bn' ? 'নেটওয়ার্ক ত্রুটি, আবার চেষ্টা করুন।' : 'Network error submitting order.'
      );
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      <div className="flex items-center justify-between text-xs text-[#5A6D78]">
        <span>{locale === 'bn' ? 'বিশেষ কম্বো অফার' : 'Exclusive Bundle Offer'}</span>
        <button
          type="button"
          onClick={onExitToStore}
          className="font-semibold text-[#06718B] hover:underline"
        >
          {locale === 'bn' ? 'স্টোরে ফিরে যান' : 'Back to Full Store'}
        </button>
      </div>

      <section className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden grid md:grid-cols-2 items-stretch">
        <div className="aspect-square md:aspect-auto md:h-full bg-[#F3F6F8]">
          <ProductVisual
            src={product.imageUrl}
            alt={locale === 'bn' ? product.titleBn : product.titleEn}
            preset={product.visualPreset}
            priority
          />
        </div>
        <div className="p-6 sm:p-8 flex flex-col justify-center space-y-5">
          <div className="text-xs font-semibold text-[#06718B]">
            {product.brand} · {product.originTag}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#11222B] leading-tight text-balance">
            {locale === 'bn' ? product.titleBn : product.titleEn}
          </h1>
          <p className="text-sm text-[#425560] leading-relaxed">
            {locale === 'bn' ? product.descriptionBn : product.descriptionEn}
          </p>
          <ul className="space-y-2 text-sm text-[#11222B]">
            {highlights.map((point) => (
              <li key={point} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#06718B] mt-0.5 shrink-0" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline gap-3 pt-1 flex-wrap">
            <span className="text-3xl font-bold text-[#CF2345] tabular-nums">
              {formatBdt(variant?.priceBdt ?? product.priceBdt)}
            </span>
            {product.compareAtBdt && product.compareAtBdt > product.priceBdt && (
              <span className="text-base text-[#7B8E99] line-through tabular-nums">
                {formatBdt(product.compareAtBdt)}
              </span>
            )}
            <span className="text-xs text-[#5A6D78] tabular-nums">
              {product.soldCount.toLocaleString()}+ {locale === 'bn' ? 'ডেলিভারড' : 'delivered'}
            </span>
          </div>
          <a
            href="#lp-order-form"
            className="inline-flex items-center justify-center px-6 py-3.5 text-sm font-bold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] transition-colors"
          >
            {locale === 'bn' ? 'এখনই অর্ডার করুন — ক্যাশ অন ডেলিভারি' : 'Order Now — Cash on Delivery'}
          </a>
        </div>
      </section>

      {realReviews.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[#11222B]">
            {locale === 'bn' ? 'ভেরিফায়েড ক্রেতাদের মতামত' : 'Verified Buyer Reviews'}
          </h2>
          <div className="grid md:grid-cols-3 gap-4">
            {realReviews.map((rev) => (
              <div key={rev.id} className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-2.5">
                <div className="flex items-center gap-0.5 text-amber-400">
                  {Array.from({ length: Math.round(rev.rating) }).map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
                  ))}
                </div>
                <p className="text-sm text-[#425560] leading-relaxed">{rev.comment}</p>
                <div className="text-xs text-[#11222B] font-semibold">
                  {rev.authorName}
                  {rev.verifiedPurchase && (
                    <span className="font-normal text-emerald-700">
                      {' '}
                      · {locale === 'bn' ? 'ভেরিফায়েড ক্রেতা' : 'Verified Buyer'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section
        id="lp-order-form"
        className="bg-white rounded-2xl border border-[#E4EBF0] p-6 md:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-[#11222B]">
              {locale === 'bn' ? '১-ক্লিক ক্যাশ অন ডেলিভারি অর্ডার ফর্ম' : '1-Click Cash on Delivery Order Form'}
            </h2>
            <p className="text-xs text-[#5A6D78] mt-0.5">
              {locale === 'bn'
                ? 'কোনো অগ্রিম ছাড়াই দ্রুত অর্ডার কনফার্ম করুন।'
                : 'Quick checkout with nationwide Cash on Delivery.'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#06718B]">
            <span className="inline-flex items-center gap-1">
              <Truck className="w-4 h-4" /> {locale === 'bn' ? 'সারা দেশে COD' : 'Nationwide COD'}
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-4 h-4" /> {settings.policies.returnWindowDays}
              {locale === 'bn' ? '-দিন এক্সচেঞ্জ' : '-Day Exchange'}
            </span>
          </div>
        </div>

        {confirmed ? (
          <div className="rounded-xl bg-[#E6F4F7] p-6 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-[#06718B] mx-auto" />
            <h3 className="text-lg font-bold text-[#11222B]">
              {locale === 'bn' ? 'অর্ডার কনফার্ম হয়েছে' : 'Order Confirmed'} — {confirmed.orderNo}
            </h3>
            <p className="text-sm text-[#425560]">
              {locale === 'bn' ? 'ডেলিভারিতে প্রদেয় মোট:' : 'Payable on delivery:'}{' '}
              <strong className="text-[#CF2345] tabular-nums">{formatBdt(confirmed.totalBdt)}</strong>
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(confirmed.orderNo);
                  setCopiedOrderNo(true);
                  setTimeout(() => setCopiedOrderNo(false), 2000);
                }}
                className="px-4 py-2 rounded-lg bg-white border border-[#B8D7E0] text-xs font-semibold text-[#06718B] inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedOrderNo
                  ? locale === 'bn'
                    ? 'কপি হয়েছে!'
                    : 'Copied!'
                  : locale === 'bn'
                    ? 'অর্ডার নম্বর কপি করুন'
                    : 'Copy Order No'}
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/track?orderNo=${encodeURIComponent(confirmed.orderNo)}`)}
                  className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
                >
                  {locale === 'bn' ? 'অর্ডার ট্র্যাক করুন' : 'Track This Order'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-6 min-w-0">
            <div className="space-y-4 min-w-0">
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
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#11222B]">
                  {locale === 'bn' ? '১. সাইজ / ভ্যারিয়েন্ট নির্বাচন করুন' : '1. Select Option / Size'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v) => {
                    const isOos = v.stockQty <= 0;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={isOos}
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                          v.id === selectedVariantId && !isOos
                            ? 'bg-[#06718B] text-white border-[#06718B]'
                            : isOos
                              ? 'bg-[#F8FAFB] text-[#9AA9B3] border-[#E4EBF0] line-through cursor-not-allowed'
                              : 'bg-white text-[#11222B] border-[#D5DFE6] hover:border-[#06718B]'
                        }`}
                      >
                        {v.label}{' '}
                        {isOos
                          ? locale === 'bn'
                            ? '(স্টক শেষ)'
                            : '(Out of Stock)'
                          : `(${v.stockQty} ${locale === 'bn' ? 'বাকি' : 'left'})`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {product.comboTiers.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[#11222B]">
                    {locale === 'bn' ? '২. কম্বো অফার বেছে নিন' : '2. Choose Combo Offer'}
                  </span>
                  <div className="space-y-2">
                    {product.comboTiers.map((t) => {
                      const active = t.id === selectedTierId;
                      const price = (variant?.priceBdt ?? product.priceBdt) * t.qty - t.discountBdt;
                      const tierExceedsStock = Boolean(variant && variant.stockQty > 0 && t.qty > variant.stockQty);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={tierExceedsStock}
                          onClick={() => setSelectedTierId(t.id)}
                          className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors disabled:opacity-45 ${
                            active
                              ? 'bg-[#E6F4F7] border-[#06718B]'
                              : 'bg-white border-[#E4EBF0] hover:border-[#06718B]/50'
                          }`}
                        >
                          <span className="text-sm font-medium text-[#11222B]">
                            {locale === 'bn' ? t.titleBn : t.titleEn}
                          </span>
                          <span className="text-sm font-bold text-[#CF2345] tabular-nums">
                            {formatBdt(price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 min-w-0">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">
                  {locale === 'bn' ? 'আপনার পূর্ণ নাম *' : 'Your Full Name *'}
                </span>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={locale === 'bn' ? 'পূর্ণ নাম লিখুন' : 'Enter full name'}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">
                  {locale === 'bn' ? '১১ সংখ্যার মোবাইল নম্বর *' : '11-Digit BD Phone *'}
                </span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B] font-mono"
                />
                {phoneCheck && (
                  <span
                    className={`block text-[11px] font-medium ${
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
                  </span>
                )}
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">
                  {locale === 'bn' ? 'জেলা' : 'District'}
                </span>
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full min-w-0 max-w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] bg-white focus:outline-none focus:border-[#06718B]"
                >
                  {[...ALL_BD_DISTRICTS]
                    .sort((a, b) => a.district.localeCompare(b.district))
                    .map((d) => (
                      <option key={d.district} value={d.district}>
                        {d.district} ({d.division})
                      </option>
                    ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">
                  {locale === 'bn' ? 'সম্পূর্ণ ডেলিভারি ঠিকানা *' : 'Complete Delivery Address *'}
                </span>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={locale === 'bn' ? 'বাসা, রোড, এলাকা' : 'House, Road, Area'}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
                />
              </label>

              <div className="rounded-lg bg-[#F4F6F8] p-3 text-xs space-y-1 tabular-nums">
                <div className="flex justify-between text-[#425560]">
                  <span>
                    {locale === 'bn' ? `পণ্য (${qty}টি)` : `Items (${qty}x)`}
                  </span>
                  <span>{formatBdt(subtotal - comboDiscount)}</span>
                </div>
                <div className="flex justify-between text-[#425560]">
                  <span>
                    {locale === 'bn' ? `ডেলিভারি (${resolved.labelEn})` : `Delivery (${resolved.labelEn})`}
                  </span>
                  <span>{deliveryFee === 0 ? (locale === 'bn' ? 'ফ্রি' : 'Free') : formatBdt(deliveryFee)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#D5DFE6] font-bold text-sm text-[#11222B]">
                  <span>{locale === 'bn' ? 'মোট (ক্যাশ অন ডেলিভারি)' : 'Total (COD)'}</span>
                  <span className="text-[#CF2345]">{formatBdt(total)}</span>
                </div>
              </div>

              <TurnstileWidget
                siteKey={turnstileSiteKey}
                onToken={setTurnstileToken}
                resetKey={turnstileResetKey}
              />

              {errorMsg && (
                <div className="text-xs text-rose-800 bg-rose-50 px-3 py-2 rounded-lg">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || outOfStock || insufficientStock}
                className="w-full py-3.5 text-sm font-bold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] transition-colors disabled:opacity-50"
              >
                {outOfStock
                  ? locale === 'bn'
                    ? 'স্টক শেষ'
                    : 'Out of Stock'
                  : submitting
                    ? locale === 'bn'
                      ? 'অর্ডার কনফার্ম হচ্ছে...'
                      : 'Placing Order...'
                    : `${locale === 'bn' ? 'অর্ডার কনফার্ম করুন' : 'Confirm Order'} · ${formatBdt(total)}`}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#11222B] pb-1">
          {locale === 'bn' ? 'সাধারণ জিজ্ঞাসা' : 'Frequently Asked Questions'}
        </h2>
        {faqs.map((faq, idx) => {
          const isOpen = openFaq === idx;
          return (
            <div key={faq.q} className="bg-white rounded-xl border border-[#E4EBF0]">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenFaq(isOpen ? null : idx)}
                className="w-full flex items-center justify-between px-5 py-4 text-left text-sm font-semibold text-[#11222B]"
              >
                <span>{faq.q}</span>
                <ChevronDown
                  className={`w-4 h-4 text-[#5A6D78] transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {isOpen && (
                <div className="px-5 pb-4 text-sm text-[#425560] leading-relaxed">
                  {faq.a}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
