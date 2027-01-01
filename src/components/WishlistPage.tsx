import { Heart, ShoppingBag, Trash2 } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { CartItem, Locale, Product } from '../shared/types';
import { ProductVisual } from './ProductVisual';

interface WishlistPageProps {
  locale: Locale;
  products: Product[];
  wishlistIds: string[];
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (item: CartItem) => void;
  onNavigate: (path: string) => void;
}

export function WishlistPage({
  locale,
  products,
  wishlistIds,
  onToggleWishlist,
  onAddToCart,
  onNavigate,
}: WishlistPageProps) {
  const saved = wishlistIds
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  if (saved.length === 0) {
    return (
      <div className="max-w-[840px] mx-auto px-4 lg:px-6 py-16 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-[#FEF2F4] text-[#CF2345] flex items-center justify-center">
          <Heart className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-[#11222B]">Your wishlist is empty</h1>
        <p className="text-xs text-[#5A6D78]">
          Save your favorite sneakers, bags, watches, and apparel to compare or buy later.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-6 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70]"
        >
          Explore Catalog
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      <div className="border-b border-[#E4EBF0] pb-4 flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#11222B]">My Wishlist</h1>
          <p className="text-xs text-[#5A6D78] tabular-nums">{saved.length} saved products</p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {saved.map((product) => {
          const title = locale === 'bn' ? product.titleBn : product.titleEn;
          const v = product.variants[0]!;
          return (
            <article
              key={product.id}
              className="bg-white rounded-xl border border-[#E4EBF0] overflow-hidden flex flex-col"
            >
              <a
                href={`/product/${product.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/product/${product.slug}`);
                }}
                className="aspect-square bg-[#F3F6F8] block overflow-hidden"
              >
                <ProductVisual src={product.imageUrl} alt={title} preset={product.visualPreset} />
              </a>
              <div className="p-3.5 flex-1 flex flex-col gap-2">
                <a
                  href={`/product/${product.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/product/${product.slug}`);
                  }}
                  className="text-xs font-semibold text-[#11222B] line-clamp-2 hover:text-[#06718B]"
                >
                  {title}
                </a>
                <div className="text-sm font-bold text-[#CF2345] tabular-nums">
                  {formatBdt(product.priceBdt)}
                </div>
                <div className="mt-auto flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onAddToCart({
                        productId: product.id,
                        productSlug: product.slug,
                        titleEn: product.titleEn,
                        titleBn: product.titleBn,
                        variantId: v.id,
                        variantLabel: v.label,
                        imageUrl: product.imageUrl,
                        visualPreset: product.visualPreset,
                        unitPriceBdt: v.priceBdt,
                        costPriceBdt: v.costPriceBdt,
                        qty: 1,
                        weightGrams: v.weightGrams,
                        availability: product.availability,
                        selected: true,
                      })
                    }
                    className="flex-1 h-9 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] inline-flex items-center justify-center gap-1.5"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    Add to Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleWishlist(product.id)}
                    aria-label="Remove from wishlist"
                    className="w-9 h-9 rounded-lg border border-[#D5DFE6] text-[#5A6D78] hover:text-[#CF2345] flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
