import { Heart, Star } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { Locale, Product } from '../shared/types';
import { ProductVisual } from './ProductVisual';

interface ProductCardProps {
  product: Product;
  locale: Locale;
  wished: boolean;
  onToggleWishlist: (productId: string) => void;
  onOpenProduct: (slug: string) => void;
  compact?: boolean;
}

export function ProductCard({
  product,
  locale,
  wished,
  onToggleWishlist,
  onOpenProduct,
  compact = false,
}: ProductCardProps) {
  const title = locale === 'bn' ? product.titleBn : product.titleEn;
  const discountPct =
    product.compareAtBdt && product.compareAtBdt > product.priceBdt
      ? Math.round(((product.compareAtBdt - product.priceBdt) / product.compareAtBdt) * 100)
      : 0;

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={() => onOpenProduct(product.slug)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenProduct(product.slug);
        }
      }}
      className={`group cursor-pointer bg-white rounded-xl border border-[#E4EBF0] overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-[#06718B]/40 ${
        compact ? 'w-[196px] sm:w-[214px] shrink-0' : ''
      }`}
    >
      <div className="relative aspect-square bg-[#F3F6F8] overflow-hidden">
        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenProduct(product.slug);
          }}
          className="w-full h-full block"
          aria-label={`View ${title}`}
        >
          <ProductVisual
            src={product.imageUrl}
            alt={title}
            preset={product.visualPreset}
            className="group-hover:scale-[1.03] transition-transform duration-300"
          />
        </a>

        {/* Minimal single corner micro-indicator matching SkyBuyBD */}
        <div className="absolute top-2 left-2 flex flex-col gap-1 items-start pointer-events-none">
          {discountPct >= 15 && (
            <span className="px-1.5 py-0.5 rounded bg-[#CF2345] text-white text-[10px] font-bold tabular-nums">
              -{discountPct}%
            </span>
          )}
          {!discountPct && product.isNew && (
            <span className="px-1.5 py-0.5 rounded bg-[#06718B] text-white text-[10px] font-semibold">
              NEW
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product.id);
          }}
          aria-label={`Save ${title} to wishlist`}
          className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-white/92 flex items-center justify-center text-[#5A6D78] hover:text-[#CF2345] shadow-sm transition-colors"
        >
          <Heart className={`w-4 h-4 ${wished ? 'fill-[#CF2345] text-[#CF2345]' : ''}`} />
        </button>
      </div>

      <div className="p-3 flex-1 flex flex-col gap-1.5">
        <a
          href={`/product/${product.slug}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpenProduct(product.slug);
          }}
          className="text-left text-[13px] font-semibold text-[#11222B] line-clamp-2 leading-snug group-hover:text-[#06718B] transition-colors min-h-[2.45rem]"
        >
          {title}
        </a>

        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-[15px] font-bold text-[#CF2345] tabular-nums">
            {formatBdt(product.priceBdt)}
          </span>
          {product.compareAtBdt && product.compareAtBdt > product.priceBdt && (
            <span className="text-[11px] text-[#8B9BA5] line-through tabular-nums">
              {formatBdt(product.compareAtBdt)}
            </span>
          )}
        </div>

        <div className="mt-auto pt-1 flex items-center justify-between text-[11px] text-[#5A6D78] tabular-nums gap-1">
          <span className="inline-flex items-center gap-0.5 font-medium text-[#11222B] shrink-0">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            {product.ratingAvg.toFixed(1)}
          </span>
          <span className="truncate">
            {product.soldCount.toLocaleString()} sold
          </span>
        </div>

        <div className="text-[11px] text-[#6B7E89] flex items-center justify-between gap-1 border-t border-[#F0F4F7] pt-1.5">
          <span className="truncate">
            {product.freeDelivery
              ? 'Free Delivery'
              : product.availability === 'ready_stock'
                ? 'Ready Stock · 24–48h'
                : 'Pre-Order · 3–5d'}
          </span>
          {product.isPremiumSeller && (
            <span className="text-[10px] font-semibold text-[#06718B] shrink-0">Verified</span>
          )}
        </div>
      </div>
    </article>
  );
}
