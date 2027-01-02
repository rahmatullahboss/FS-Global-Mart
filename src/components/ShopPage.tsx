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

type SortOption = 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';

const PAGE_LIMIT = 16;

function normalizeSortParam(raw: string | null): SortOption {
  if (raw === 'price_asc' || raw === 'price-asc') return 'price_asc';
  if (raw === 'price_desc' || raw === 'price-desc') return 'price_desc';
  if (raw === 'rating' || raw === 'newest' || raw === 'popular') return raw;
  return 'popular';
}

function readInitialSearchParams() {
  if (typeof window === 'undefined') return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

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
  const [selectedBrand, setSelectedBrand] = useState(
    () => readInitialSearchParams().get('brand') || 'all'
  );
  const [selectedSize, setSelectedSize] = useState(
    () => readInitialSearchParams().get('size') || 'all'
  );
  const [selectedColor, setSelectedColor] = useState(
    () => readInitialSearchParams().get('color') || 'all'
  );
  const [availability, setAvailability] = useState<AvailabilityMode | 'all'>(() => {
    const raw = readInitialSearchParams().get('availability');
    return raw === 'ready_stock' || raw === 'pre_order' ? raw : 'all';
  });
  const [minPrice, setMinPrice] = useState(() => readInitialSearchParams().get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(() => readInitialSearchParams().get('maxPrice') || '');
  const [inStockOnly, setInStockOnly] = useState(() => {
    const p = readInitialSearchParams();
    return p.get('inStockOnly') === 'true' || p.get('inStock') === 'true';
  });
  const [flashSaleOnly, setFlashSaleOnly] = useState(() => {
    const p = readInitialSearchParams();
    return p.get('flashSaleOnly') === 'true' || p.get('flashSale') === 'true';
  });
  const [freeDeliveryOnly, setFreeDeliveryOnly] = useState(() => {
    const p = readInitialSearchParams();
    return p.get('freeDeliveryOnly') === 'true' || p.get('freeDelivery') === 'true';
  });
  const [sortBy, setSortBy] = useState<SortOption>(() =>
    normalizeSortParam(readInitialSearchParams().get('sort'))
  );
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [page, setPage] = useState(() => {
    const n = Number(readInitialSearchParams().get('page'));
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  });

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

  useEffect(() => {
    if (!mobileFilterOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileFilterOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileFilterOpen]);

  // Sync active filters to URL search params so browser Back/Refresh preserves them
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (subcategorySlug) params.set('sub', subcategorySlug);
    if (selectedBrand !== 'all') params.set('brand', selectedBrand);
    if (selectedSize !== 'all') params.set('size', selectedSize);
    if (selectedColor !== 'all') params.set('color', selectedColor);
    if (availability !== 'all') params.set('availability', availability);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (inStockOnly) params.set('inStockOnly', 'true');
    if (flashSaleOnly) params.set('flashSaleOnly', 'true');
    if (freeDeliveryOnly) params.set('freeDeliveryOnly', 'true');
    if (sortBy !== 'popular') params.set('sort', sortBy);
    if (page > 1) params.set('page', String(page));

    const nextSearch = params.toString();
    const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, [
    query,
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

  // Server-side catalog query with debouncing & AbortController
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
        if (inStockOnly) params.set('inStockOnly', 'true');
        if (flashSaleOnly) params.set('flashSaleOnly', 'true');
        if (freeDeliveryOnly) params.set('freeDeliveryOnly', 'true');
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
        <div className="font-bold text-[#11222B]">
          {locale === 'bn' ? 'ক্যাটাগরি' : 'Category'}
        </div>
        <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
          <button
            type="button"
            onClick={() => {
              setMobileFilterOpen(false);
              onNavigate('/products');
            }}
            className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
              !categorySlug ? 'bg-[#E6F4F7] text-[#06718B] font-semibold' : 'text-[#425560] hover:bg-[#F4F6F8]'
            }`}
          >
            {locale === 'bn' ? 'সব ক্যাটাগরি' : 'All Departments'}
          </button>
          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => {
                setMobileFilterOpen(false);
                onNavigate(`/shop/${cat.slug}`);
              }}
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
          <div className="font-bold text-[#11222B]">
            {locale === 'bn' ? 'সাব-ক্যাটাগরি' : 'Subcategory'}
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onNavigate(`/shop/${activeCategory.slug}`)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
                !subcategorySlug ? 'bg-[#E6F4F7] text-[#06718B] font-semibold' : 'text-[#425560] hover:bg-[#F4F6F8]'
              }`}
            >
              {locale === 'bn' ? `সব ${activeCategory.nameBn}` : `All ${activeCategory.nameEn}`}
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

      {/* Availability Filter */}
      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">
          {locale === 'bn' ? 'স্টক ধরন' : 'Availability'}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['all', locale === 'bn' ? 'সব' : 'All'],
              ['ready_stock', locale === 'bn' ? 'রেডি স্টক' : 'Ready Stock'],
              ['pre_order', locale === 'bn' ? 'প্রি-অর্ডার' : 'Pre-Order'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setAvailability(val);
                setPage(1);
              }}
              className={`px-2 py-1.5 rounded-md border text-[11px] font-medium text-center transition-colors ${
                availability === val
                  ? 'bg-[#06718B] text-white border-[#06718B]'
                  : 'bg-white text-[#425560] border-[#D5DFE6] hover:border-[#06718B]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Size Facet */}
      {sizeEntries.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
          <div className="font-bold text-[#11222B]">{locale === 'bn' ? 'সাইজ' : 'Size'}</div>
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
              {locale === 'bn' ? 'সব' : 'All'}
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
          <div className="font-bold text-[#11222B]">{locale === 'bn' ? 'রং' : 'Color'}</div>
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
              {locale === 'bn' ? 'সব' : 'All'}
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
          <div className="font-bold text-[#11222B]">{locale === 'bn' ? 'ব্র্যান্ড' : 'Brand'}</div>
          <select
            value={selectedBrand}
            onChange={(e) => {
              setSelectedBrand(e.target.value);
              setPage(1);
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-[#D5DFE6] bg-white"
          >
            <option value="all">{locale === 'bn' ? 'সব ব্র্যান্ড' : 'All Brands'}</option>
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
        <div className="font-bold text-[#11222B]">
          {locale === 'bn' ? 'দামের সীমা (BDT)' : 'Price Range (BDT)'}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            placeholder={locale === 'bn' ? 'সর্বনিম্ন ৳' : 'Min ৳'}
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
            placeholder={locale === 'bn' ? 'সর্বোচ্চ ৳' : 'Max ৳'}
            className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
          />
        </div>
      </div>

      {/* Quick Toggles */}
      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">{locale === 'bn' ? 'ফিল্টার' : 'Filters'}</div>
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
          <span>{locale === 'bn' ? 'শুধুমাত্র স্টকে আছে' : 'In Stock Only'}</span>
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
          <span>{locale === 'bn' ? 'ফ্ল্যাশ সেল' : 'Flash Sale'}</span>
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
          <span>{locale === 'bn' ? 'ফ্রি ডেলিভারি' : 'Free Delivery'}</span>
        </label>
      </div>

      <button
        type="button"
        onClick={resetFilters}
        className="w-full py-2 rounded-lg border border-[#D5DFE6] text-[#425560] font-semibold hover:bg-[#F4F6F8]"
      >
        {locale === 'bn' ? 'সব ফিল্টার রিসেট করুন' : 'Reset All Filters'}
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
              ? locale === 'bn'
                ? `সার্চ ফলাফল: "${query}"`
                : `Search: "${query}"`
              : activeSub
                ? locale === 'bn'
                  ? activeSub.nameBn
                  : activeSub.nameEn
                : activeCategory
                  ? locale === 'bn'
                    ? activeCategory.nameBn
                    : activeCategory.nameEn
                  : locale === 'bn'
                    ? 'সব পণ্য'
                    : 'All Products'}
          </h1>
          <p className="text-xs text-[#5A6D78] mt-0.5 tabular-nums">
            {loading
              ? locale === 'bn'
                ? 'ক্যাটালগ লোড হচ্ছে...'
                : 'Loading catalog...'
              : locale === 'bn'
                ? `${total.toLocaleString()} টি পণ্য পাওয়া গেছে`
                : `${total.toLocaleString()} items found`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold"
          >
            <Filter className="w-3.5 h-3.5" />
            {locale === 'bn' ? 'ফিল্টার' : 'Filters'}
          </button>

          <div className="inline-flex items-center gap-1.5 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#5A6D78]" />
            <select
              aria-label={locale === 'bn' ? 'পণ্য সাজান' : 'Sort products'}
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortOption);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-[#D5DFE6] bg-white text-xs font-medium"
            >
              <option value="popular">{locale === 'bn' ? 'সবচেয়ে জনপ্রিয়' : 'Most Popular'}</option>
              <option value="newest">{locale === 'bn' ? 'নতুন এসেছে' : 'Newest Arrivals'}</option>
              <option value="price_asc">{locale === 'bn' ? 'দাম: কম থেকে বেশি' : 'Price: Low to High'}</option>
              <option value="price_desc">{locale === 'bn' ? 'দাম: বেশি থেকে কম' : 'Price: High to Low'}</option>
              <option value="rating">{locale === 'bn' ? 'সর্বোচ্চ রেটিং' : 'Top Rated'}</option>
            </select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start min-w-0">
        <aside className="hidden lg:block bg-white rounded-2xl border border-[#E4EBF0] p-4 sticky top-[116px]">
          {filterPanel}
        </aside>

        <div className="space-y-6 min-w-0">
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
              <p className="text-sm font-semibold text-[#11222B]">
                {locale === 'bn' ? 'আপনার ফিল্টারের সাথে কোনো পণ্য মেলেনি।' : 'No products match your filters.'}
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
              >
                {locale === 'bn' ? 'ফিল্টার মুছুন' : 'Clear Filters'}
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
                    {locale === 'bn' ? 'আগের পেজ' : 'Previous'}
                  </button>
                  <span className="text-xs font-medium text-[#5A6D78] tabular-nums">
                    {locale === 'bn' ? `পেজ ${page} / ${totalPages}` : `Page ${page} of ${totalPages}`}
                  </span>
                  <button
                    type="button"
                    disabled={!hasMore && page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3.5 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold disabled:opacity-40"
                  >
                    {locale === 'bn' ? 'পরের পেজ' : 'Next'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {mobileFilterOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'ক্যাটালগ ফিল্টার' : 'Filter catalog'}
        >
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileFilterOpen(false)} />
          <div className="relative z-10 w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4EBF0] pb-3">
              <span className="font-bold text-sm">
                {locale === 'bn' ? 'ক্যাটালগ ফিল্টার' : 'Filter Catalog'}
              </span>
              <button
                type="button"
                aria-label={locale === 'bn' ? 'ফিল্টার বন্ধ করুন' : 'Close filters'}
                onClick={() => setMobileFilterOpen(false)}
              >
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
