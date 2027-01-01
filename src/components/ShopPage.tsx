import { useEffect, useMemo, useState } from 'react';
import { Filter, SlidersHorizontal, X } from 'lucide-react';
import { filterAndSortProducts } from '../shared/bd';
import type { AvailabilityMode, CategoryItem, Locale, Product } from '../shared/types';
import { ProductCard } from './ProductCard';

interface ShopPageProps {
  locale: Locale;
  categorySlug?: string;
  subcategorySlug?: string;
  query?: string;
  categories: CategoryItem[];
  products: Product[];
  wishlist: string[];
  onToggleWishlist: (productId: string) => void;
  onNavigate: (path: string) => void;
}

export function ShopPage({
  locale,
  categorySlug,
  subcategorySlug,
  query,
  categories,
  products,
  wishlist,
  onToggleWishlist,
  onNavigate,
}: ShopPageProps) {
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [availability, setAvailability] = useState<AvailabilityMode | 'all'>('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [flashSaleOnly, setFlashSaleOnly] = useState(false);
  const [freeDeliveryOnly, setFreeDeliveryOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest'>('popular');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [pageSize, setPageSize] = useState(12);

  useEffect(() => {
    setPageSize(12);
    setSelectedBrand('all');
  }, [categorySlug, subcategorySlug, query]);

  const activeCategory = categories.find((c) => c.slug === categorySlug);
  const activeSub = activeCategory?.subCategories.find((s) => s.slug === subcategorySlug);

  const brands = useMemo(() => {
    const base = categorySlug ? products.filter((p) => p.categorySlug === categorySlug) : products;
    return Array.from(new Set(base.map((p) => p.brand))).sort();
  }, [products, categorySlug]);

  const filtered = useMemo(
    () =>
      filterAndSortProducts(products, {
        q: query,
        category: categorySlug ?? 'all',
        subcategory: subcategorySlug ?? 'all',
        brand: selectedBrand,
        availability,
        minPrice: minPrice ? Number(minPrice) : undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        inStockOnly,
        flashSaleOnly,
        freeDeliveryOnly,
        sort: sortBy,
      }),
    [products, query, categorySlug, subcategorySlug, selectedBrand, availability, minPrice, maxPrice, inStockOnly, flashSaleOnly, freeDeliveryOnly, sortBy]
  );

  const visible = filtered.slice(0, pageSize);

  const resetFilters = () => {
    setSelectedBrand('all');
    setAvailability('all');
    setMinPrice('');
    setMaxPrice('');
    setInStockOnly(false);
    setFlashSaleOnly(false);
    setFreeDeliveryOnly(false);
    setSortBy('popular');
    onNavigate('/products');
  };

  const filterPanel = (
    <div className="space-y-5 text-xs">
      <div className="space-y-2">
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
              className={`w-full text-left px-2.5 py-1.5 rounded-lg ${
                categorySlug === cat.slug
                  ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                  : 'text-[#425560] hover:bg-[#F4F6F8]'
              }`}
            >
              {locale === 'bn' ? cat.nameBn : cat.nameEn}
            </button>
          ))}
        </div>
      </div>

      {activeCategory && activeCategory.subCategories.length > 0 && (
        <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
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

      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">Availability</div>
        <select
          aria-label="Filter by availability"
          value={availability}
          onChange={(e) => setAvailability(e.target.value as AvailabilityMode | 'all')}
          className="w-full px-2.5 py-2 rounded-lg border border-[#D5DFE6] bg-white"
        >
          <option value="all">All Items</option>
          <option value="ready_stock">Ready Stock (24–48h)</option>
          <option value="pre_order">Pre-Order (3–5 days)</option>
        </select>
      </div>

      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">Price Range (BDT)</div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min="0"
            placeholder="Min ৳"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] tabular-nums"
          />
          <input
            type="number"
            min="0"
            placeholder="Max ৳"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] tabular-nums"
          />
        </div>
      </div>

      <div className="space-y-2 border-t border-[#EEF3F6] pt-4">
        <div className="font-bold text-[#11222B]">Brand / Supplier</div>
        <select
          aria-label="Filter by brand"
          value={selectedBrand}
          onChange={(e) => setSelectedBrand(e.target.value)}
          className="w-full px-2.5 py-2 rounded-lg border border-[#D5DFE6] bg-white"
        >
          <option value="all">All Brands</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2 pt-2 border-t border-[#EEF3F6]">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => setInStockOnly(e.target.checked)}
            className="rounded border-[#C1CFD7] accent-[#06718B]"
          />
          <span className="font-medium text-[#2B3E48]">In stock now</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={flashSaleOnly}
            onChange={(e) => setFlashSaleOnly(e.target.checked)}
            className="rounded border-[#C1CFD7] accent-[#06718B]"
          />
          <span className="font-medium text-[#2B3E48]">Flash Sale deals</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={freeDeliveryOnly}
            onChange={(e) => setFreeDeliveryOnly(e.target.checked)}
            className="rounded border-[#C1CFD7] accent-[#06718B]"
          />
          <span className="font-medium text-[#2B3E48]">Free delivery eligible</span>
        </label>
      </div>

      <button
        type="button"
        onClick={resetFilters}
        className="w-full py-2 rounded-lg border border-[#D5DFE6] text-[#425560] font-semibold hover:bg-[#F4F6F8]"
      >
        Clear All Filters
      </button>
    </div>
  );

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Breadcrumb & Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E4EBF0] pb-4">
        <div>
          <nav className="text-xs text-[#6B7E89] mb-1 flex flex-wrap items-center gap-1">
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
              href="/products"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/products');
              }}
              className="hover:text-[#06718B]"
            >
              Products
            </a>
            {activeCategory && (
              <>
                <span>/</span>
                <a
                  href={`/shop/${activeCategory.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/shop/${activeCategory.slug}`);
                  }}
                  className="hover:text-[#06718B]"
                >
                  {activeCategory.nameEn}
                </a>
              </>
            )}
            {activeSub && (
              <>
                <span>/</span>
                <span className="text-[#11222B] font-medium">{activeSub.nameEn}</span>
              </>
            )}
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold text-[#11222B]">
            {query
              ? `Search: "${query}"`
              : activeSub
                ? activeSub.nameEn
                : activeCategory
                  ? locale === 'bn'
                    ? activeCategory.nameBn
                    : activeCategory.nameEn
                  : 'All Products'}
          </h1>
          <p className="text-xs text-[#5A6D78] tabular-nums mt-0.5">
            {filtered.length} products found
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-semibold"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#06718B]" />
            Filters
          </button>
          <select
            aria-label="Sort products"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="px-3 py-2 rounded-lg border border-[#D5DFE6] bg-white text-xs font-medium text-[#11222B]"
          >
            <option value="popular">Best Selling</option>
            <option value="newest">Newest Arrivals</option>
            <option value="rating">Top Rated</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Faceted Layout */}
      <div className="grid lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
        <aside className="hidden lg:block bg-white rounded-xl border border-[#E4EBF0] p-4 sticky top-[116px]">
          <div className="flex items-center gap-2 text-sm font-bold text-[#11222B] pb-3 mb-3 border-b border-[#EEF3F6]">
            <Filter className="w-4 h-4 text-[#06718B]" />
            Filters
          </div>
          {filterPanel}
        </aside>

        <div className="space-y-5 min-w-0">
          {visible.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E4EBF0] p-12 text-center space-y-3">
              <div className="text-base font-bold text-[#11222B]">No matching products</div>
              <p className="text-xs text-[#5A6D78]">
                Try removing a price or offer filter, or search in Banglish (juta, ghori, bag, panjabi).
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {visible.map((product) => (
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
          )}

          {visible.length < filtered.length && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setPageSize((s) => s + 12)}
                className="px-7 py-2.5 rounded-full bg-white border border-[#06718B] text-[#06718B] text-sm font-semibold hover:bg-[#06718B] hover:text-white transition-colors"
              >
                Load More ({filtered.length - visible.length} remaining)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Filters Drawer */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-black/50">
          <div className="w-72 max-w-[85vw] bg-white h-full p-4 overflow-y-auto flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[#EEF3F6] pb-3">
              <span className="font-bold text-sm">Filter Products</span>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                aria-label="Close filters"
              >
                <X className="w-5 h-5 text-[#5A6D78]" />
              </button>
            </div>
            {filterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
