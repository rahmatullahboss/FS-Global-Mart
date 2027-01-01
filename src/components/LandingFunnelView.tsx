import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ShieldCheck,
  Star,
  Truck,
} from 'lucide-react';
import {
  formatBdt,
  validateAndNormalizeBdPhone,
} from '../shared/bd';
import { ALL_BD_DISTRICTS, resolveDeliveryRate } from '../shared/settings';
import type { ApiEnvelope, Locale, OrderRecord, Product, StoreSettings } from '../shared/types';
import { ProductVisual } from './ProductVisual';

interface LandingFunnelViewProps {
  product: Product;
  locale: Locale;
  settings: StoreSettings;
  onOrderPlaced: (order: OrderRecord) => void;
  onExitToStore: () => void;
}

const FAQS = [
  {
    q: 'Can I check the fabric quality before paying?',
    a: 'Yes. With Cash on Delivery nationwide, inspect your parcel in front of the delivery rider and return immediately if unsatisfied.',
  },
  {
    q: 'What if the size does not fit me?',
    a: 'We offer a hassle-free 7-day size exchange directly from your doorstep across Dhaka and all 64 districts.',
  },
  {
    q: 'How long does delivery take?',
    a: 'Inside Dhaka arrives in 24–48 hours (৳60). Sub-Dhaka takes 48 hours (৳100). Outside Dhaka arrives in 2–4 days (৳120). Free shipping on Family Pack of 3.',
  },
];

