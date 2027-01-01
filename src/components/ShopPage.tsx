import { useEffect, useState } from 'react';
import { Filter, SlidersHorizontal, X } from 'lucide-react';
import type {
  AvailabilityMode,
  CategoryItem,
  Locale,
  Product,
  ProductFacets,
} from '../shared/types';
import { ProductCard } from './ProductCard';

interface ShopPageProps {
  locale: Locale;
  categorySlug?: string;
  subcategorySlug?: string;
  query?: string;
  categories: CategoryItem[];
  products?: Product[];
  wishlist: string[];
  onToggleWishlist: (productId: string) => void;
  onNavigate: (path: string) => void;
}

const PAGE_LIMIT = 16;

export function ShopPage({
  locale,
  categorySlug,
  subcategorySlug,
  query,
  categories,
  wishlist,
  onToggleWishlist,
  onNavigate,
}: ShopPageProps) {
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [selectedSize, setSelectedSize] = useState('all');
  const [selectedColor, setSelectedColor] = useState('all');
  const [availability, setAvailability] = useState<AvailabilityMode | 'all'>('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [flashSaleOnly, setFlashSaleOnly] = useState(false);
  const [freeDeliveryOnly, setFreeDeliveryOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'popular' | 'price-asc' | 'price-desc' | 'rating' | 'newest'>('popular');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [facets, setFacets] = useState<ProductFacets>({
    brands: {},
    sizes: {},
    colors: {},
    categories: {},
  });
  const [loading, setLoading] = useState(true);
  const [engine, setEngine] = useState<string>('postgres');

  useEffect(() => {
    setPage(1);
    setSelectedBrand('all');
    setSelectedSize('all');
    setSelectedColor('all');
  }, [categorySlug, subcategorySlug, query]);

  // Server-side catalog query with debouncing & AbortController (scales to 20,000+ SKUs)
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (query) params.set('q', query);
        if (categorySlug) params.set('category', categorySlug);
        if (subcategorySlug) params.set('subcategory', subcategorySlug);
        if (selectedBrand !== 'all') params.set('brand', selectedBrand);
        if (selectedSize !== 'all') params.set('size', selectedSize);
        if (selectedColor !== 'all') params.set('color', selectedColor);
        if (availability !== 'all') params.set('availability', availability);
        if (minPrice) params.set('minPrice', minPrice);
        if (maxPrice) params.set('maxPrice', maxPrice);
        if (inStockOnly) params.set('inStock', 'true');
        if (flashSaleOnly) params.set('flashSale', 'true');
        if (freeDeliveryOnly) params.set('freeDelivery', 'true');
        params.set('sort', sortBy);
        params.set('page', String(page));
        params.set('limit', String(PAGE_LIMIT));

        const res = await fetch(`/api/v1/products?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json();
        const payload = json?.data ?? json;
        if (Array.isArray(payload?.items)) {
          setItems(payload.items);
          setTotal(Number(payload.total ?? payload.items.length));
          setHasMore(Boolean(payload.hasMore));
          if (payload.facets) setFacets(payload.facets);
          if (payload.engine) setEngine(payload.engine);
        } else if (Array.isArray(payload)) {
          setItems(payload);
          setTotal(Number(json?.meta?.total ?? payload.length));
          setHasMore(Boolean(json?.meta?.hasMore));
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.warn('Catalog query error:', err);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    query,
    categorySlug,
    subcategorySlug,
    selectedBrand,
    selectedSize,
    selectedColor,
    availability,
    minPrice,
    maxPrice,
    inStockOnly,
    flashSaleOnly,
    freeDeliveryOnly,
    sortBy,
    page,
  ]);

  const activeCategory = categories.find((c) => c.slug === categorySlug);
  const activeSub = activeCategory?.subCategories.find((s) => s.slug === subcategorySlug);

  const brandEntries = Object.entries(facets.brands).sort((a, b) => b[1] - a[1]);
  const sizeEntries = Object.entries(facets.sizes).sort((a, b) => b[1] - a[1]);
  const colorEntries = Object.entries(facets.colors).sort((a, b) => b[1] - a[1]);

  const resetFilters = () => {
    setSelectedBrand('all');
    setSelectedSize('all');
    setSelectedColor('all');
    setAvailability('all');
    setMinPrice('');
    setMaxPrice('');
    setInStockOnly(false);
    setFlashSaleOnly(false);
    setFreeDeliveryOnly(false);
    setSortBy('popular');
    setPage(1);
    onNavigate('/products');
  };

  const filterPanel = (
    <div className="space-y-5 text-xs">
      <div className="space-y-2 lg:hidden">
        <div className="font-bold text-[#11222B]">Category</div>
        <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
          <button
            type="button"
            onClick={() => onNavigate('/products')}
            className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
              !categorySlug ? 'bg-[#E6F4F7] text-[#06718B] font-semibold' : 'text-[#425560] hover:bg-[#F4F6F8]'
            }`}
          >
            All Departments
          </button>
          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => onNavigate(`/shop/${cat.slug}`)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between ${
                categorySlug === cat.slug
                  ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                  : 'text-[#425560] hover:bg-[#F4F6F8]'
              }`}
            >
              <span>{locale === 'bn' ? cat.nameBn : cat.nameEn}</span>
              {facets.categories[cat.slug] !== undefined && (
                <span className="text-[10px] text-[#7B8E99] tabular-nums">
                  {facets.categories[cat.slug]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {activeCategory && activeCategory.subCategories.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4 lg:border-t-0 lg:pt-0">
          <div className="font-bold text-[#11222B]">Subcategory</div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onNavigate(`/shop/${activeCategory.slug}`)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
                !subcategorySlug ? 'bg-[#E6F4F7] text-[#06718B] font-semibold' : 'text-[#425560] hover:bg-[#F4F6F8]'
              }`}
            >
              All {activeCategory.nameEn}
            </button>
            {activeCategory.subCategories.map((sub) => (
              <button
                key={sub.slug}
                type="button"
                onClick={() => onNavigate(`/shop/${activeCategory.slug}?sub=${sub.slug}`)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
                  subcategorySlug === sub.slug
                    ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                    : 'text-[#425560] hover:bg-[#F4F6F8]'
                }`}
              >
                {locale === 'bn' ? sub.nameBn : sub.nameEn}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Size Facet */}
      {sizeEntries.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
          <div className="font-bold text-[#11222B]">Size</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedSize('all');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                selectedSize === 'all'
                  ? 'bg-[#06718B] text-white border-[#06718B]'
                  : 'bg-white text-[#425560] border-[#D5DFE6] hover:border-[#06718B]'
              }`}
            >
              All
            </button>
            {sizeEntries.map(([size, count]) => (
              <button
                key={size}
                type="button"
                onClick={() => {
                  setSelectedSize(size);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                  selectedSize === size
                    ? 'bg-[#06718B] text-white border-[#06718B]'
                    : 'bg-white text-[#425560] border-[#D5DFE6] hover:border-[#06718B]'
                }`}
              >
                {size} <span className="opacity-70">({count})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Color Facet */}
      {colorEntries.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
          <div className="font-bold text-[#11222B]">Color</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedColor('all');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                selectedColor === 'all'
                  ? 'bg-[#06718B] text-white border-[#06718B]'
                  : 'bg-white text-[#425560] border-[#D5DFE6] hover:border-[#06718B]'
              }`}
            >
              All
            </button>
            {colorEntries.map(([color, count]) => (
              <button
                key={color}
                type="button"
                onClick={() => {
                  setSelectedColor(color);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium ${
                  selectedColor === color
                    ? 'bg-[#06718B] text-white border-[#06718B]'
                    : 'bg-white text-[#425560] border-[#D5DFE6] hover:border-[#06718B]'
                }`}
              >
                {color} <span className="opacity-70">({count})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Brand Facet */}
      {brandEntries.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
          <div className="font-bold text-[#11222B]">Brand</div>
          <select
            value={selectedBrand}
            onChange={(e) => {
              setSelectedBrand(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-[#D5DFE6] bg-white"
          >
            <option value="all">All Brands</option>
            {brandEntries.map(([brand, count]) => (
              <option key={brand} value={brand}>
                {brand} ({count})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Price Range */}
      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">Price Range (BDT)</div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            placeholder="Min ৳"
            className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
          />
          <input
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(1);
            }}
            placeholder="Max ৳"
            className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
          />
        </div>
      </div>

      {/* Availability & Toggles */}
      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">Filters</div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => {
              setInStockOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded border-[#D5DFE6] text-[#06718B]"
          />
          <span>In Stock Only</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flashSaleOnly}
            onChange={(e) => {
              setFlashSaleOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded border-[#D5DFE6] text-[#06718B]"
          />
          <span>Flash Sale</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={freeDeliveryOnly}
            onChange={(e) => {
              setFreeDeliveryOnly(e.target.checked);
              setPage(1);
            }}
            className="rounded border-[#D5DFE6] text-[#06718B]"
          />
          <span>Free Delivery</span>
        </label>
      </div>

      <button
        type="button"
        onClick={resetFilters}
        className="w-full py-2 rounded-lg border border-[#D5DFE6] text-[#425560] font-semibold hover:bg-[#F4F6F8]"
      >
        Reset All Filters
      </button>
    </div>
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4EBF0] pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#11222B]">
            {query
              ? `Search: "${query}"`
              : activeSub
                ? locale === 'bn'
                  ? activeSub.nameBn
                  : activeSub.nameEn
                : activeCategory
                  ? locale === 'bn'
                    ? activeCategory.nameBn
                    : activeCategory.nameEn
                  : 'All Products'}
          </h1>
          <p className="text-xs text-[#5A6D78] mt-0.5 tabular-nums">
            {loading ? 'Loading catalog...' : `${total.toLocaleString()} items found`} · Engine:{' '}
            <span className="uppercase font-mono">{engine}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold"
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
          </button>

          <div className="inline-flex items-center gap-1.5 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#5A6D78]" />
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as typeof sortBy);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-[#D5DFE6] bg-white text-xs font-medium"
            >
              <option value="popular">Most Popular</option>
              <option value="newest">Newest Arrivals</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="rating">Top Rated</option>
            </select>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
        <aside className="hidden lg:block bg-white rounded-2xl border border-[#E4EBF0] p-4 sticky top-[116px]">
          {filterPanel}
        </aside>

        <div className="space-y-6">
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[3/4] rounded-2xl bg-white border border-[#E4EBF0] animate-pulse"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-[#11222B]">No products match your filters.</p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                {items.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    locale={locale}
                    wished={wishlist.includes(product.id)}
                    onToggleWishlist={onToggleWishlist}
                    onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3.5 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs font-medium text-[#5A6D78] tabular-nums">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={!hasMore && page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3.5 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {mobileFilterOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileFilterOpen(false)} />
          <div className="relative z-10 w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4EBF0] pb-3">
              <span className="font-bold text-sm">Filter Catalog</span>
              <button type="button" onClick={() => setMobileFilterOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {filterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
