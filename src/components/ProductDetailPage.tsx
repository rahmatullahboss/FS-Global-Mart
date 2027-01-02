import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Heart,
  MapPin,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Truck,
} from 'lucide-react';
import { trackViewContent } from '../lib/analytics';
import { apiFetch } from '../lib/clientStore';
import { applyProductJsonLd, applySeoMeta, clearProductJsonLd } from '../lib/seo';
import {
  buildWhatsAppOrderLink,
  computeComboDiscountForQty,
  formatBdt,
} from '../shared/bd';
import { buildPublicZoneSummary, resolveDeliveryRate } from '../shared/settings';
import type {
  ApiEnvelope,
  CartItem,
  Locale,
  Product,
  ProductReview,
  StoreSettings,
} from '../shared/types';
import { ProductCard } from './ProductCard';
import { ProductVisual } from './ProductVisual';

interface ProductDetailPageProps {
  slug: string;
  locale: Locale;
  settings: StoreSettings;
  wishlist: string[];
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (item: CartItem, goToCheckout?: boolean) => void;
  onNavigate: (path: string) => void;
}

type ProductPayload = Product & {
  reviews: ProductReview[];
  relatedProducts: Product[];
};

export function ProductDetailPage({
  slug,
  locale,
  settings,
  wishlist,
  onToggleWishlist,
  onAddToCart,
  onNavigate,
}: ProductDetailPageProps) {
  const [data, setData] = useState<ProductPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [variantId, setVariantId] = useState('');
  const [qty, setQty] = useState(1);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);
  const [selectedDistrict, setSelectedDistrict] = useState(
    settings.delivery.homeDistrict || 'Dhaka'
  );
  const [activeTab, setActiveTab] = useState<'description' | 'reviews' | 'shipping'>('description');
  const [addedToast, setAddedToast] = useState(false);

  // Review form state
  const [revName, setRevName] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revComment, setRevComment] = useState('');
  const [revBusy, setRevBusy] = useState(false);
  const [revMsg, setRevMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch(`/api/v1/products/${encodeURIComponent(slug)}`)
      .then((res) => res.json() as Promise<ApiEnvelope<ProductPayload>>)
      .then((json) => {
        if (cancelled) return;
        if (!json.success || !json.data) {
          setError(locale === 'bn' ? 'পণ্যটি পাওয়া যায়নি।' : 'Product not found or removed.');
          setData(null);
          return;
        }
        setData(json.data);
        const firstInStock = json.data.variants.find((v) => v.stockQty > 0) ?? json.data.variants[0];
        setVariantId(firstInStock?.id ?? '');
        setQty(1);
        setActiveMediaIdx(0);
        setActiveTab('description');
        applySeoMeta({
          title: `${json.data.titleEn} | ${settings.store.storeName}`,
          description: json.data.descriptionEn.slice(0, 155),
          canonicalPath: `/product/${json.data.slug}`,
          imageUrl: json.data.media?.[0]?.url ?? json.data.imageUrl,
          ogType: 'product',
        });
        applyProductJsonLd(json.data);
        trackViewContent(json.data);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load product details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      clearProductJsonLd();
    };
  }, [slug, settings.store.storeName]);

  if (loading) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-8">
        <div className="grid lg:grid-cols-2 gap-8">
          <div className="aspect-square bg-white rounded-2xl border border-[#E4EBF0] animate-pulse" />
          <div className="h-96 bg-white rounded-2xl border border-[#E4EBF0] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-16 text-center space-y-4">
        <h1 className="text-xl font-bold text-[#11222B]">{error ?? 'Product not found'}</h1>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold"
        >
          Browse Catalog
        </button>
      </div>
    );
  }

  const product = data;
  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0]!;
  const title = locale === 'bn' ? product.titleBn : product.titleEn;
  const wished = wishlist.includes(product.id);
  const totalReviewCount = product.reviewCount ?? data.reviews.length;

  const effectiveUnitPrice = variant.priceBdt;
  const discountPct =
    variant.compareAtBdt && variant.compareAtBdt > effectiveUnitPrice
      ? Math.round(((variant.compareAtBdt - effectiveUnitPrice) / variant.compareAtBdt) * 100)
      : 0;
  const computedCombo = computeComboDiscountForQty(product.comboTiers, qty);
  const comboTier = computedCombo.comboTierId
    ? product.comboTiers.find((t) => t.id === computedCombo.comboTierId)
    : undefined;
  const comboDiscountBdt = computedCombo.comboDiscountBdt;
  const totalPrice = Math.max(0, effectiveUnitPrice * qty - comboDiscountBdt);
  const weightKg = (variant.weightGrams * qty) / 1000;
  const isFreeDelivery = Boolean(
    product.freeDelivery ||
      computedCombo.freeDelivery ||
      (settings.delivery.freeDeliveryEnabled &&
        settings.delivery.freeDeliveryThresholdBdt > 0 &&
        totalPrice >= settings.delivery.freeDeliveryThresholdBdt)
  );
  const zoneSummary = buildPublicZoneSummary(settings);
  const zoneQuickPicks = [
    ...(settings.delivery.ownDeliveryEnabled && settings.delivery.ownDeliveryDistricts[0]
      ? [{ label: `Local (${settings.delivery.ownDeliveryDistricts[0]})`, district: settings.delivery.ownDeliveryDistricts[0], fee: settings.delivery.ownDeliveryFeeBdt, eta: settings.delivery.ownDeliveryEtaLabel }]
      : settings.delivery.homeDistrict !== 'Dhaka'
        ? [{ label: `Local (${settings.delivery.homeDistrict})`, district: settings.delivery.homeDistrict, fee: settings.delivery.sameDistrictRule.baseFeeBdt, eta: settings.delivery.sameDistrictRule.etaLabel }]
        : []),
    { label: 'Inside Dhaka', district: 'Dhaka', fee: settings.delivery.dhakaMetroRule.baseFeeBdt, eta: settings.delivery.dhakaMetroRule.etaLabel },
    { label: 'Outside Dhaka', district: 'Sylhet', fee: settings.delivery.outsideZoneRule.baseFeeBdt, eta: settings.delivery.outsideZoneRule.etaLabel },
  ].slice(0, 3);
  const deliveryEstimate = resolveDeliveryRate({
    district: selectedDistrict,
    weightKg,
    subtotalBdt: totalPrice,
    freeDeliveryFlag: isFreeDelivery,
    settings,
  });

  const maxAllowedQty = Math.max(1, variant.stockQty);

  const handleSelectVariant = (nextVariantId: string) => {
    setVariantId(nextVariantId);
    const nextVar = product.variants.find((v) => v.id === nextVariantId);
    if (nextVar) {
      setQty((prev) => Math.max(1, Math.min(prev, Math.max(1, nextVar.stockQty))));
    }
  };

  const handleAdd = (buyNow: boolean) => {
    if (variant.stockQty <= 0) return;
    const clampedQty = Math.max(1, Math.min(qty, variant.stockQty));
    const itemCombo = computeComboDiscountForQty(product.comboTiers, clampedQty);
    onAddToCart(
      {
        productId: product.id,
        productSlug: product.slug,
        titleEn: product.titleEn,
        titleBn: product.titleBn,
        variantId: variant.id,
        variantLabel: variant.label,
        imageUrl: product.imageUrl,
        visualPreset: product.visualPreset,
        unitPriceBdt: effectiveUnitPrice,
        costPriceBdt: variant.costPriceBdt,
        qty: clampedQty,
        maxStockQty: variant.stockQty,
        weightGrams: variant.weightGrams,
        availability: product.availability,
        freeDelivery: Boolean(product.freeDelivery),
        comboTierId: itemCombo.comboTierId,
        comboDiscountBdt: itemCombo.comboDiscountBdt,
        comboTiers: product.comboTiers,
        selected: true,
      },
      buyNow
    );
    if (!buyNow) {
      setAddedToast(true);
      setTimeout(() => setAddedToast(false), 2600);
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    setRevBusy(true);
    setRevMsg(null);
    try {
      const res = await apiFetch(`/api/v1/products/${encodeURIComponent(product.slug)}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ authorName: revName, rating: revRating, comment: revComment }),
      });
      const json = (await res.json()) as ApiEnvelope<{
        review: ProductReview;
        ratingAvg: number;
        reviewCount: number;
      }>;
      if (!json.success || !json.data) {
        setRevMsg({ ok: false, text: json.error?.message ?? 'Could not submit review.' });
        return;
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              ratingAvg: json.data!.ratingAvg,
              reviewCount: json.data!.reviewCount,
              reviews: [json.data!.review, ...(prev.reviews ?? [])],
            }
          : prev
      );
      setRevName('');
      setRevComment('');
      setRevRating(5);
      setRevMsg({ ok: true, text: 'Thank you! Your review is now live.' });
    } catch {
      setRevMsg({ ok: false, text: 'Network error submitting review.' });
    } finally {
      setRevBusy(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-5 space-y-8 pb-24 lg:pb-10">
      {/* Breadcrumb */}
      <nav className="text-xs text-[#6B7E89] flex flex-wrap items-center gap-1.5">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="hover:text-[#06718B]"
        >
          Home
        </a>
        <span>/</span>
        <a
          href={`/shop/${product.categorySlug}`}
          onClick={(e) => {
            e.preventDefault();
            onNavigate(`/shop/${product.categorySlug}`);
          }}
          className="hover:text-[#06718B]"
        >
          {product.categoryName}
        </a>
        {product.subcategorySlug && product.subcategoryName && (
          <>
            <span>/</span>
            <a
              href={`/shop/${product.categorySlug}?sub=${product.subcategorySlug}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(`/shop/${product.categorySlug}?sub=${product.subcategorySlug}`);
              }}
              className="hover:text-[#06718B]"
            >
              {product.subcategoryName}
            </a>
          </>
        )}
        <span>/</span>
        <span className="text-[#11222B] font-medium truncate max-w-[260px]">{title}</span>
      </nav>

      {/* Main 2-Column PDP Card */}
      <div className="grid grid-cols-1 lg:grid-cols-[440px_minmax(0,1fr)] gap-6 items-start min-w-0">
        {/* Left Gallery */}
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-3 lg:sticky lg:top-[116px] min-w-0">
          {(() => {
            const gallery =
              product.media && product.media.length > 0
                ? [...product.media].sort((a, b) => a.sortOrder - b.sortOrder)
                : product.imageUrl
                  ? [{ id: 'primary', url: product.imageUrl, altText: title, sortOrder: 0, isPrimary: true }]
                  : [];
            const activeMedia = gallery[activeMediaIdx] ?? gallery[0];
            return (
              <>
                <div className="relative aspect-square rounded-xl overflow-hidden bg-[#F3F6F8]">
                  <ProductVisual
                    src={activeMedia?.url ?? product.imageUrl}
                    alt={activeMedia?.altText || title}
                    preset={product.visualPreset}
                    priority
                  />
                  <button
                    type="button"
                    onClick={() => onToggleWishlist(product.id)}
                    aria-label="Toggle wishlist"
                    className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/95 shadow flex items-center justify-center hover:text-[#CF2345]"
                  >
                    <Heart className={`w-5 h-5 ${wished ? 'fill-[#CF2345] text-[#CF2345]' : 'text-[#5A6D78]'}`} />
                  </button>
                </div>
                {gallery.length > 1 && (
                  <div className="grid grid-cols-4 gap-2">
                    {gallery.map((mediaItem, idx) => (
                      <button
                        key={mediaItem.id ?? idx}
                        type="button"
                        onClick={() => setActiveMediaIdx(idx)}
                        className={`aspect-square rounded-lg overflow-hidden bg-[#F3F6F8] border transition ${
                          idx === activeMediaIdx
                            ? 'border-[#06718B] ring-2 ring-[#06718B]/20'
                            : 'border-[#E4EBF0] hover:border-[#06718B]/60'
                        }`}
                      >
                        <ProductVisual
                          src={mediaItem.url}
                          alt={mediaItem.altText || `${title} view ${idx + 1}`}
                          preset={product.visualPreset}
                        />
                      </button>
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {/* Right Details & Actions */}
        <div className="space-y-5 min-w-0">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6D78]">
                <span className="font-semibold text-[#06718B]">{product.brand}</span>
                <span>·</span>
                <span>{product.originTag}</span>
                <span>·</span>
                <span className="font-mono">{variant.sku}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#11222B] leading-snug">{title}</h1>
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#5A6D78] tabular-nums">
                <span className="inline-flex items-center gap-1 font-semibold text-[#11222B]">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  {product.ratingAvg.toFixed(1)}
                </span>
                <span>
                  ({totalReviewCount} {locale === 'bn' ? 'রিভিউ' : 'reviews'})
                </span>
                <span>·</span>
                <span>
                  {product.soldCount.toLocaleString()} {locale === 'bn' ? 'বিক্রি' : 'sold'}
                </span>
                <span>·</span>
                <span>
                  {product.repurchasePct}% {locale === 'bn' ? 'রিপিট ক্রেতা' : 'repeat buyers'}
                </span>
              </div>
            </div>

            {/* Price & Availability Summary */}
            <div className="bg-[#F4F8FA] rounded-xl p-4 space-y-2">
              <div className="flex items-baseline gap-3 flex-wrap">
                <span className="text-3xl font-bold text-[#CF2345] tabular-nums">
                  {formatBdt(effectiveUnitPrice)}
                </span>
                {variant.compareAtBdt && variant.compareAtBdt > effectiveUnitPrice && (
                  <span className="text-sm text-[#8B9BA5] line-through tabular-nums">
                    {formatBdt(variant.compareAtBdt)}
                  </span>
                )}
                {discountPct > 0 && (
                  <span className="px-2 py-0.5 rounded bg-[#FEF2F4] text-[#CF2345] text-xs font-bold tabular-nums">
                    -{discountPct}%
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6D78]">
                <span className="font-semibold text-[#06718B]">
                  {product.availability === 'ready_stock'
                    ? 'Ready Stock · Ships from Dhaka'
                    : 'Pre-Order · 3–5 Days Dispatch'}
                </span>
                {isFreeDelivery && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/70 font-semibold text-emerald-700 text-[11px]">
                    {locale === 'bn' ? 'ফ্রি ডেলিভারি প্রযোজ্য' : 'Free Delivery Eligible'}
                  </span>
                )}
              </div>
            </div>

            {/* Variants */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#11222B]">Select Variant</span>
                <span className={`font-medium tabular-nums ${variant.stockQty > 0 ? 'text-emerald-700' : 'text-[#CF2345]'}`}>
                  {variant.stockQty > 0 ? `${variant.stockQty} in stock` : 'Out of stock'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => {
                  const isOos = v.stockQty <= 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleSelectVariant(v.id)}
                      className={`px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors ${
                        v.id === variant.id
                          ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B] font-semibold'
                          : isOos
                            ? 'bg-[#F8FAFB] border-[#E4EBF0] text-[#9AA9B3] line-through'
                            : 'bg-white border-[#D5DFE6] text-[#2B3E48] hover:border-[#06718B]/50'
                      }`}
                    >
                      {v.label}
                      {isOos ? (locale === 'bn' ? ' (স্টক শেষ)' : ' (Out)') : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Combo Offers */}
            {product.comboTiers.length > 1 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-[#11222B]">
                  {locale === 'bn' ? 'বান্ডেল / কম্বো অফার' : 'Bundle / Combo Offers'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.comboTiers.map((tier) => {
                    const isActive = comboTier?.id === tier.id;
                    const disabled = variant.stockQty > 0 && tier.qty > variant.stockQty;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setQty(Math.max(1, Math.min(maxAllowedQty, tier.qty)))}
                        className={`px-3 py-2 rounded-lg border text-xs transition-colors disabled:opacity-45 ${
                          isActive
                            ? 'bg-[#FEF2F4] border-[#CF2345] text-[#CF2345] font-semibold'
                            : 'bg-white border-[#D5DFE6] text-[#425560] hover:border-[#CF2345]/50'
                        }`}
                      >
                        {locale === 'bn' ? tier.titleBn : tier.titleEn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Local Bangladesh Delivery Zone Estimator */}
            <div className="space-y-2.5 border-t border-[#EEF3F6] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#11222B]">Bangladesh Delivery Zone &amp; Charge</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/delivery-info')}
                  className="text-[#06718B] hover:underline font-medium"
                >
                  View delivery policy
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {zoneQuickPicks.map((pick) => (
                  <button
                    key={pick.district}
                    type="button"
                    onClick={() => setSelectedDistrict(pick.district)}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      selectedDistrict === pick.district
                        ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B]'
                        : 'bg-white border-[#DCE5EB] text-[#425560] hover:border-[#06718B]/40'
                    }`}
                  >
                    {pick.district === settings.delivery.homeDistrict ? (
                      <Truck className="w-4 h-4 mb-1" />
                    ) : (
                      <MapPin className="w-4 h-4 mb-1" />
                    )}
                    <div className="text-xs font-bold leading-tight">{pick.label}</div>
                    <div className="text-[11px] opacity-85 tabular-nums">
                      ৳{pick.fee} · {pick.eta}
                    </div>
                  </button>
                ))}
              </div>
              <div className="text-[11px] text-[#5A6D78] flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFB] px-3 py-2 rounded-lg tabular-nums">
                <span>
                  Est. parcel: <strong className="text-[#11222B]">{weightKg.toFixed(2)} kg</strong> · ETA:{' '}
                  <strong className="text-[#11222B]">{deliveryEstimate.etaLabel}</strong>
                </span>
                <span>
                  Courier fee:{' '}
                  <strong className="text-[#11222B]">
                    {deliveryEstimate.totalFeeBdt === 0
                      ? 'Free Delivery'
                      : formatBdt(deliveryEstimate.totalFeeBdt)}
                  </strong>
                </span>
              </div>
            </div>

            {/* Qty + Primary Actions */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center border border-[#D5DFE6] rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 text-base font-bold hover:bg-[#F4F6F8]"
                    aria-label="Decrease quantity"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={maxAllowedQty}
                    value={qty}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      const next = Number.isFinite(parsed) ? Math.floor(parsed) : 1;
                      setQty(Math.max(1, Math.min(maxAllowedQty, next)));
                    }}
                    aria-label="Quantity"
                    className="w-14 h-10 text-center text-sm font-bold tabular-nums focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={qty >= maxAllowedQty}
                    onClick={() => setQty((q) => Math.min(maxAllowedQty, q + 1))}
                    className="w-10 h-10 text-base font-bold hover:bg-[#F4F6F8] disabled:opacity-40"
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>

                <div className="text-right">
                  <div className="text-[11px] text-[#6B7E89]">Subtotal</div>
                  <div className="text-xl font-bold text-[#11222B] tabular-nums">{formatBdt(totalPrice)}</div>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={variant.stockQty <= 0}
                  onClick={() => handleAdd(false)}
                  className="h-11 px-4 rounded-xl bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70] disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4" />
                  Add to Cart
                </button>
                <button
                  type="button"
                  disabled={variant.stockQty <= 0}
                  onClick={() => handleAdd(true)}
                  className="h-11 px-4 rounded-xl bg-[#CF2345] text-white text-sm font-semibold hover:bg-[#B21D3A] disabled:opacity-50 whitespace-nowrap"
                >
                  Buy Now (COD)
                </button>
                <a
                  href={buildWhatsAppOrderLink({
                    productTitle: product.titleEn,
                    variantLabel: variant.label,
                    qty,
                    priceBdt: totalPrice,
                    phone: settings.store.whatsappNumber,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="h-11 px-4 rounded-xl border border-emerald-600 text-emerald-700 text-sm font-semibold hover:bg-emerald-50 inline-flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              </div>

              {addedToast && (
                <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-lg text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    Added {qty}× {variant.label} to your cart.
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/cart')}
                    className="font-bold underline"
                  >
                    View Cart
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Seller Verification Card */}
          {product.seller && (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#E6F4F7] text-[#06718B] flex items-center justify-center">
                  <Store className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-[#11222B]">{product.seller.name}</div>
                  <div className="text-xs text-[#5A6D78]">
                    {product.seller.badge} · {product.seller.city} · {product.seller.yearsActive} yrs active
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-5 text-xs tabular-nums">
                <div>
                  <div className="font-bold text-[#11222B]">{product.seller.responsePct}%</div>
                  <div className="text-[#6B7E89]">Response</div>
                </div>
                <div>
                  <div className="font-bold text-[#11222B]">{product.seller.onTimePct}%</div>
                  <div className="text-[#6B7E89]">On-time ship</div>
                </div>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <ShieldCheck className="w-4 h-4" /> Verified
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tabs: Description / Reviews / Shipping & Size Chart */}
      <section className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
        <div className="flex border-b border-[#E4EBF0] overflow-x-auto">
          {(
            [
              {
                id: 'description',
                label: locale === 'bn' ? 'বিবরণ ও স্পেসিফিকেশন' : 'Description & Specifications',
              },
              {
                id: 'reviews',
                label:
                  locale === 'bn'
                    ? `ক্রেতাদের রিভিউ (${totalReviewCount})`
                    : `Customer Reviews (${totalReviewCount})`,
              },
              {
                id: 'shipping',
                label: locale === 'bn' ? 'ডেলিভারি, এক্সচেঞ্জ ও সাইজ গাইড' : 'Delivery, Exchange & Size Guide',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-5 py-3.5 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'border-[#06718B] text-[#06718B] bg-[#F4F8FA]'
                  : 'border-transparent text-[#5A6D78] hover:text-[#11222B]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-5 sm:p-6">
          {activeTab === 'description' && (
            <div className="space-y-5">
              <p className="text-sm text-[#2B3E48] leading-relaxed max-w-3xl">
                {locale === 'bn' ? product.descriptionBn : product.descriptionEn}
              </p>
              <div className="overflow-x-auto">
                <table className="w-full max-w-2xl text-xs border border-[#E4EBF0] rounded-lg overflow-hidden">
                  <tbody className="divide-y divide-[#EEF3F6]">
                    {Object.entries(product.specs).map(([k, v]) => (
                      <tr key={k}>
                        <th className="w-44 px-4 py-2.5 bg-[#F4F8FA] text-left font-semibold text-[#11222B]">
                          {k}
                        </th>
                        <td className="px-4 py-2.5 text-[#425560]">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'reviews' && (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 min-w-0">
              <div className="space-y-3 min-w-0">
                {data.reviews.length === 0 ? (
                  <p className="text-sm text-[#5A6D78]">
                    No reviews yet for this item. Be the first buyer to share feedback.
                  </p>
                ) : (
                  data.reviews.map((rev) => (
                    <div key={rev.id} className="p-4 rounded-xl border border-[#EEF3F6] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-[#11222B]">{rev.authorName}</span>
                          {rev.verifiedPurchase && (
                            <span className="text-emerald-700 font-medium">Verified Buyer</span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {rev.rating.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-xs text-[#425560] leading-relaxed">{rev.comment}</p>
                      <div className="text-[11px] text-[#8B9BA5]">
                        {new Date(rev.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSubmitReview} className="bg-[#F4F8FA] rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#11222B]">Write a Customer Review</h3>
                <input
                  type="text"
                  required
                  value={revName}
                  onChange={(e) => setRevName(e.target.value)}
                  placeholder="Your name"
                  className="w-full px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs"
                />
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-[#425560]">Rating:</span>
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRevRating(num)}
                      className={`p-1 rounded ${revRating >= num ? 'text-amber-500' : 'text-[#C1CFD7]'}`}
                      aria-label={`Rate ${num} stars`}
                    >
                      <Star className={`w-4 h-4 ${revRating >= num ? 'fill-amber-400' : ''}`} />
                    </button>
                  ))}
                </div>
                <textarea
                  required
                  rows={3}
                  value={revComment}
                  onChange={(e) => setRevComment(e.target.value)}
                  placeholder="Share fabric/build quality, sizing, or delivery experience..."
                  className="w-full px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs"
                />
                <button
                  type="submit"
                  disabled={revBusy}
                  className="w-full py-2.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
                >
                  {revBusy ? 'Submitting...' : 'Post Review'}
                </button>
                {revMsg && (
                  <p className={`text-xs ${revMsg.ok ? 'text-emerald-700' : 'text-[#CF2345]'}`}>
                    {revMsg.text}
                  </p>
                )}
              </form>
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="space-y-5 text-xs text-[#425560]">
              <div className="grid sm:grid-cols-3 gap-3">
                {zoneSummary.slice(0, 3).map((rule) => (
                  <div key={rule.key} className="p-4 rounded-xl bg-[#F4F8FA] space-y-1">
                    <div className="font-bold text-[#11222B]">{rule.labelEn}</div>
                    <p>
                      ৳{rule.baseFeeBdt} base ({rule.etaLabel}).
                      {settings.delivery.freeDeliveryEnabled && settings.delivery.freeDeliveryThresholdBdt > 0
                        ? ` Free above ৳${settings.delivery.freeDeliveryThresholdBdt.toLocaleString()}.`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-xl border border-[#E4EBF0] space-y-1">
                  <div className="font-bold text-[#11222B]">
                    {settings.delivery.openBoxCheckEnabled ? 'Open-Box COD Inspection' : 'Safe Doorstep Delivery'}
                  </div>
                  <p>
                    {settings.delivery.openBoxCheckEnabled
                      ? 'Check size, color, and condition in front of the delivery rider before paying cash.'
                      : 'Sealed parcel handover right at your doorstep across all 64 districts.'}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-[#E4EBF0] space-y-1">
                  <div className="font-bold text-[#11222B]">{settings.policies.returnWindowDays}-Day Size &amp; Defect Exchange</div>
                  <p>{settings.policies.exchangePolicySummary}</p>
                </div>
              </div>

              {product.sizeChart && product.sizeChart.length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-bold text-[#11222B]">Size Chart</div>
                  <div className="overflow-x-auto">
                    <table className="w-full max-w-xl border border-[#E4EBF0] text-xs tabular-nums">
                      <thead className="bg-[#F4F8FA] text-[#11222B]">
                        <tr>
                          <th className="px-3 py-2 text-left">{locale === 'bn' ? 'সাইজ' : 'Size'}</th>
                          <th className="px-3 py-2 text-left">{locale === 'bn' ? 'চেস্ট (সেমি)' : 'Chest (cm)'}</th>
                          <th className="px-3 py-2 text-left">{locale === 'bn' ? 'দৈর্ঘ্য (সেমি)' : 'Length (cm)'}</th>
                          <th className="px-3 py-2 text-left">{locale === 'bn' ? 'চেস্ট (ইঞ্চি)' : 'Chest (in)'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF3F6]">
                        {product.sizeChart.map((row) => (
                          <tr key={row.size}>
                            <td className="px-3 py-2 font-semibold">{row.size}</td>
                            <td className="px-3 py-2">{row.chestCm}</td>
                            <td className="px-3 py-2">{row.lengthCm}</td>
                            <td className="px-3 py-2">{row.chestIn}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Related Products */}
      {data.relatedProducts.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-[#11222B]">
            {locale === 'bn' ? 'সম্পর্কিত পণ্য' : 'Related Products'}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            {data.relatedProducts.map((rel) => (
              <ProductCard
                key={rel.id}
                product={rel}
                locale={locale}
                wished={wishlist.includes(rel.id)}
                onToggleWishlist={onToggleWishlist}
                onOpenProduct={(s) => onNavigate(`/product/${s}`)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Mobile Sticky Action Bar */}
      <div className="lg:hidden fixed bottom-16 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E4EBF0] px-4 py-2.5 shadow-[0_-4px_12px_rgba(17,34,43,0.08)]">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0">
            <div className="text-[10px] text-[#6B7E89] leading-none">
              {locale === 'bn' ? 'মোট' : 'Total'}
            </div>
            <div className="text-base font-bold text-[#CF2345] tabular-nums leading-tight">
              {formatBdt(totalPrice)}
            </div>
          </div>
          <button
            type="button"
            disabled={variant.stockQty <= 0}
            onClick={() => handleAdd(false)}
            className="flex-1 h-10 rounded-xl bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            {variant.stockQty <= 0
              ? locale === 'bn'
                ? 'স্টক শেষ'
                : 'Out of Stock'
              : locale === 'bn'
                ? 'কার্টে যোগ'
                : 'Add to Cart'}
          </button>
          <button
            type="button"
            disabled={variant.stockQty <= 0}
            onClick={() => handleAdd(true)}
            className="flex-1 h-10 rounded-xl bg-[#CF2345] text-white text-xs font-semibold hover:bg-[#B21D3A] disabled:opacity-50"
          >
            {locale === 'bn' ? 'এখনই কিনুন' : 'Buy Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