export function LandingFunnelView({
  product,
  locale,
  settings,
  onOrderPlaced,
  onExitToStore,
}: LandingFunnelViewProps) {
  const [selectedVariantId, setSelectedVariantId] = useState(
    product.variants[1]?.id ?? product.variants[0]?.id ?? ''
  );
  const [selectedTierId, setSelectedTierId] = useState(
    product.comboTiers[1]?.id ?? product.comboTiers[0]?.id ?? ''
  );
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState(settings.delivery.homeDistrict || 'Dhaka');
  const [address, setAddress] = useState('');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<OrderRecord | null>(null);

  const variant = useMemo(
    () => product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0],
    [product, selectedVariantId]
  );
  const tier = useMemo(
    () => product.comboTiers.find((t) => t.id === selectedTierId) ?? product.comboTiers[0],
    [product, selectedTierId]
  );

  const qty = tier?.qty ?? 1;
  const subtotal = (variant?.priceBdt ?? product.priceBdt) * qty;
  const comboDiscount = tier?.discountBdt ?? 0;
  const weightKg = Math.max(0.1, ((variant?.weightGrams ?? 400) * qty) / 1000);
  const resolved = resolveDeliveryRate({
    district,
    weightKg,
    subtotalBdt: subtotal - comboDiscount,
    freeDeliveryFlag: Boolean(product.freeDelivery || tier?.freeDelivery),
    settings,
  });
  const deliveryFee = resolved.totalFeeBdt;
  const total = subtotal - comboDiscount + deliveryFee;

  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `lp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    setIdempotencyKey(`lp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  }, [selectedVariantId, selectedTierId]);

  // Debounced incomplete checkout lead capture for landing-page funnel
  useEffect(() => {
    const parsed = validateAndNormalizeBdPhone(phone);
    if (!parsed.valid || !variant) return;
    const timer = setTimeout(() => {
      void fetch('/api/v1/checkout/incomplete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: `lp-${product.slug}-${parsed.local}`,
          phone: parsed.local,
          customerName: customerName || 'Funnel Shopper',
          district,
          address,
          totalEstimateBdt: total,
          cartSnapshot: [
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
  }, [phone, customerName, district, address, total, variant, product.id, product.slug, product.titleEn, qty]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!variant) return;
    if (!validateAndNormalizeBdPhone(phone).valid) {
      setErrorMsg('Enter a valid 11-digit BD mobile number (013–019).');
      return;
    }
    setSubmitting(true);
    try {
      const upazila =
        ALL_BD_DISTRICTS.find((d) => d.district === district)?.upazilas[0] ?? 'Sadar';
      const res = await fetch('/api/v1/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          channel: 'landing_page',
          customerName,
          phone,
          district,
          upazila,
          address,
          paymentMethod: 'cod',
          items: [
            {
              productId: product.id,
              productSlug: product.slug,
              titleEn: product.titleEn,
              titleBn: product.titleBn,
              variantId: variant.id,
              variantLabel: variant.label,
              imageUrl: product.imageUrl,
              visualPreset: product.visualPreset,
              unitPriceBdt: variant.priceBdt,
              costPriceBdt: variant.costPriceBdt,
              qty,
              weightGrams: variant.weightGrams,
              freeDelivery: Boolean(tier?.freeDelivery),
              comboTierId: tier?.id,
              comboDiscountBdt: comboDiscount,
            },
          ],
        }),
      });
      const json = (await res.json()) as ApiEnvelope<{ order: OrderRecord }>;
      if (!json.success || !json.data) {
        setErrorMsg(json.error?.message ?? 'Order could not be placed.');
        return;
      }
      setConfirmed(json.data.order);
      onOrderPlaced(json.data.order);
    } catch {
      setErrorMsg('Network error submitting order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      <div className="flex items-center justify-between text-xs text-[#5A6D78]">
        <span>Landing Page Funnel · /lp/{product.slug}</span>
        <button
          type="button"
          onClick={onExitToStore}
          className="font-semibold text-[#06718B] hover:underline"
        >
          Back to Full Store
        </button>
      </div>

      <section className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden grid md:grid-cols-2 items-stretch">
        <div className="aspect-square md:aspect-auto md:h-full bg-[#F3F6F8]">
          <ProductVisual
            src={product.imageUrl}
            alt={product.titleEn}
            preset={product.visualPreset}
          />
        </div>
        <div className="p-8 flex flex-col justify-center space-y-5">
          <div className="text-xs font-semibold text-[#06718B]">
            Eid &amp; Festive Edition · Live Inventory
          </div>
          <h1 className="text-3xl font-bold text-[#11222B] leading-tight text-balance">
            {locale === 'bn' ? product.titleBn : product.titleEn}
          </h1>
          <p className="text-sm text-[#425560] leading-relaxed">
            {locale === 'bn' ? product.descriptionBn : product.descriptionEn}
          </p>
          <ul className="space-y-2 text-sm text-[#11222B]">
            {[
              '100% breathable combed cotton tailored for Bangladesh humidity',
              'Tonal geometric embroidery — zero loose thread guarantee',
              'Inspect parcel before paying with nationwide Cash on Delivery',
            ].map((point) => (
              <li key={point} className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#06718B] mt-0.5 shrink-0" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-baseline gap-3 pt-1">
            <span className="text-3xl font-bold text-[#CF2345] tabular-nums">
              {formatBdt(product.priceBdt)}
            </span>
            {product.compareAtBdt && (
              <span className="text-base text-[#7B8E99] line-through tabular-nums">
                {formatBdt(product.compareAtBdt)}
              </span>
            )}
            <span className="text-xs text-[#5A6D78] tabular-nums">
              {product.soldCount.toLocaleString()}+ delivered
            </span>
          </div>
          <a
            href="#lp-order-form"
            className="inline-flex items-center justify-center px-6 py-3.5 text-sm font-bold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] transition-colors"
          >
            Order Now — Cash on Delivery
          </a>
        </div>
      </section>

      <section className="grid md:grid-cols-3 gap-4">
        {[
          {
            name: 'Imran Chowdhury',
            city: 'Gulshan, Dhaka',
            quote: 'Ordered the 2-piece combo. Fabric feels genuinely premium and arrived in 26 hours.',
          },
          {
            name: 'Saiful Islam',
            city: 'Agrabad, Chattogram',
            quote: 'Size L fit true to the CM chart. Stitching around the collar looks sharp after wash.',
          },
          {
            name: 'Tariqul Hasan',
            city: 'Zindabazar, Sylhet',
            quote: 'Riders let me inspect the cotton before paying COD. Smooth experience start to finish.',
          },
        ].map((rev) => (
          <div key={rev.name} className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-2.5">
            <div className="flex items-center gap-0.5 text-amber-400">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} className="w-3.5 h-3.5 fill-amber-400" />
              ))}
            </div>
            <p className="text-sm text-[#425560] leading-relaxed">{rev.quote}</p>
            <div className="text-xs text-[#11222B] font-semibold">
              {rev.name} <span className="font-normal text-[#5A6D78]">· {rev.city}</span>
            </div>
          </div>
        ))}
      </section>

      <section
        id="lp-order-form"
        className="bg-white rounded-2xl border border-[#E4EBF0] p-6 md:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-[#11222B]">
              1-Click Cash on Delivery Order Form
            </h2>
            <p className="text-xs text-[#5A6D78] mt-0.5">
              Live price &amp; inventory pulled directly from the catalog database.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#06718B]">
            <span className="inline-flex items-center gap-1">
              <Truck className="w-4 h-4" /> Nationwide COD
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-4 h-4" /> 7-Day Size Swap
            </span>
          </div>
        </div>

        {confirmed ? (
          <div className="rounded-xl bg-[#E6F4F7] p-6 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-[#06718B] mx-auto" />
            <h3 className="text-lg font-bold text-[#11222B]">
              Order Confirmed — {confirmed.orderNo}
            </h3>
            <p className="text-sm text-[#425560]">
              Our Dhaka verification desk will confirm your dispatch shortly. Payable on delivery:{' '}
              <strong className="text-[#CF2345] tabular-nums">{formatBdt(confirmed.totalBdt)}</strong>
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#11222B]">1. Select Size</span>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                        v.id === selectedVariantId
                          ? 'bg-[#06718B] text-white border-[#06718B]'
                          : 'bg-white text-[#11222B] border-[#D5DFE6] hover:border-[#06718B]'
                      }`}
                    >
                      {v.label} ({v.stockQty} left)
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#11222B]">2. Choose Combo Offer</span>
                <div className="space-y-2">
                  {product.comboTiers.map((t) => {
                    const active = t.id === selectedTierId;
                    const price = (variant?.priceBdt ?? product.priceBdt) * t.qty - t.discountBdt;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTierId(t.id)}
                        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors ${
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
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">Your Full Name *</span>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">11-Digit BD Phone *</span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B] font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#425560]">District</span>
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] bg-white focus:outline-none focus:border-[#06718B]"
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
                <span className="text-xs font-medium text-[#425560]">Complete Delivery Address *</span>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House, Road, Area"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
                />
              </label>

              <div className="rounded-lg bg-[#F4F6F8] p-3 text-xs space-y-1 tabular-nums">
                <div className="flex justify-between text-[#425560]">
                  <span>Items ({qty}x)</span>
                  <span>{formatBdt(subtotal - comboDiscount)}</span>
                </div>
                <div className="flex justify-between text-[#425560]">
                  <span>Delivery ({resolved.labelEn})</span>
                  <span>{deliveryFee === 0 ? 'Free' : formatBdt(deliveryFee)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-[#D5DFE6] font-bold text-sm text-[#11222B]">
                  <span>Total (COD)</span>
                  <span className="text-[#CF2345]">{formatBdt(total)}</span>
                </div>
              </div>

              {errorMsg && (
                <div className="text-xs text-rose-800 bg-rose-50 px-3 py-2 rounded-lg">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 text-sm font-bold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] transition-colors disabled:opacity-50"
              >
                {submitting ? 'Placing Order...' : `Confirm Order · ${formatBdt(total)}`}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#11222B] pb-1">Frequently Asked Questions</h2>
        {FAQS.map((faq, idx) => {
          const isOpen = openFaq === idx;
          return (
            <div key={faq.q} className="bg-white rounded-xl border border-[#E4EBF0]">
              <button
                type="button"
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
