import { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Gem,
  Package,
  Play,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  Sparkles,
  Truck,
  Watch,
  X,
} from 'lucide-react';
import type { CategoryItem, HeroSlide, Locale, Product, VideoReel } from '../shared/types';
import { ProductCard } from './ProductCard';
import { ProductVisual } from './ProductVisual';

interface HomePageProps {
  locale: Locale;
  slides: HeroSlide[];
  videoReels: VideoReel[];
  categories: CategoryItem[];
  products: Product[];
  wishlist: string[];
  loading: boolean;
  onToggleWishlist: (productId: string) => void;
  onNavigate: (path: string) => void;
}

export function HomePage({
  locale,
  slides,
  videoReels,
  categories,
  products,
  wishlist,
  loading,
  onToggleWishlist,
  onNavigate,
}: HomePageProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [activeReel, setActiveReel] = useState<VideoReel | null>(null);
  const [loveCount, setLoveCount] = useState(12);
  const reelScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [slides.length]);

  const currentSlide = slides[slideIdx] ?? slides[0];

  // Exact SkyBuyBD 4-panel 2x2 Sub-Category Showcase Grid
  const showcasePanels = [
    {
      title: locale === 'bn' ? 'সব অনুষ্ঠানের জুতা' : 'Shoes for all Occasions',
      categorySlug: 'shoes',
      cat: categories.find((c) => c.slug === 'shoes'),
    },
    {
      title: locale === 'bn' ? 'ব্যাগের বিশাল সংগ্রহ' : 'Huge Collection of Bags',
      categorySlug: 'bags',
      cat: categories.find((c) => c.slug === 'bags'),
    },
    {
      title: locale === 'bn' ? 'স্টাইলিশ গহনা' : 'Stylish Jewelry',
      categorySlug: 'jewelry',
      cat: categories.find((c) => c.slug === 'jewelry'),
    },
    {
      title: locale === 'bn' ? 'আধুনিক ঘড়ি' : 'Unique Watches',
      categorySlug: 'watches',
      cat: categories.find((c) => c.slug === 'watches'),
    },
  ];

  // Horizontal Category Carousels
  const categoryRows = [
    { slug: 'shoes', title: locale === 'bn' ? 'জুতা কালেকশন' : 'Shoes', icon: ShoppingBag },
    { slug: 'bags', title: locale === 'bn' ? 'ব্যাগ কালেকশন' : 'Bags', icon: Briefcase },
    { slug: 'jewelry', title: locale === 'bn' ? 'গহনা কালেকশন' : 'Jewelry', icon: Gem },
    { slug: 'watches', title: locale === 'bn' ? 'ঘড়ি কালেকশন' : 'Watches', icon: Watch },
    { slug: 'mens-wear', title: locale === 'bn' ? 'ছেলেদের পোশাক' : 'Mens Wear', icon: Shirt },
  ];

  const scrollReels = (dir: -1 | 1) => {
    reelScrollRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const visibleLoveProducts = products.slice(0, loveCount);

  return (
    <div className="max-w-[1280px] mx-auto px-4 lg:px-6 py-4 sm:py-5 space-y-6">
      {/* 1. Full-Width Multi-Slide Hero Carousel */}
      {currentSlide && (
        <section
          className="relative rounded-2xl overflow-hidden min-h-[280px] md:min-h-[340px] flex items-center"
          style={{ backgroundColor: currentSlide.bgTone }}
        >
          {currentSlide.imageUrl && (
            <img
              src={currentSlide.imageUrl}
              alt={currentSlide.titleEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-right transition-opacity duration-500"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#043442]/95 via-[#06586D]/90 to-[#06586D]/75 md:via-[#06586D]/75 md:to-transparent" />

          <div className="relative z-10 p-6 pb-12 sm:py-10 sm:pl-16 sm:pr-12 md:py-12 md:pl-16 max-w-2xl space-y-3.5 text-white">
            <div className="text-xs font-medium text-[#BFE9F2]">
              {locale === 'bn' ? currentSlide.eyebrowBn : currentSlide.eyebrowEn}
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold leading-tight text-balance">
              {locale === 'bn' ? currentSlide.titleBn : currentSlide.titleEn}
            </h1>
            <p className="text-xs sm:text-sm text-[#DCEEF2] leading-relaxed max-w-md">
              {locale === 'bn' ? currentSlide.subtitleBn : currentSlide.subtitleEn}
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onNavigate(currentSlide.ctaPath)}
                className="px-5 py-2.5 text-xs sm:text-sm font-semibold rounded-lg bg-white text-[#06586D] hover:bg-[#E6F4F7] transition-colors whitespace-nowrap"
              >
                {locale === 'bn' ? currentSlide.ctaLabelBn : currentSlide.ctaLabelEn}
              </button>
              <button
                type="button"
                onClick={() => onNavigate(currentSlide.secondaryPath)}
                className="px-5 py-2.5 text-xs sm:text-sm font-semibold rounded-lg border border-white/50 text-white hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                {locale === 'bn' ? currentSlide.secondaryLabelBn : currentSlide.secondaryLabelEn}
              </button>
            </div>
          </div>

          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)}
                aria-label="Previous slide"
                className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-white/20 hover:bg-white/35 text-white items-center justify-center backdrop-blur-sm"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSlideIdx((prev) => (prev + 1) % slides.length)}
                aria-label="Next slide"
                className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-white/20 hover:bg-white/35 text-white items-center justify-center backdrop-blur-sm"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`Go to slide ${idx + 1}`}
                    onClick={() => setSlideIdx(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === slideIdx ? 'w-6 bg-white' : 'w-2 bg-white/45 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* 2. Product Review & Unboxing Reels (only shown when real reels exist) */}
      {videoReels.length > 0 && (
        <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#11222B]">
              {locale === 'bn' ? 'প্রোডাক্ট রিভিউ ও আনবক্সিং ভিডিও' : 'Product Reviews & Unboxing Reels'}
            </h2>
            <p className="text-xs text-[#5A6D78]">
              {locale === 'bn'
                ? 'অর্ডারের আগে আসল কোয়ালিটি ও ফিট দেখে নিন'
                : 'Real quality checks, fit demos, and unboxing highlights'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollReels(-1)}
              aria-label="Scroll reels left"
              className="w-8 h-8 rounded-full border border-[#D5DFE6] bg-white flex items-center justify-center hover:bg-[#F4F6F8]"
            >
              <ChevronLeft className="w-4 h-4 text-[#11222B]" />
            </button>
            <button
              type="button"
              onClick={() => scrollReels(1)}
              aria-label="Scroll reels right"
              className="w-8 h-8 rounded-full border border-[#D5DFE6] bg-white flex items-center justify-center hover:bg-[#F4F6F8]"
            >
              <ChevronRight className="w-4 h-4 text-[#11222B]" />
            </button>
          </div>
        </div>

        <div ref={reelScrollRef} className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
          {videoReels.map((reel) => (
            <button
              key={reel.id}
              type="button"
              onClick={() => setActiveReel(reel)}
              className="group w-[228px] sm:w-[244px] shrink-0 snap-start bg-white rounded-xl border border-[#E4EBF0] overflow-hidden text-left hover:shadow-md transition-shadow"
            >
              <div className="relative aspect-[16/10] bg-[#11222B] overflow-hidden">
                <ProductVisual
                  src={reel.imageUrl}
                  alt={reel.title}
                  preset={reel.visualPreset}
                  className="opacity-90 group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="w-10 h-10 rounded-full bg-white/90 text-[#06718B] flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                    <Play className="w-4 h-4 fill-[#06718B] ml-0.5" />
                  </span>
                </span>
                <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono tabular-nums">
                  {reel.duration}
                </span>
              </div>
              <div className="p-3 space-y-1">
                <div className="text-xs font-semibold text-[#11222B] line-clamp-2 leading-snug">
                  {reel.title}
                </div>
                <div className="text-[11px] text-[#6B7E89] flex items-center justify-between">
                  <span>{reel.date}</span>
                  <span className="tabular-nums">{reel.viewsLabel}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
      )}

      {/* 3. Ecosystem Banner + 4-Column Service Trust Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          {
            icon: Truck,
            title: locale === 'bn' ? 'ঢাকায় ২৪–৪৮ ঘণ্টায় ডেলিভারি' : '24–48h Dhaka Metro Delivery',
            sub: locale === 'bn' ? 'ঢাকা ৳৬০ · সাব-ঢাকা ৳১০০ · সারা দেশ ৳১২০' : 'Dhaka ৳60 · Sub-Dhaka ৳100 · BD ৳120',
            path: '/delivery-info',
          },
          {
            icon: ShieldCheck,
            title: locale === 'bn' ? 'ওপেন-বক্স সিওডি চেক' : 'Open-Box COD Check',
            sub: locale === 'bn' ? 'রাইডারের সামনে দেখে পেমেন্ট করুন' : 'Inspect parcel before paying cash',
            path: '/delivery-info',
          },
          {
            icon: Package,
            title: locale === 'bn' ? 'কম্বো ডিল ও ফ্ল্যাশ সেল' : 'Combo Deals & Flash Sale',
            sub: locale === 'bn' ? '৳৩,৫০০+ অর্ডারে ফ্রি ডেলিভারি' : 'Free delivery on orders ৳3,500+',
            path: '/products',
          },
          {
            icon: Sparkles,
            title: locale === 'bn' ? '৭ দিনে সহজ সাইজ এক্সচেঞ্জ' : '7-Day Easy Size Exchange',
            sub: locale === 'bn' ? 'বিকাশ · নগদ · ৬৪ জেলায় কুরিয়ার' : 'bKash · Nagad · Nationwide courier',
            path: '/return-refund-policy',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.path)}
              className="bg-white rounded-xl border border-[#E4EBF0] px-4 py-3.5 flex items-center gap-3 text-left hover:border-[#06718B]/45 transition-colors"
            >
              <div className="w-10 h-10 rounded-lg bg-[#E6F4F7] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-[#06718B]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#11222B] leading-snug">{card.title}</div>
                <div className="text-[11px] text-[#5A6D78] leading-snug mt-0.5 line-clamp-2">
                  {card.sub}
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* 4. 4-Column 2×2 Sub-Category Image Cards (Exact SkyBuyBD visual pattern!) */}
      <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {showcasePanels.map((panel) => {
          const subs = (panel.cat?.subCategories ?? []).slice(0, 4);
          return (
            <div
              key={panel.categorySlug}
              className="bg-white rounded-xl border border-[#E4EBF0] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#06718B] truncate">{panel.title}</h2>
                <button
                  type="button"
                  onClick={() => onNavigate(`/shop/${panel.categorySlug}`)}
                  className="text-[11px] font-semibold text-[#5A6D78] hover:text-[#06718B] whitespace-nowrap"
                >
                  View all
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 flex-1">
                {subs.map((sub) => (
                  <a
                    key={sub.slug}
                    href={`/shop/${panel.categorySlug}?sub=${sub.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(`/shop/${panel.categorySlug}?sub=${sub.slug}`);
                    }}
                    className="group flex flex-col gap-1"
                  >
                    <div className="aspect-square rounded-lg overflow-hidden bg-[#F3F6F8]">
                      <ProductVisual
                        src={sub.imageUrl}
                        alt={sub.nameEn}
                        preset={sub.visualPreset}
                        className="group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <span className="text-[11px] font-medium text-[#2B3E48] group-hover:text-[#06718B] truncate text-center">
                      {locale === 'bn' ? sub.nameBn : sub.nameEn}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          );
        })}
      </section>

      {/* 5. Per-Category Horizontal Product Carousels */}
      {categoryRows.map((row) => {
        const items = products.filter((p) => p.categorySlug === row.slug);
        if (items.length === 0) return null;
        const Icon = row.icon;
        return (
          <section key={row.slug} className="space-y-3">
            <div className="flex items-center justify-between border-b border-[#E4EBF0] pb-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-lg bg-[#E6F4F7] text-[#06718B] flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </span>
                <h2 className="text-base sm:text-lg font-bold text-[#11222B]">{row.title}</h2>
              </div>
              <a
                href={`/shop/${row.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/shop/${row.slug}`);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#06718B] hover:underline whitespace-nowrap"
              >
                {locale === 'bn' ? 'সব দেখুন' : 'See All'}
                <ChevronRight className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="flex gap-3.5 overflow-x-auto pb-2">
              {items.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  locale={locale}
                  compact
                  wished={wishlist.includes(product.id)}
                  onToggleWishlist={onToggleWishlist}
                  onOpenProduct={(slug) => onNavigate(`/product/${slug}`)}
                />
              ))}
            </div>
          </section>
        );
      })}

      {/* 6. "You May Love" Dense Product Grid with Load More Pagination */}
      <section className="space-y-4 pt-2">
        <div className="flex items-center justify-between border-b border-[#E4EBF0] pb-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#CF2345]" />
            <h2 className="text-lg font-bold text-[#11222B]">
              {locale === 'bn' ? 'আপনার পছন্দ হতে পারে' : 'You May Love'}
            </h2>
          </div>
          <span className="text-xs text-[#5A6D78] tabular-nums">
            Showing {visibleLoveProducts.length} of {products.length}
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="bg-white rounded-xl border border-[#E4EBF0] h-72 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {visibleLoveProducts.map((product) => (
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

        {visibleLoveProducts.length < products.length && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setLoveCount((c) => Math.min(products.length, c + 8))}
              className="px-7 py-2.5 rounded-full bg-white border border-[#06718B] text-[#06718B] text-sm font-semibold hover:bg-[#06718B] hover:text-white transition-colors"
            >
              {locale === 'bn' ? 'আরো পণ্য দেখুন' : 'Load More Products'}
            </button>
          </div>
        )}
      </section>

      {/* Interactive Video Reel Player Modal */}
      {activeReel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeReel.title}
        >
          <div className="w-full max-w-lg bg-white rounded-2xl overflow-hidden shadow-2xl">
            <div className="relative aspect-video bg-[#0A2530]">
              <ProductVisual
                src={activeReel.imageUrl}
                alt={activeReel.title}
                preset={activeReel.visualPreset}
                className="opacity-85"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/30 flex flex-col justify-between p-4 text-white">
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded bg-black/50 text-xs font-medium">
                    {activeReel.categoryName} · {activeReel.duration}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveReel(null)}
                    aria-label="Close video preview"
                    className="w-8 h-8 rounded-full bg-black/50 flex items-center justify-center hover:bg-black/75"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-white/80">Product Quality Inspection Clip</div>
                  <h3 className="text-lg font-bold leading-snug">{activeReel.title}</h3>
                </div>
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-[#425560] leading-relaxed">{activeReel.summary}</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-[#6B7E89]">
                  {activeReel.date} · {activeReel.viewsLabel}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = activeReel.productSlug;
                    setActiveReel(null);
                    onNavigate(`/product/${target}`);
                  }}
                  className="px-5 py-2.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] whitespace-nowrap"
                >
                  Open Product Page
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
