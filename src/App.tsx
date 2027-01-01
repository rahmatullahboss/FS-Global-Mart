import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Baby,
  BookOpen,
  Briefcase,
  Camera,
  ChevronRight,
  Gem,
  Glasses,
  Grid2x2,
  Headphones,
  Heart,
  Home,
  Languages,
  LayoutDashboard,
  Menu,
  Search,
  Shirt,
  ShoppingBag,
  Sparkles,
  User,
  Watch,
  X,
} from 'lucide-react';
import { AccountPage } from './components/AccountPage';
import { AdminCommandCenter } from './components/AdminCommandCenter';
import { CartDrawer } from './components/CartDrawer';
import { CartPage } from './components/CartPage';
import { CategoriesPage } from './components/CategoriesPage';
import { CheckoutPage } from './components/CheckoutPage';
import { DocsHubView } from './components/DocsHubView';
import { HomePage } from './components/HomePage';
import { AboutPage, ContactPage, PolicyPage } from './components/InfoPages';
import { LandingFunnelView } from './components/LandingFunnelView';
import { OrderTrackingView } from './components/OrderTrackingView';
import { ProductDetailPage } from './components/ProductDetailPage';
import { ProductVisual } from './components/ProductVisual';
import { ShippingCalculatorPage } from './components/ShippingCalculatorPage';
import { ShopPage } from './components/ShopPage';
import { WishlistPage } from './components/WishlistPage';
import {
  initStoreAnalytics,
  trackAddToCart,
  trackPageView,
  trackPurchase,
} from './lib/analytics';
import {
  apiHeaders,
  getAuthToken,
  loadPersistedCart,
  savePersistedCart,
} from './lib/clientStore';
import { useAppRouter } from './lib/router';
import { applySeoMeta } from './lib/seo';
import { computeComboDiscountForQty, formatBdt } from './shared/bd';
import { DEFAULT_STORE_SETTINGS } from './shared/settings';
import type {
  ApiEnvelope,
  CartItem,
  CategoryItem,
  CouponItem,
  HeroSlide,
  Locale,
  OrderRecord,
  Product,
  StoreSettings,
  UserAccount,
  VideoReel,
} from './shared/types';

interface BootstrapPayload {
  heroBannerUrl?: string;
  heroSlides: HeroSlide[];
  videoReels: VideoReel[];
  categories: CategoryItem[];
  products?: Product[];
  featured?: Product[];
  trending?: Product[];
  flashSale?: Product[];
  coupons: CouponItem[];
  settings?: StoreSettings;
  featuredFunnelSlug?: string;
}

function CategoryIcon({ iconKey }: { iconKey: CategoryItem['iconKey'] }) {
  const cls = 'w-4 h-4 text-[#06718B] shrink-0';
  switch (iconKey) {
    case 'bags':
      return <Briefcase className={cls} />;
    case 'jewelry':
      return <Gem className={cls} />;
    case 'shoes':
      return <ShoppingBag className={cls} />;
    case 'beauty':
      return <Sparkles className={cls} />;
    case 'mens':
      return <Shirt className={cls} />;
    case 'women':
      return <Sparkles className={cls} />;
    case 'eyewear':
      return <Glasses className={cls} />;
    case 'baby':
      return <Baby className={cls} />;
    case 'watches':
      return <Watch className={cls} />;
    case 'gadgets':
      return <Headphones className={cls} />;
  }
}

