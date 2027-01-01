import { ChevronRight } from 'lucide-react';
import type { CategoryItem, Locale, Product } from '../shared/types';
import { ProductVisual } from './ProductVisual';

interface CategoriesPageProps {
  locale: Locale;
  categories: CategoryItem[];
  products: Product[];
  onNavigate: (path: string) => void;
}

export function CategoriesPage({ locale, categories, products, onNavigate }: CategoriesPageProps) {
  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E4EBF0] pb-4">
        <div>
          <nav className="text-xs text-[#6B7E89] mb-1">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="hover:text-[#06718B]"
            >
              Home
            </a>{' '}
            / All Categories
          </nav>
          <h1 className="text-2xl font-bold text-[#11222B]">
            {locale === 'bn' ? 'সকল ক্যাটাগরি ও সাব-ক্যাটাগরি' : 'All Categories & Subcategories'}
          </h1>
          <p className="text-xs text-[#5A6D78] mt-1">
            Browse curated departments available for Ready Stock (24–48h Dhaka) and nationwide Cash on Delivery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
        >
          View All Products ({products.length})
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        {categories.map((cat) => {
          const count = products.filter((p) => p.categorySlug === cat.slug).length;
          return (
            <section
              key={cat.slug}
              className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#06718B]">
                    {locale === 'bn' ? cat.nameBn : cat.nameEn}
                  </h2>
                  <div className="text-xs text-[#6B7E89] tabular-nums">{count} products listed</div>
                </div>
                <a
                  href={`/shop/${cat.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/shop/${cat.slug}`);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#11222B] hover:text-[#06718B]"
                >
                  Shop all <ChevronRight className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {cat.subCategories.map((sub) => (
                  <a
                    key={sub.slug}
                    href={`/shop/${cat.slug}?sub=${sub.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/shop/${cat.slug}?sub=${sub.slug}`);
                    }}
                    className="group space-y-1.5"
                  >
                    <div className="aspect-square rounded-lg overflow-hidden bg-[#F3F6F8]">
                      <ProductVisual
                        src={sub.imageUrl}
                        alt={sub.nameEn}
                        preset={sub.visualPreset}
                        className="group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="text-[11px] font-medium text-[#2B3E48] group-hover:text-[#06718B] text-center truncate">
                      {locale === 'bn' ? sub.nameBn : sub.nameEn}
                    </div>
                  </a>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