export default function App() {
  const { route, pathname, navigate } = useAppRouter();
  const [locale, setLocale] = useState<Locale>('en');

  const [slides, setSlides] = useState<HeroSlide[]>([]);
  const [videoReels, setVideoReels] = useState<VideoReel[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadPersistedCart());
  const [checkoutCoupon, setCheckoutCoupon] = useState('');
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [user, setUser] = useState<UserAccount | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<Product[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);

  // Image search modal
  const [imageSearchOpen, setImageSearchOpen] = useState(false);
  const [imgSearchHint, setImgSearchHint] = useState('');
  const [imgSearchMatches, setImgSearchMatches] = useState<Product[]>([]);
  const [imgSearchFileLabel, setImgSearchFileLabel] = useState<string | null>(null);

  const searchWrapRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/storefront/bootstrap', { credentials: 'include' });
      const json = (await res.json()) as ApiEnvelope<BootstrapPayload> | BootstrapPayload;
      const payload =
        'data' in json && json.data ? json.data : (json as BootstrapPayload);
      if (!payload || !Array.isArray(payload.categories)) {
        setLoadError('Failed to load storefront catalog.');
        return;
      }
      setSlides(payload.heroSlides ?? []);
      setVideoReels(payload.videoReels ?? []);
      setCategories(payload.categories ?? []);
      // Combine lightweight curated slices (featured, trending, flashSale) without dumping all SKUs
      const curatedMap = new Map<string, Product>();
      for (const list of [payload.products, payload.featured, payload.trending, payload.flashSale]) {
        for (const p of list ?? []) {
          curatedMap.set(p.id, p);
        }
      }
      setProducts(Array.from(curatedMap.values()));
      setCoupons(payload.coupons ?? []);
      if (payload.settings) {
        setSettings(payload.settings);
      }
      setLoadError(null);
    } catch {
      setLoadError('Unable to reach FS Global Mart API.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWishlist = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/wishlist', { headers: apiHeaders() });
      const json = (await res.json()) as ApiEnvelope<{ productIds: string[] }>;
      if (json.success && Array.isArray(json.data?.productIds)) {
        setWishlist(json.data.productIds);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
    void loadWishlist();
    if (getAuthToken()) {
      fetch('/api/v1/account', { headers: apiHeaders() })
        .then((r) => r.json() as Promise<ApiEnvelope<{ user: UserAccount }>>)
        .then((json) => {
          if (json.success && json.data) setUser(json.data.user);
        })
        .catch(() => {});
    }
  }, [loadBootstrap, loadWishlist]);

  useEffect(() => {
    savePersistedCart(cartItems);
  }, [cartItems]);

  useEffect(() => {
    if (route.name !== 'product') {
      applySeoMeta({
        title: settings.policies.metaTitle || `${settings.store.storeName} — Online Shopping Bangladesh`,
        description:
          settings.policies.metaDescription ||
          'Authentic products with fast Cash on Delivery across all 64 districts of Bangladesh.',
        canonicalPath: window.location.pathname,
        imageUrl: settings.store.logoUrl || undefined,
      });
    }
  }, [route.name, settings.policies.metaTitle, settings.policies.metaDescription, settings.store.storeName, settings.store.logoUrl]);

  // Server-side instant search with debouncing & AbortController (Meilisearch + PG fallback)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/search?q=${encodeURIComponent(q)}&limit=8`, {
          signal: controller.signal,
        });
        const json = await res.json();
        const items = json?.data?.items ?? json?.items ?? (Array.isArray(json?.data) ? json.data : []);
        if (Array.isArray(items)) setSearchMatches(items);
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setSearchMatches([]);
        }
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const totalCartCount = cartItems.reduce((sum, i) => sum + i.qty, 0);

  const handleToggleWishlist = async (productId: string) => {
    // Optimistic update then sync to server
    setWishlist((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
    try {
      const res = await fetch('/api/v1/wishlist/toggle', {
        method: 'POST',
        headers: apiHeaders(),
        body: JSON.stringify({ productId }),
      });
      const json = (await res.json()) as ApiEnvelope<{ productIds: string[] }>;
      if (json.success && Array.isArray(json.data?.productIds)) {
        setWishlist(json.data.productIds);
      }
    } catch {
      /* keep optimistic state */
    }
  };

  const handleAddToCart = (incoming: CartItem, goToCheckout = false) => {
    setCartItems((prev) => {
      const idx = prev.findIndex((i) => i.variantId === incoming.variantId);
      if (idx >= 0) {
        const next = [...prev];
        const existing = next[idx]!;
        const cap = incoming.maxStockQty ?? existing.maxStockQty ?? 99;
        const nextQty = Math.min(cap, existing.qty + incoming.qty);
        const tiers = incoming.comboTiers ?? existing.comboTiers;
        next[idx] = {
          ...existing,
          qty: nextQty,
          maxStockQty: cap,
          comboTiers: tiers,
          selected: true,
          comboDiscountBdt: tiers
            ? computeComboDiscountForQty(tiers, nextQty).comboDiscountBdt
            : (existing.comboDiscountBdt ?? 0) + (incoming.comboDiscountBdt ?? 0),
        };
        return next;
      }
      const cap = incoming.maxStockQty ?? 99;
      const safeQty = Math.min(cap, Math.max(1, incoming.qty));
      const comboDiscountBdt = incoming.comboTiers
        ? computeComboDiscountForQty(incoming.comboTiers, safeQty).comboDiscountBdt
        : incoming.comboDiscountBdt ?? 0;
      return [...prev, { ...incoming, qty: safeQty, maxStockQty: cap, comboDiscountBdt, selected: true }];
    });
    trackAddToCart(incoming);
    if (goToCheckout) {
      setCartDrawerOpen(false);
      navigate('/checkout');
    } else {
      setCartDrawerOpen(true);
    }
  };

  const handleUpdateQty = (variantId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.variantId !== variantId) return item;
          const cap = item.maxStockQty ?? 99;
          const nextQty = Math.min(cap, Math.max(0, item.qty + delta));
          const comboDiscountBdt = item.comboTiers
            ? computeComboDiscountForQty(item.comboTiers, nextQty).comboDiscountBdt
            : item.comboDiscountBdt;
          return { ...item, qty: nextQty, comboDiscountBdt };
        })
        .filter((i) => i.qty > 0)
    );
  };

  const handleSetQtyAbsolute = (variantId: string, nextQty: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.variantId !== variantId) return item;
          const cap = item.maxStockQty ?? 99;
          const clamped = Math.min(cap, Math.max(0, nextQty));
          const comboDiscountBdt = item.comboTiers
            ? computeComboDiscountForQty(item.comboTiers, clamped).comboDiscountBdt
            : item.comboDiscountBdt;
          return { ...item, qty: clamped, comboDiscountBdt };
        })
        .filter((i) => i.qty > 0)
    );
  };

  const handleRemoveItem = (variantId: string) => {
    setCartItems((prev) => prev.filter((i) => i.variantId !== variantId));
  };

  const handleToggleSelect = (variantId: string) => {
    setCartItems((prev) =>
      prev.map((i) => (i.variantId === variantId ? { ...i, selected: i.selected === false } : i))
    );
  };

  const handleToggleSelectAll = (selected: boolean) => {
    setCartItems((prev) => prev.map((i) => ({ ...i, selected })));
  };

  useEffect(() => {
    initStoreAnalytics(settings);
  }, [settings]);

  useEffect(() => {
    trackPageView(pathname);
  }, [pathname]);

  const handleOrderPlaced = (order: OrderRecord) => {
    trackPurchase(order);
    setCartItems((prev) => prev.filter((i) => i.selected === false));
    void loadBootstrap();
  };

  const runImageSearch = async (filename: string, hint: string) => {
    const res = await fetch('/api/v1/search/image', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify({ filename, hint }),
    });
    const json = (await res.json()) as ApiEnvelope<Product[]>;
    if (json.success && json.data) setImgSearchMatches(json.data);
  };

  const handleImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImgSearchFileLabel(file.name);
    setImageSearchOpen(true);
    void runImageSearch(file.name, imgSearchHint);
  };

  const submitSearch = () => {
    const q = searchQuery.trim();
    setSearchFocused(false);
    navigate(q ? `/products?q=${encodeURIComponent(q)}` : '/products');
  };

  const funnelProduct =
    route.name === 'funnel'
      ? products.find((p) => p.slug === route.slug) ?? products[0]
      : products.find((p) => p.slug === 'royal-cotton-panjabi') ?? products[0];

  const isSidebarCategoryActive = (slug: string) =>
    route.name === 'shop' && route.categorySlug === slug;

  return (
    <div className="min-h-screen flex bg-[#F4F6F8] text-[#11222B]">
      {/* Persistent Desktop Left Category Rail (Signature SkyBuyBD shell) */}
      <aside className="hidden lg:flex flex-col w-[212px] shrink-0 bg-white border-r border-[#E4EBF0] sticky top-0 h-screen z-30 no-print">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
          className="h-16 px-5 flex items-center gap-2 border-b border-[#EEF3F6] text-left"
        >
          {settings.store.logoUrl ? (
            <img
              src={settings.store.logoUrl}
              alt={settings.store.storeName}
              className="h-9 max-w-[164px] object-contain"
            />
          ) : (
            <span className="font-display text-xl font-bold tracking-tight text-[#06718B] whitespace-nowrap truncate">
              {settings.store.storeName}
            </span>
          )}
        </a>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Product Categories">
          <a
            href="/categories"
            onClick={(e) => {
              e.preventDefault();
              navigate('/categories');
            }}
            className={`w-full flex items-center justify-between px-3 py-2 text-[13px] rounded-lg transition-colors ${
              route.name === 'categories'
                ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                : 'text-[#2B3E48] hover:bg-[#F4F6F8]'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Grid2x2 className="w-4 h-4 text-[#06718B] shrink-0" />
              <span>{locale === 'bn' ? 'সব ক্যাটাগরি' : 'All Categories'}</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#9FB0BA]" />
          </a>

          {categories.map((cat) => (
            <a
              key={cat.slug}
              href={`/shop/${cat.slug}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/shop/${cat.slug}`);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 text-[13px] rounded-lg transition-colors ${
                isSidebarCategoryActive(cat.slug)
                  ? 'bg-[#E6F4F7] text-[#06718B] font-semibold'
                  : 'text-[#2B3E48] hover:bg-[#F4F6F8]'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <CategoryIcon iconKey={cat.iconKey} />
                <span className="truncate">{locale === 'bn' ? cat.nameBn : cat.nameEn}</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#C1CFD7] shrink-0" />
            </a>
          ))}
        </nav>

        <div className="p-2.5 border-t border-[#EEF3F6] grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setLocale((l) => (l === 'en' ? 'bn' : 'en'))}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-lg bg-[#F4F8FA] hover:bg-[#E6F4F7] text-[11px] font-medium text-[#11222B]"
            aria-label="Toggle language"
          >
            <Languages className="w-4 h-4 text-[#06718B]" />
            <span>{locale === 'en' ? 'বাংলা' : 'EN'}</span>
          </button>
          <a
            href="/account/support"
            onClick={(e) => {
              e.preventDefault();
              navigate('/account/support');
            }}
            className="flex flex-col items-center justify-center gap-1 py-2 rounded-lg bg-[#F4F8FA] hover:bg-[#E6F4F7] text-[11px] font-medium text-[#11222B]"
          >
            <Headphones className="w-4 h-4 text-[#06718B]" />
            <span>Support</span>
          </a>
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              navigate('/admin');
            }}
            className={`flex flex-col items-center justify-center gap-1 py-2 rounded-lg text-[11px] font-medium ${
              route.name === 'admin'
                ? 'bg-[#06718B] text-white'
                : 'bg-[#F4F8FA] hover:bg-[#E6F4F7] text-[#11222B]'
            }`}
          >
            <LayoutDashboard
              className={`w-4 h-4 ${route.name === 'admin' ? 'text-white' : 'text-[#06718B]'}`}
            />
            <span>Admin</span>
          </a>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {settings.policies.announcementBarEnabled && settings.policies.announcementBarText && (
          <div className="bg-[#CF2345] text-white text-xs font-semibold text-center px-4 py-1.5 no-print">
            {settings.policies.announcementBarText}
          </div>
        )}
        {/* Ocean-Teal Top Header */}
        <header className="sticky top-0 z-30 bg-[#06718B] text-white px-4 lg:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-4 no-print shadow-sm">
          <div className="flex items-center gap-2 shrink-0 order-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open categories menu"
              className="lg:hidden p-2 -ml-1 rounded-full hover:bg-white/10"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/');
              }}
              className="lg:hidden font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
            >
              {settings.store.storeName}
            </a>
          </div>

          {/* Search Pill + File Upload Image Search */}
          <div
            ref={searchWrapRef}
            className="relative w-full sm:w-auto sm:flex-1 max-w-xl flex items-center gap-2 order-3 sm:order-2"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitSearch();
              }}
              className="relative flex-1"
            >
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder={
                  locale === 'bn'
                    ? 'পণ্য খুঁজুন (panjabi, ghori, juta)...'
                    : 'Search Product (juta, ghori, bag, panjabi)...'
                }
                aria-label="Search products"
                className="w-full h-10 pl-4 pr-10 rounded-full bg-white text-[#11222B] text-sm placeholder:text-[#7B8E99] focus:outline-none focus:ring-2 focus:ring-white/60"
              />
              <button
                type="submit"
                aria-label="Submit search"
                className="w-8 h-8 flex items-center justify-center rounded-full absolute right-1.5 top-1/2 -translate-y-1/2 text-[#06718B] hover:bg-[#E6F4F7]"
              >
                <Search className="w-4 h-4" />
              </button>

              {searchFocused && searchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-12 bg-white text-[#11222B] rounded-2xl shadow-xl border border-[#E4EBF0] overflow-hidden z-40">
                  <div className="px-4 py-2 bg-[#F4F8FA] text-[11px] font-medium text-[#5A6D78] flex justify-between">
                    <span>Banglish Instant Search</span>
                    <span className="tabular-nums">{searchMatches.length} results</span>
                  </div>
                  {searchMatches.length === 0 ? (
                    <div className="p-4 text-xs text-[#5A6D78]">
                      No products matched "{searchQuery}". Try "panjabi", "ghori", "juta", or "bag".
                    </div>
                  ) : (
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#EEF3F6]">
                      {searchMatches.slice(0, 6).map((p) => (
                        <a
                          key={p.id}
                          href={`/product/${p.slug}`}
                          onClick={(e) => {
                            e.preventDefault();
                            setSearchFocused(false);
                            navigate(`/product/${p.slug}`);
                          }}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-[#F4F8FA]"
                        >
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#F3F6F8] shrink-0">
                            <ProductVisual src={p.imageUrl} alt={p.titleEn} preset={p.visualPreset} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {locale === 'bn' ? p.titleBn : p.titleEn}
                            </div>
                            <div className="text-[11px] text-[#7B8E99]">{p.categoryName}</div>
                          </div>
                          <span className="text-xs font-bold text-[#CF2345] tabular-nums whitespace-nowrap">
                            {formatBdt(p.priceBdt)}
                          </span>
                        </a>
                      ))}
                      <button
                        type="button"
                        onClick={submitSearch}
                        className="w-full py-2.5 text-xs font-semibold text-[#06718B] hover:bg-[#E6F4F7]"
                      >
                        View all {searchMatches.length} results
                      </button>
                    </div>
                  )}
                </div>
              )}
            </form>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageFileChange}
              className="hidden"
              aria-label="Upload image for visual search"
            />
            <button
              type="button"
              onClick={() => {
                setImageSearchOpen(true);
                if (imgSearchMatches.length === 0) void runImageSearch('', '');
              }}
              aria-label="Visual image search"
              className="hidden sm:flex w-10 h-10 rounded-full bg-white text-[#06718B] items-center justify-center hover:bg-[#E6F4F7] transition-colors shrink-0"
            >
              <Camera className="w-4 h-4" />
            </button>
          </div>

          {/* Right Circular Action Buttons matching SkyBuyBD (/cart, /wishlist, /account) */}
          <div className="flex items-center gap-2 shrink-0 order-2 sm:order-3">
            <a
              href="/wishlist"
              onClick={(e) => {
                e.preventDefault();
                navigate('/wishlist');
              }}
              aria-label={`Wishlist (${wishlist.length} saved)`}
              className="relative w-10 h-10 rounded-full bg-white text-[#11222B] flex items-center justify-center hover:bg-[#E6F4F7]"
            >
              <Heart className="w-4 h-4" />
              {wishlist.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#06718B] border-2 border-white text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {wishlist.length}
                </span>
              )}
            </a>
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              aria-label={`Shopping cart (${totalCartCount} items)`}
              className="relative w-10 h-10 rounded-full bg-white text-[#11222B] flex items-center justify-center hover:bg-[#E6F4F7]"
            >
              <ShoppingBag className="w-4 h-4" />
              {totalCartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#CF2345] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {totalCartCount}
                </span>
              )}
            </button>
            <a
              href="/account"
              onClick={(e) => {
                e.preventDefault();
                navigate('/account');
              }}
              aria-label="Customer account"
              className="w-10 h-10 rounded-full bg-white text-[#11222B] flex items-center justify-center hover:bg-[#E6F4F7] font-bold text-xs"
            >
              {user ? user.name.slice(0, 1).toUpperCase() : <User className="w-4 h-4" />}
            </a>
          </div>
        </header>

        {/* Secondary Single-Line Navigation Bar */}
        <div className="bg-white border-b border-[#E4EBF0] px-4 lg:px-6 h-11 flex items-center justify-between gap-4 text-xs overflow-x-auto no-print">
          <div className="flex items-center gap-5 shrink-0">
            {[
              { path: '/', label: locale === 'bn' ? 'হোম' : 'Home', active: route.name === 'home' },
              { path: '/products', label: locale === 'bn' ? 'সব পণ্য' : 'Shop All', active: route.name === 'shop' },
              { path: '/categories', label: locale === 'bn' ? 'ক্যাটাগরি' : 'Categories', active: route.name === 'categories' },
              { path: '/delivery-info', label: locale === 'bn' ? 'ডেলিভারি তথ্য' : 'Delivery Info', active: route.name === 'shipping' },
              { path: '/track', label: locale === 'bn' ? 'অর্ডার ট্র্যাক' : 'Track Order', active: route.name === 'track' },
              { path: '/lp/royal-cotton-panjabi', label: locale === 'bn' ? 'কম্বো অফার' : 'Combo Offer', active: route.name === 'funnel' },
              { path: '/admin', label: 'Admin', active: route.name === 'admin' },
            ].map((nav) => (
              <a
                key={nav.path}
                href={nav.path}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(nav.path);
                }}
                className={`h-11 inline-flex items-center font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  nav.active
                    ? 'border-[#06718B] text-[#06718B] font-semibold'
                    : 'border-transparent text-[#5A6D78] hover:text-[#11222B]'
                }`}
              >
                {nav.label}
              </a>
            ))}
          </div>
          <div className="hidden xl:flex items-center gap-3 text-[#5A6D78] whitespace-nowrap shrink-0">
            {settings.delivery.freeDeliveryEnabled && settings.delivery.freeDeliveryThresholdBdt > 0 && (
              <>
                <span>Free Delivery over {formatBdt(settings.delivery.freeDeliveryThresholdBdt)}</span>
                {settings.store.promoBannerCoupon && <span aria-hidden="true">·</span>}
              </>
            )}
            {settings.store.promoBannerCoupon && (
              <span>
                Coupon: <strong className="text-[#11222B] font-mono">{settings.store.promoBannerCoupon}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Route Content Area */}
        <main className="flex-1 pb-16 lg:pb-0">
          {loadError && (
            <div className="max-w-[1280px] mx-auto px-4 lg:px-6 pt-4">
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-sm">
                {loadError}
              </div>
            </div>
          )}

          {route.name === 'home' && (
            <HomePage
              locale={locale}
              slides={slides}
              videoReels={videoReels}
              categories={categories}
              products={products}
              wishlist={wishlist}
              loading={loading}
              onToggleWishlist={handleToggleWishlist}
              onNavigate={navigate}
            />
          )}

          {route.name === 'categories' && (
            <CategoriesPage
              locale={locale}
              categories={categories}
              products={products}
              onNavigate={navigate}
            />
          )}

          {route.name === 'shop' && (
            <ShopPage
              locale={locale}
              categorySlug={route.categorySlug}
              subcategorySlug={route.subcategorySlug}
              query={route.query}
              categories={categories}
              products={products}
              wishlist={wishlist}
              onToggleWishlist={handleToggleWishlist}
              onNavigate={navigate}
            />
          )}

          {route.name === 'product' && (
            <ProductDetailPage
              slug={route.slug}
              locale={locale}
              settings={settings}
              wishlist={wishlist}
              onToggleWishlist={handleToggleWishlist}
              onAddToCart={handleAddToCart}
              onNavigate={navigate}
            />
          )}

          {route.name === 'cart' && (
            <CartPage
              locale={locale}
              items={cartItems}
              coupons={coupons}
              settings={settings}
              onUpdateQty={handleUpdateQty}
              onRemoveItem={handleRemoveItem}
              onToggleSelect={handleToggleSelect}
              onToggleSelectAll={handleToggleSelectAll}
              onApplyCouponAndCheckout={(code) => {
                setCheckoutCoupon(code);
                navigate('/checkout');
              }}
              onNavigate={navigate}
            />
          )}

          {route.name === 'checkout' && (
            <CheckoutPage
              items={cartItems}
              coupons={coupons}
              settings={settings}
              initialCoupon={checkoutCoupon}
              user={user}
              onOrderPlaced={handleOrderPlaced}
              onNavigate={navigate}
            />
          )}

          {route.name === 'wishlist' && (
            <WishlistPage
              locale={locale}
              products={products}
              wishlistIds={wishlist}
              onToggleWishlist={handleToggleWishlist}
              onAddToCart={(item) => handleAddToCart(item, false)}
              onNavigate={navigate}
            />
          )}

          {route.name === 'account' && (
            <AccountPage
              tab={route.tab}
              user={user}
              onUserChange={setUser}
              onNavigate={navigate}
            />
          )}

          {route.name === 'track' && <OrderTrackingView />}

          {route.name === 'funnel' && funnelProduct && (
            <LandingFunnelView
              product={funnelProduct}
              locale={locale}
              settings={settings}
              onOrderPlaced={handleOrderPlaced}
              onExitToStore={() => navigate('/')}
            />
          )}

          {route.name === 'shipping' && <ShippingCalculatorPage settings={settings} />}

          {route.name === 'about' && <AboutPage settings={settings} onNavigate={navigate} />}
          {route.name === 'contact' && <ContactPage settings={settings} />}
          {route.name === 'policy' && <PolicyPage type={route.type} settings={settings} />}

          {route.name === 'admin' && (
            <AdminCommandCenter
              onCatalogChanged={() => void loadBootstrap()}
              onSettingsChanged={(next) => setSettings(next)}
            />
          )}

          {route.name === 'docs' && <DocsHubView />}
        </main>

        {/* SkyBuyBD-Faithful Footer */}
        <footer className="bg-white border-t border-[#E4EBF0] mt-10 px-4 lg:px-6 py-10 pb-24 lg:pb-10 no-print">
          <div className="max-w-[1280px] mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs text-[#5A6D78]">
            <div className="space-y-2.5">
              <div className="font-display text-lg font-bold text-[#06718B]">{settings.store.storeName}</div>
              <p className="leading-relaxed">
                {settings.policies.aboutSummary}
              </p>
              <div className="text-[11px] font-mono text-[#11222B] pt-1">
                Helpline: {settings.store.helplinePhone}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[#11222B]">Office &amp; Dispatch Hub</div>
              <p className="leading-relaxed">
                {locale === 'bn' ? settings.store.addressBn : settings.store.addressEn}
              </p>
              <div>{settings.store.supportEmail}</div>
              <div className="pt-1">{settings.store.businessHours}</div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[#11222B]">Shop &amp; Account</div>
              <div className="flex flex-col items-start gap-1.5">
                {[
                  { path: '/categories', label: 'All Categories' },
                  { path: '/products', label: 'All Products' },
                  { path: '/wishlist', label: 'My Wishlist' },
                  { path: '/cart', label: 'Shopping Cart' },
                  { path: '/account', label: 'My Account' },
                  { path: '/account/support', label: 'Support Tickets' },
                  { path: '/track', label: 'Track Order' },
                ].map((link) => (
                  <a
                    key={link.path}
                    href={link.path}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(link.path);
                    }}
                    className="hover:text-[#06718B]"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[#11222B]">Information &amp; Policies</div>
              <div className="flex flex-col items-start gap-1.5">
                {[
                  { path: '/about', label: 'About Us' },
                  { path: '/contact', label: 'Contact Us' },
                  { path: '/delivery-info', label: 'Delivery Charges & Policy' },
                  { path: '/return-refund-policy', label: 'Return & Refund Policy' },
                  { path: '/privacy-policy', label: 'Privacy Policy' },
                  { path: '/terms-conditions', label: 'Terms & Conditions' },
                ].map((link) => (
                  <a
                    key={link.path}
                    href={link.path}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(link.path);
                    }}
                    className="hover:text-[#06718B]"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          </div>

          <div className="max-w-[1280px] mx-auto mt-8 pt-4 border-t border-[#EEF3F6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7B8E99]">
            <span>© 2026 {settings.store.storeName}. All rights reserved.</span>
            <span>bKash · Nagad · SSLCommerz · Steadfast · Pathao · RedX</span>
          </div>
        </footer>
      </div>

      {/* Compact Mobile Bottom Navigation Bar (56px, well under 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white border-t border-[#E4EBF0] grid grid-cols-5 no-print"
      >
        {[
          { path: '/', label: 'Home', icon: Home, active: route.name === 'home' },
          { path: '/categories', label: 'Categories', icon: Grid2x2, active: route.name === 'categories' || route.name === 'shop' },
          { path: '/wishlist', label: 'Wishlist', icon: Heart, active: route.name === 'wishlist', badge: wishlist.length },
          { path: '/cart', label: 'Cart', icon: ShoppingBag, active: route.name === 'cart', badge: totalCartCount },
          { path: '/account', label: 'Account', icon: User, active: route.name === 'account' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                navigate(item.path);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                item.active ? 'text-[#06718B]' : 'text-[#5A6D78]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {Boolean(item.badge && item.badge > 0) && (
                <span className="absolute top-1.5 right-3 min-w-[15px] h-[15px] px-1 rounded-full bg-[#CF2345] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              )}
            </a>
          );
        })}
      </nav>

      {/* Mobile Categories Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden bg-[#11222B]/50">
          <div className="w-72 bg-white h-full p-4 flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-[#EEF3F6]">
              <span className="font-display font-bold text-[#06718B]">FS Global Mart</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1 text-[#5A6D78]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-1">
              <a
                href="/categories"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  navigate('/categories');
                }}
                className="w-full block px-3 py-2 text-sm font-semibold rounded-lg hover:bg-[#F4F6F8]"
              >
                All Categories
              </a>
              {categories.map((cat) => (
                <a
                  key={cat.slug}
                  href={`/shop/${cat.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setMobileMenuOpen(false);
                    navigate(`/shop/${cat.slug}`);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg hover:bg-[#F4F6F8]"
                >
                  <CategoryIcon iconKey={cat.iconKey} />
                  <span>{locale === 'bn' ? cat.nameBn : cat.nameEn}</span>
                </a>
              ))}
            </div>
            <div className="pt-3 border-t border-[#EEF3F6] grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setLocale((l) => (l === 'en' ? 'bn' : 'en'))}
                className="py-2 text-xs font-semibold rounded-lg bg-[#F4F8FA]"
              >
                {locale === 'en' ? 'বাংলা' : 'EN'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/admin');
                }}
                className="py-2 text-xs font-semibold rounded-lg bg-[#06718B] text-white"
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/track');
                }}
                className="py-2 text-xs font-semibold rounded-lg border border-[#D5DFE6] inline-flex items-center justify-center gap-1"
              >
                Track Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Visual Image Search Upload Modal */}
      {imageSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Visual Search"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#11222B]">Search by Product Image</h2>
              <button
                type="button"
                onClick={() => setImageSearchOpen(false)}
                aria-label="Close visual search"
                className="p-1 text-[#5A6D78]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold"
              >
                Choose Image File
              </button>
              <input
                value={imgSearchHint}
                onChange={(e) => setImgSearchHint(e.target.value)}
                placeholder="Optional style hint (e.g. sneaker, bag, watch)"
                className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-[#D5DFE6] text-xs"
              />
              <button
                type="button"
                onClick={() => void runImageSearch(imgSearchFileLabel ?? '', imgSearchHint)}
                className="px-3.5 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold"
              >
                Match
              </button>
            </div>
            {imgSearchFileLabel && (
              <div className="text-[11px] text-[#5A6D78]">
                Selected file: <strong className="font-mono text-[#11222B]">{imgSearchFileLabel}</strong>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2.5 max-h-64 overflow-y-auto">
              {(imgSearchMatches.length > 0 ? imgSearchMatches : products.slice(0, 6)).map((p) => (
                <a
                  key={p.id}
                  href={`/product/${p.slug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    setImageSearchOpen(false);
                    navigate(`/product/${p.slug}`);
                  }}
                  className="p-2 rounded-xl border border-[#E4EBF0] hover:border-[#06718B] text-left space-y-1.5"
                >
                  <div className="aspect-square rounded-lg overflow-hidden bg-[#F3F6F8]">
                    <ProductVisual src={p.imageUrl} alt={p.titleEn} preset={p.visualPreset} />
                  </div>
                  <div className="text-[11px] font-semibold truncate">{p.titleEn}</div>
                  <div className="text-[11px] font-bold text-[#CF2345] tabular-nums">
                    {formatBdt(p.priceBdt)}
                  </div>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      <CartDrawer
        open={cartDrawerOpen}
        lang={locale}
        items={cartItems}
        freeDeliveryMinBdt={settings.delivery.freeDeliveryThresholdBdt}
        onClose={() => setCartDrawerOpen(false)}
        onUpdateQty={handleSetQtyAbsolute}
        onRemoveItem={handleRemoveItem}
        onCheckout={() => {
          setCartDrawerOpen(false);
          navigate('/checkout');
        }}
      />
    </div>
  );
}
