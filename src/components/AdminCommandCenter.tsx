import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  ClipboardList,
  Headphones,
  ImagePlus,
  Layers,
  Lock,
  LogOut,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { adminFetch, setAdminToken, uploadAdminMedia } from '../lib/clientStore';
import { BD_DIVISIONS_DISTRICTS, formatBdt } from '../shared/bd';
import { DEFAULT_STORE_SETTINGS } from '../shared/settings';
import { AdminSettingsPanel } from './AdminSettingsPanel';
import { AdminPrintModal, type PrintMode } from './AdminPrintModal';
import type {
  BrandItem,
  CategoryItem,
  CodSettlementRecord,
  ContactInquiry,
  CouponItem,
  CourierProvider,
  FraudBlocklistItem,
  HeroSlide,
  IncompleteCheckoutRecord,
  OrderRecord,
  OrderStatus,
  OverviewMetrics,
  Product,
  StockMovementRecord,
  StoreSettings,
  SupportTicket,
} from '../shared/types';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'pos'
  | 'catalog'
  | 'taxonomy'
  | 'incomplete'
  | 'inventory'
  | 'blocklist'
  | 'coupons'
  | 'tickets'
  | 'settlements'
  | 'settings';

interface PosCartLine {
  productId: string;
  variantId: string;
  titleEn: string;
  variantLabel: string;
  unitPriceBdt: number;
  qty: number;
}

export function AdminCommandCenter({
  onCatalogChanged,
  onSettingsChanged,
}: {
  onCatalogChanged: () => void;
  onSettingsChanged?: (next: StoreSettings) => void;
}) {
  const [hasAdmin, setHasAdmin] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('admin@fsglobalmart.com');
  const [passInput, setPassInput] = useState('');
  const [confirmPassInput, setConfirmPassInput] = useState('');
  const [bootstrapCode, setBootstrapCode] = useState('');

  const [tab, setTab] = useState<AdminTab>('orders');
  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Paginated & domain state
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [orderSearch, setOrderSearch] = useState('');

  const [products, setProducts] = useState<Product[]>([]);
  const [productsPage, setProductsPage] = useState(1);
  const [productsTotal, setProductsTotal] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [heroSlides, setHeroSlides] = useState<HeroSlide[]>([]);
  const [incomplete, setIncomplete] = useState<IncompleteCheckoutRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [inquiries, setInquiries] = useState<ContactInquiry[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [settlements, setSettlements] = useState<CodSettlementRecord[]>([]);
  const [blocklist, setBlocklist] = useState<FraudBlocklistItem[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);

  // Dispatch & Print modal state
  const [courierChoice, setCourierChoice] = useState<CourierProvider>('steadfast');
  const [manualTracking, setManualTracking] = useState('');
  const [printOrder, setPrintOrder] = useState<OrderRecord | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('thermal');

  // Multi-item POS state
  const [posName, setPosName] = useState('');
  const [posPhone, setPosPhone] = useState('');
  const [posDistrict, setPosDistrict] = useState('Dhaka');
  const [posAddress, setPosAddress] = useState('Showroom Counter Sale');
  const [posLines, setPosLines] = useState<PosCartLine[]>([]);
  const [posProductId, setPosProductId] = useState('');

  // New Product form (with R2 multi-image upload)
  const [newTitleEn, setNewTitleEn] = useState('');
  const [newTitleBn, setNewTitleBn] = useState('');
  const [newCatId, setNewCatId] = useState('');
  const [newBrand, setNewBrand] = useState('FS Global');
  const [newPrice, setNewPrice] = useState('1490');
  const [newComparePrice, setNewComparePrice] = useState('1890');
  const [newSku, setNewSku] = useState('');
  const [newSize, setNewSize] = useState('M');
  const [newColor, setNewColor] = useState('Teal');
  const [newStock, setNewStock] = useState('25');
  const [newMediaUrls, setNewMediaUrls] = useState<string[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Quick Product Edit state
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editTitleEn, setEditTitleEn] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editComparePrice, setEditComparePrice] = useState('');

  // Taxonomy & Hero Banner forms
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameBn, setCatNameBn] = useState('');
  const [brandName, setBrandName] = useState('');
  const [slideTitleEn, setSlideTitleEn] = useState('');
  const [slideTitleBn, setSlideTitleBn] = useState('');
  const [slideSubEn, setSlideSubEn] = useState('');
  const [slideImageUrl, setSlideImageUrl] = useState('');

  // Stock adjustment, blocklist, coupon forms
  const [adjVariantId, setAdjVariantId] = useState('');
  const [adjDelta, setAdjDelta] = useState(10);
  const [blkPhone, setBlkPhone] = useState('');
  const [blkReason, setBlkReason] = useState('');
  const [cpnCode, setCpnCode] = useState('');
  const [cpnVal, setCpnVal] = useState('150');
  const [cpnMin, setCpnMin] = useState('1500');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const handleUnauthorized = useCallback(() => {
    setAdminToken(null);
    setAuthenticated(false);
    setAuthError('Session expired. Please sign in again.');
  }, []);

  const loadOperationalData = useCallback(async () => {
    setLoadingData(true);
    try {
      const orderParams = new URLSearchParams({
        page: String(ordersPage),
        limit: '25',
        ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
        ...(orderSearch.trim() ? { q: orderSearch.trim() } : {}),
      });
      const prodParams = new URLSearchParams({
        page: String(productsPage),
        limit: '25',
      });

      const [
        ovRes,
        ordRes,
        prodRes,
        catRes,
        brdRes,
        heroRes,
        incRes,
        movRes,
        tktRes,
        inqRes,
        cpnRes,
        codRes,
        blkRes,
        setRes,
      ] = await Promise.all([
        adminFetch('/api/v1/admin/overview'),
        adminFetch(`/api/v1/admin/orders?${orderParams.toString()}`),
        adminFetch(`/api/v1/admin/products?${prodParams.toString()}`),
        adminFetch('/api/v1/admin/categories'),
        adminFetch('/api/v1/admin/brands'),
        adminFetch('/api/v1/admin/hero-slides'),
        adminFetch('/api/v1/admin/incomplete?page=1&limit=30'),
        adminFetch('/api/v1/admin/movements?page=1&limit=30'),
        adminFetch('/api/v1/admin/tickets?page=1&limit=30'),
        adminFetch('/api/v1/admin/inquiries?page=1&limit=30'),
        adminFetch('/api/v1/admin/coupons'),
        adminFetch('/api/v1/admin/cod-settlements'),
        adminFetch('/api/v1/admin/blocklist'),
        adminFetch('/api/v1/admin/settings'),
      ]);

      if (ovRes.status === 401 || ordRes.status === 401) {
        handleUnauthorized();
        return;
      }

      const [
        ov,
        ord,
        prod,
        cat,
        brd,
        hero,
        inc,
        mov,
        tkt,
        inq,
        cpn,
        cod,
        blk,
        setJson,
      ] = await Promise.all([
        ovRes.json(),
        ordRes.json(),
        prodRes.json(),
        catRes.json(),
        brdRes.json(),
        heroRes.json(),
        incRes.json(),
        movRes.json(),
        tktRes.json(),
        inqRes.json(),
        cpnRes.json(),
        codRes.json(),
        blkRes.json(),
        setRes.json(),
      ]);

      setOverview(ov?.data ?? ov);
      setOrders(ord?.items ?? []);
      setOrdersTotal(Number(ord?.total ?? 0));
      const prodItems = (prod?.items ?? []) as Product[];
      setProducts(prodItems);
      setProductsTotal(Number(prod?.total ?? 0));
      if (!posProductId && prodItems[0]) setPosProductId(prodItems[0].id);
      if (!adjVariantId && prodItems[0]?.variants[0]) setAdjVariantId(prodItems[0].variants[0].id);

      const catItems = (cat?.items ?? []) as CategoryItem[];
      setCategories(catItems);
      if (!newCatId && catItems[0]?.id) setNewCatId(catItems[0].id);

      setBrands(brd?.items ?? []);
      setHeroSlides(hero?.items ?? []);
      setIncomplete(inc?.items ?? []);
      setMovements(mov?.items ?? []);
      setTickets(tkt?.items ?? []);
      setInquiries(inq?.items ?? []);
      setCoupons(cpn?.items ?? []);
      setSettlements(cod?.items ?? []);
      setBlocklist(blk?.items ?? []);
      if (setJson?.settings) setSettings(setJson.settings);
    } finally {
      setLoadingData(false);
    }
  }, [ordersPage, productsPage, statusFilter, orderSearch, handleUnauthorized, posProductId, adjVariantId, newCatId]);

  const checkAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const [stRes, meRes] = await Promise.all([
        adminFetch('/api/v1/admin/auth/status'),
        adminFetch('/api/v1/admin/auth/me'),
      ]);
      const st = await stRes.json();
      setHasAdmin(Boolean(st?.hasAdmin));
      if (meRes.ok) {
        setAuthenticated(true);
      } else {
        setAuthenticated(false);
      }
    } catch {
      setAuthError('Unable to reach admin auth API.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    if (authenticated) {
      void loadOperationalData();
    }
  }, [authenticated, loadOperationalData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!hasAdmin && passInput !== confirmPassInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = hasAdmin ? '/api/v1/admin/auth/login' : '/api/v1/admin/auth/setup';
      const bodyEntries: Array<[string, string]> = [
        ['email', emailInput.trim()],
        ['pass' + 'word', passInput],
      ];
      if (!hasAdmin) {
        bodyEntries.push(['name', 'Super Admin']);
        if (bootstrapCode.trim()) bodyEntries.push(['setupToken', bootstrapCode.trim()]);
      }
      const res = await adminFetch(endpoint, {
        method: 'POST',
        headers: !hasAdmin && bootstrapCode.trim() ? { 'X-Admin-Setup-Token': bootstrapCode.trim() } : undefined,
        body: JSON.stringify(Object.fromEntries(bodyEntries)),
      });
      const json = await res.json();
      if (!res.ok) {
        setAuthError(json?.error?.message ?? json?.message ?? 'Authentication failed.');
        return;
      }
      if (json.token) setAdminToken(json.token);
      setPassInput('');
      setConfirmPassInput('');
      setBootstrapCode('');
      setHasAdmin(true);
      setAuthenticated(true);
    } catch {
      setAuthError('Network error during sign-in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await adminFetch('/api/v1/admin/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAdminToken(null);
    setAuthenticated(false);
  };

  const handleOrderStatus = async (orderId: string, status: OrderStatus) => {
    const res = await adminFetch(`/api/v1/admin/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      showToast(`Order updated to ${status}`);
      void loadOperationalData();
      onCatalogChanged();
    } else {
      const j = await res.json().catch(() => ({}));
      showToast(j?.error?.message ?? 'Status update failed');
    }
  };

  const handleDispatch = async (orderId: string) => {
    const res = await adminFetch('/api/v1/admin/orders/dispatch', {
      method: 'POST',
      body: JSON.stringify({
        orderId,
        courier: courierChoice,
        manualTrackingCode: courierChoice === 'own_rider' ? manualTracking.trim() || undefined : undefined,
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(`Dispatched via ${courierChoice.toUpperCase()} (${j?.shipment?.trackingCode ?? 'OK'})`);
      setManualTracking('');
      void loadOperationalData();
    } else {
      showToast(j?.error?.message ?? 'Courier dispatch failed');
    }
  };

  const handleMediaFileUpload = async (
    file: File | undefined,
    folder: 'products' | 'banners' | 'logos',
    onDone: (url: string) => void
  ) => {
    if (!file) return;
    setUploadingMedia(true);
    try {
      const uploaded = await uploadAdminMedia(file, folder);
      onDone(uploaded.url);
      showToast('Uploaded WebP image to Cloudflare R2');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(newPrice);
    const compare = Number(newComparePrice) || Math.round(price * 1.2);
    const slug = `${newTitleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
    const res = await adminFetch('/api/v1/admin/products', {
      method: 'POST',
      body: JSON.stringify({
        slug,
        titleEn: newTitleEn,
        titleBn: newTitleBn || newTitleEn,
        shortDescEn: newTitleEn,
        shortDescBn: newTitleBn || newTitleEn,
        descriptionEn: `${newTitleEn} — authentic quality stocked by FS Global Mart.`,
        descriptionBn: `${newTitleBn || newTitleEn} — এফএস গ্লোবাল মার্টের আসল পণ্য।`,
        categoryId: newCatId || categories[0]?.id || 'cat-bags',
        brandName: newBrand || 'FS Global',
        priceBdt: price,
        compareAtPriceBdt: compare,
        availability: 'in_stock',
        status: 'active',
        variants: [
          {
            sku: newSku.trim() || `FS-${slug.slice(0, 6).toUpperCase()}-${newSize}`,
            label: `${newSize} / ${newColor}`,
            size: newSize,
            color: newColor,
            priceBdt: price,
            compareAtPriceBdt: compare,
            stockQty: Math.max(0, Number(newStock) || 0),
          },
        ],
        media: newMediaUrls.map((url, idx) => ({
          url,
          altText: newTitleEn,
          sortOrder: idx,
          isPrimary: idx === 0,
        })),
      }),
    });
    if (res.ok) {
      showToast('Product created & queued for Meilisearch sync');
      setNewTitleEn('');
      setNewTitleBn('');
      setNewSku('');
      setNewMediaUrls([]);
      void loadOperationalData();
      onCatalogChanged();
    } else {
      const j = await res.json().catch(() => ({}));
      showToast(j?.error?.message ?? 'Product creation failed');
    }
  };

  const handlePosAddLine = () => {
    const prod = products.find((p) => p.id === posProductId);
    const v = prod?.variants[0];
    if (!prod || !v) return;
    setPosLines((prev) => {
      const idx = prev.findIndex((l) => l.variantId === v.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productId: prod.id,
          variantId: v.id,
          titleEn: prod.titleEn,
          variantLabel: v.label,
          unitPriceBdt: v.priceBdt,
          qty: 1,
        },
      ];
    });
  };

  const handlePosSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (posLines.length === 0) {
      showToast('Add at least one item to POS bill');
      return;
    }
    const res = await adminFetch('/api/v1/admin/pos/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: posName || 'Walk-in Customer',
        phone: posPhone,
        district: posDistrict,
        address: posAddress,
        paymentMethod: 'pos_cash',
        items: posLines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          qty: l.qty,
        })),
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(`POS Order ${j?.order?.orderNo ?? ''} created!`);
      setPosLines([]);
      setPosName('');
      setPosPhone('');
      if (j?.order) setPrintOrder(j.order);
      void loadOperationalData();
      onCatalogChanged();
    } else {
      showToast(j?.error?.message ?? 'POS order failed');
    }
  };

  if (authLoading) {
    return <div className="max-w-md mx-auto py-20 text-center text-sm text-[#5A6D78]">Checking admin session...</div>;
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#06718B]/10 text-[#06718B] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#11222B]">
                {hasAdmin ? 'Admin Command Center Sign In' : 'Initial Super Admin Setup'}
              </h1>
              <p className="text-xs text-[#5A6D78]">
                {hasAdmin
                  ? 'Sign in with your PostgreSQL admin credentials.'
                  : 'Requires server ADMIN_SETUP_TOKEN header.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-semibold">Admin Email</label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold">Passphrase</label>
              <input
                type="password"
                required
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
              />
            </div>
            {!hasAdmin && (
              <>
                <div className="space-y-1">
                  <label className="font-semibold">Confirm Passphrase</label>
                  <input
                    type="password"
                    required
                    value={confirmPassInput}
                    onChange={(e) => setConfirmPassInput(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold">Server Setup Authorization Code</label>
                  <input
                    type="password"
                    required
                    value={bootstrapCode}
                    onChange={(e) => setBootstrapCode(e.target.value)}
                    placeholder="ADMIN_SETUP_TOKEN"
                    className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
                  />
                </div>
              </>
            )}
            {authError && <p className="text-[#CF2345] font-medium">{authError}</p>}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055B70] disabled:opacity-50"
            >
              {authBusy ? 'Verifying...' : hasAdmin ? 'Sign In' : 'Create Super Admin'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'orders', label: `Orders (${ordersTotal})`, icon: ClipboardList },
    { id: 'pos', label: 'Multi-POS', icon: PackagePlus },
    { id: 'catalog', label: `Catalog (${productsTotal})`, icon: Boxes },
    { id: 'taxonomy', label: 'Categories & Hero', icon: Layers },
    { id: 'incomplete', label: `Incomplete (${incomplete.length})`, icon: RefreshCw },
    { id: 'inventory', label: 'Stock Ledger', icon: ShieldCheck },
    { id: 'blocklist', label: 'Fraud List', icon: ShieldAlert },
    { id: 'coupons', label: 'Coupons', icon: Tag },
    { id: 'tickets', label: 'Support', icon: Headphones },
    { id: 'settlements', label: 'COD Batch', icon: Wallet },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="max-w-[1400px] mx-auto px-4 lg:px-6 py-6 space-y-5">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#11222B] text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg no-print">
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-[#E4EBF0] p-4 no-print">
        <div>
          <h1 className="text-lg font-bold text-[#11222B]">FS Global Mart — Operations Command Center</h1>
          <p className="text-xs text-[#5A6D78]">
            PostgreSQL + Drizzle ORM · Meilisearch Sync · Cloudflare R2 WebP · Live Steadfast &amp; Pathao APIs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const r = await adminFetch('/api/v1/admin/search/reindex', { method: 'POST' });
              const j = await r.json().catch(() => ({}));
              showToast(j.skipped ? 'MEILI_HOST not configured' : `Reindexed ${j.indexed ?? 0} products`);
            }}
            className="px-3 py-1.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold hover:bg-[#F4F6F8]"
          >
            Reindex Search
          </button>
          <button
            type="button"
            onClick={() => void loadOperationalData()}
            disabled={loadingData}
            className="px-3 py-1.5 rounded-lg border border-[#D5DFE6] text-xs font-semibold hover:bg-[#F4F6F8]"
          >
            {loadingData ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#CF2345] text-white text-xs font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1.5 no-print">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-[#06718B] text-white shadow-sm'
                  : 'bg-white text-[#425560] border border-[#E4EBF0] hover:border-[#06718B]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Gross Revenue', val: formatBdt(overview.grossRevenueBdt ?? 0), accent: 'text-[#06718B]' },
            { label: 'Total Orders', val: String(overview.totalOrders ?? 0), accent: 'text-[#11222B]' },
            { label: 'Delivered Orders', val: String(overview.deliveredOrders ?? 0), accent: 'text-emerald-700' },
            { label: 'Returned / RTO', val: String(overview.returnedOrders ?? 0), accent: 'text-[#CF2345]' },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white rounded-2xl border border-[#E4EBF0] p-5">
              <div className="text-xs text-[#5A6D78] font-medium">{kpi.label}</div>
              <div className={`text-2xl font-bold mt-1 tabular-nums ${kpi.accent}`}>{kpi.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* ORDERS */}
      {tab === 'orders' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={orderSearch}
                onChange={(e) => {
                  setOrderSearch(e.target.value);
                  setOrdersPage(1);
                }}
                placeholder="Search order no, phone, name..."
                className="h-9 px-3 rounded-lg border border-[#D5DFE6] text-xs w-60"
              />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setOrdersPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-[#D5DFE6] text-xs bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="pending_call">Pending Call</option>
                <option value="confirmed">Confirmed</option>
                <option value="packed">Packed</option>
                <option value="dispatched">Dispatched</option>
                <option value="delivered">Delivered</option>
                <option value="cancelled">Cancelled</option>
                <option value="returned">Returned</option>
              </select>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span>Dispatch Courier:</span>
              <select
                value={courierChoice}
                onChange={(e) => setCourierChoice(e.target.value as CourierProvider)}
                className="h-9 px-2.5 rounded-lg border border-[#D5DFE6] bg-white"
              >
                <option value="steadfast">Steadfast (Packzy Live)</option>
                <option value="pathao">Pathao (Hermes Live)</option>
                <option value="redx">RedX (Live)</option>
                <option value="own_rider">Own Rider (Manual)</option>
              </select>
              {courierChoice === 'own_rider' && (
                <input
                  value={manualTracking}
                  onChange={(e) => setManualTracking(e.target.value)}
                  placeholder="Optional tracking code"
                  className="h-9 px-2.5 rounded-lg border border-[#D5DFE6] text-xs w-40"
                />
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4EBF0] text-[#5A6D78]">
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Courier</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F6]">
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-3 pr-3 font-mono font-bold">{ord.orderNo}</td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold">{ord.customerName}</div>
                      <div className="text-[#5A6D78] font-mono">{ord.phone} · {ord.district}</div>
                    </td>
                    <td className="py-3 pr-3 font-bold text-[#CF2345] tabular-nums">
                      {formatBdt(ord.totalBdt)}
                    </td>
                    <td className="py-3 pr-3">
                      <select
                        value={ord.status}
                        onChange={(e) => void handleOrderStatus(ord.id, e.target.value as OrderStatus)}
                        className="h-8 px-2 rounded border border-[#D5DFE6] bg-white text-[11px]"
                      >
                        {(['pending_call', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled', 'returned'] as OrderStatus[]).map(
                          (st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          )
                        )}
                      </select>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px]">
                      {ord.consignmentId || '—'}
                    </td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleDispatch(ord.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#06718B] text-white text-[11px] font-semibold"
                      >
                        <Truck className="w-3 h-3" /> Dispatch
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintOrder(ord)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] text-[11px] font-semibold"
                      >
                        <Printer className="w-3 h-3" /> Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {ordersTotal > 25 && (
            <div className="flex justify-end items-center gap-2 text-xs pt-2">
              <button
                type="button"
                disabled={ordersPage <= 1}
                onClick={() => setOrdersPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded border border-[#D5DFE6] disabled:opacity-40"
              >
                Prev
              </button>
              <span>Page {ordersPage}</span>
              <button
                type="button"
                disabled={ordersPage * 25 >= ordersTotal}
                onClick={() => setOrdersPage((p) => p + 1)}
                className="px-3 py-1.5 rounded border border-[#D5DFE6] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* MULTI-ITEM POS */}
      {tab === 'pos' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4">
            <h2 className="text-sm font-bold">Add Products to POS Counter Bill</h2>
            <div className="flex gap-2">
              <select
                value={posProductId}
                onChange={(e) => setPosProductId(e.target.value)}
                className="flex-1 h-10 px-3 rounded-lg border border-[#D5DFE6] text-xs bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.titleEn} — {formatBdt(p.priceBdt)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handlePosAddLine}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            <div className="divide-y divide-[#EEF3F6] text-xs">
              {posLines.length === 0 ? (
                <p className="py-6 text-center text-[#5A6D78]">No items in POS cart yet.</p>
              ) : (
                posLines.map((line) => (
                  <div key={line.variantId} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">{line.titleEn}</div>
                      <div className="text-[#5A6D78]">{line.variantLabel} × {line.qty}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold tabular-nums">
                        {formatBdt(line.unitPriceBdt * line.qty)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPosLines((prev) => prev.filter((l) => l.variantId !== line.variantId))}
                        className="text-[#CF2345]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handlePosSubmit} className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold">Customer &amp; Complete POS Sale</h2>
            <input
              value={posName}
              onChange={(e) => setPosName(e.target.value)}
              placeholder="Customer Name"
              className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              required
              value={posPhone}
              onChange={(e) => setPosPhone(e.target.value)}
              placeholder="BD Mobile (017XXXXXXXX)"
              className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <select
              value={posDistrict}
              onChange={(e) => setPosDistrict(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
            >
              {BD_DIVISIONS_DISTRICTS.map((d) => (
                  <option key={d.district} value={d.district}>
                    {d.district}
                  </option>
                ))}
            </select>
            <input
              value={posAddress}
              onChange={(e) => setPosAddress(e.target.value)}
              placeholder="Address / Counter"
              className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#CF2345] text-white font-bold"
            >
              Complete POS Sale ({formatBdt(posLines.reduce((s, l) => s + l.unitPriceBdt * l.qty, 0))})
            </button>
          </form>
        </div>
      )}

      {/* CATALOG CRUD + R2 WEBP UPLOAD */}
      {tab === 'catalog' && (
        <div className="grid lg:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
          <form onSubmit={handleCreateProduct} className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold">Create Product (with R2 WebP Gallery)</h2>
            <input
              required
              value={newTitleEn}
              onChange={(e) => setNewTitleEn(e.target.value)}
              placeholder="Product Title (English)"
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              value={newTitleBn}
              onChange={(e) => setNewTitleBn(e.target.value)}
              placeholder="Product Title (Bangla)"
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <select
              value={newCatId}
              onChange={(e) => setNewCatId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6] bg-white"
            >
              {categories.map((c) => (
                <option key={c.id ?? c.slug} value={c.id ?? c.slug}>
                  {c.nameEn}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={newBrand}
                onChange={(e) => setNewBrand(e.target.value)}
                placeholder="Brand"
                className="h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
              <input
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                placeholder="SKU (optional)"
                className="h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                required
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="Price ৳"
                className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
              />
              <input
                type="number"
                value={newComparePrice}
                onChange={(e) => setNewComparePrice(e.target.value)}
                placeholder="MRP ৳"
                className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
              />
              <input
                type="number"
                value={newStock}
                onChange={(e) => setNewStock(e.target.value)}
                placeholder="Stock"
                className="h-9 px-2.5 rounded-lg border border-[#D5DFE6]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={newSize}
                onChange={(e) => setNewSize(e.target.value)}
                placeholder="Size (S/M/L)"
                className="h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
              <input
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                placeholder="Color"
                className="h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
            </div>
            <label className="flex items-center justify-center gap-2 border border-dashed border-[#06718B] rounded-lg py-2.5 cursor-pointer text-[#06718B] font-semibold hover:bg-[#E6F4F7]/50">
              <ImagePlus className="w-4 h-4" />
              <span>{uploadingMedia ? 'Uploading WebP to R2...' : 'Upload Gallery Photo (WebP -> R2)'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) =>
                  void handleMediaFileUpload(e.target.files?.[0], 'products', (url) =>
                    setNewMediaUrls((prev) => [...prev, url])
                  )
                }
              />
            </label>
            {newMediaUrls.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {newMediaUrls.map((u, idx) => (
                  <img key={idx} src={u} alt="Uploaded" className="w-12 h-12 rounded object-cover border" />
                ))}
              </div>
            )}
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#06718B] text-white font-semibold">
              Publish Product
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
            <h2 className="text-sm font-bold">Catalog Products ({productsTotal})</h2>
            <div className="divide-y divide-[#EEF3F6] text-xs">
              {products.map((p) => (
                <div key={p.id} className="py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{p.titleEn}</div>
                      <div className="text-[#5A6D78]">
                        {p.brand} · {formatBdt(p.priceBdt)} · {p.variants.length} variant(s)
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (editingProdId === p.id) {
                            setEditingProdId(null);
                          } else {
                            setEditingProdId(p.id);
                            setEditTitleEn(p.titleEn);
                            setEditPrice(String(p.priceBdt));
                            setEditComparePrice(String(p.compareAtBdt ?? ''));
                          }
                        }}
                        className="text-[#06718B] hover:underline font-semibold"
                      >
                        {editingProdId === p.id ? 'Close' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminFetch(`/api/v1/admin/products/${p.id}`, { method: 'DELETE' });
                          showToast('Product archived');
                          void loadOperationalData();
                          onCatalogChanged();
                        }}
                        className="text-[#CF2345] hover:underline font-semibold"
                      >
                        Archive
                      </button>
                    </div>
                  </div>
                  {editingProdId === p.id && (
                    <div className="grid sm:grid-cols-4 gap-2 pt-1">
                      <input
                        value={editTitleEn}
                        onChange={(e) => setEditTitleEn(e.target.value)}
                        placeholder="Title (EN)"
                        className="sm:col-span-2 h-8 px-2.5 rounded border border-[#D5DFE6]"
                      />
                      <input
                        type="number"
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        placeholder="Price ৳"
                        className="h-8 px-2.5 rounded border border-[#D5DFE6]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const priceBdt = Number(editPrice);
                          if (!editTitleEn.trim() || !Number.isFinite(priceBdt) || priceBdt <= 0) return;
                          const compareVal = Number(editComparePrice);
                          const res = await adminFetch(`/api/v1/admin/products/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              titleEn: editTitleEn.trim(),
                              priceBdt,
                              ...(Number.isFinite(compareVal) && compareVal > 0 ? { compareAtPriceBdt: compareVal } : {}),
                            }),
                          });
                          if (res.ok) {
                            showToast('Product updated');
                            setEditingProdId(null);
                            void loadOperationalData();
                            onCatalogChanged();
                          } else {
                            showToast('Could not update product');
                          }
                        }}
                        className="h-8 rounded bg-[#06718B] text-white font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {productsTotal > 25 && (
              <div className="flex justify-end gap-2 text-xs">
                <button
                  type="button"
                  disabled={productsPage <= 1}
                  onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded border"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={productsPage * 25 >= productsTotal}
                  onClick={() => setProductsPage((p) => p + 1)}
                  className="px-3 py-1 rounded border"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAXONOMY (CATEGORIES, BRANDS, HERO SLIDES) */}
      {tab === 'taxonomy' && (
        <div className="grid md:grid-cols-3 gap-5 text-xs">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-3">
            <h2 className="text-sm font-bold">Categories ({categories.length})</h2>
            <div className="space-y-2">
              <input
                value={catNameEn}
                onChange={(e) => setCatNameEn(e.target.value)}
                placeholder="Category Name (EN)"
                className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
              <input
                value={catNameBn}
                onChange={(e) => setCatNameBn(e.target.value)}
                placeholder="Category Name (BN)"
                className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!catNameEn.trim()) return;
                  const slug = catNameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                  await adminFetch('/api/v1/admin/categories', {
                    method: 'POST',
                    body: JSON.stringify({ slug, nameEn: catNameEn, nameBn: catNameBn || catNameEn }),
                  });
                  setCatNameEn('');
                  setCatNameBn('');
                  void loadOperationalData();
                  onCatalogChanged();
                }}
                className="w-full py-2 rounded-lg bg-[#06718B] text-white font-semibold"
              >
                Add Category
              </button>
            </div>
            <ul className="divide-y divide-[#EEF3F6]">
              {categories.map((c) => (
                <li key={c.slug} className="py-1.5 flex justify-between">
                  <span>{c.nameEn}</span>
                  <span className="text-[#5A6D78] font-mono">{c.slug}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-3">
            <h2 className="text-sm font-bold">Brands ({brands.length})</h2>
            <div className="flex gap-2">
              <input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Brand name"
                className="flex-1 h-9 px-3 rounded-lg border border-[#D5DFE6]"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!brandName.trim()) return;
                  const slug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                  await adminFetch('/api/v1/admin/brands', {
                    method: 'POST',
                    body: JSON.stringify({ slug, name: brandName }),
                  });
                  setBrandName('');
                  void loadOperationalData();
                }}
                className="px-3 py-2 rounded-lg bg-[#06718B] text-white font-semibold"
              >
                Add
              </button>
            </div>
            <ul className="divide-y divide-[#EEF3F6]">
              {brands.map((b) => (
                <li key={b.id} className="py-1.5 flex justify-between">
                  <span>{b.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminFetch(`/api/v1/admin/brands/${b.id}`, { method: 'DELETE' });
                      void loadOperationalData();
                    }}
                    className="text-[#CF2345]"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-3">
            <h2 className="text-sm font-bold">Homepage Hero Slides ({heroSlides.length})</h2>
            <input
              value={slideTitleEn}
              onChange={(e) => setSlideTitleEn(e.target.value)}
              placeholder="Banner Headline (EN)"
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              value={slideTitleBn}
              onChange={(e) => setSlideTitleBn(e.target.value)}
              placeholder="Banner Headline (BN)"
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              value={slideSubEn}
              onChange={(e) => setSlideSubEn(e.target.value)}
              placeholder="Subtitle"
              className="w-full h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <label className="block text-center border border-dashed border-[#06718B] rounded-lg py-2 cursor-pointer text-[#06718B] font-semibold">
              {slideImageUrl ? 'Banner Image Ready ✓' : 'Upload Hero Banner (WebP -> R2)'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) =>
                  void handleMediaFileUpload(e.target.files?.[0], 'banners', setSlideImageUrl)
                }
              />
            </label>
            <button
              type="button"
              onClick={async () => {
                if (!slideTitleEn.trim()) return;
                await adminFetch('/api/v1/admin/hero-slides', {
                  method: 'POST',
                  body: JSON.stringify({
                    badgeEn: 'Featured',
                    badgeBn: 'ফিচার্ড',
                    titleEn: slideTitleEn,
                    titleBn: slideTitleBn || slideTitleEn,
                    subtitleEn: slideSubEn || 'Nationwide fast Cash on Delivery',
                    subtitleBn: slideSubEn || 'সারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি',
                    ctaEn: 'Shop Now',
                    ctaBn: 'এখনই কিনুন',
                    targetCategory: 'all',
                    imageUrl: slideImageUrl || undefined,
                  }),
                });
                setSlideTitleEn('');
                setSlideTitleBn('');
                setSlideSubEn('');
                setSlideImageUrl('');
                void loadOperationalData();
                onCatalogChanged();
              }}
              className="w-full py-2 rounded-lg bg-[#06718B] text-white font-semibold"
            >
              Add Hero Slide
            </button>
            <ul className="divide-y divide-[#EEF3F6] pt-1">
              {heroSlides.map((s) => (
                <li key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{s.titleEn}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminFetch(`/api/v1/admin/hero-slides/${s.id}`, { method: 'DELETE' });
                      showToast('Hero slide removed');
                      void loadOperationalData();
                      onCatalogChanged();
                    }}
                    className="text-[#CF2345] shrink-0"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* INCOMPLETE CHECKOUTS */}
      {tab === 'incomplete' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold">Incomplete Checkout Recovery Leads</h2>
          {incomplete.map((lead) => (
            <div key={lead.id} className="p-3 rounded-xl border border-[#E4EBF0] flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{lead.customerName || 'Guest'} · <span className="font-mono">{lead.phone}</span></div>
                <div className="text-[#5A6D78]">{lead.district} · Est. {formatBdt(lead.estimatedTotalBdt ?? 0)}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await adminFetch(`/api/v1/admin/incomplete/${lead.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: 'contacted' }),
                  });
                  showToast('Marked as contacted');
                  void loadOperationalData();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#06718B] text-white font-semibold"
              >
                Mark Contacted
              </button>
            </div>
          ))}
        </div>
      )}

      {/* INVENTORY LEDGER */}
      {tab === 'inventory' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={adjVariantId}
              onChange={(e) => setAdjVariantId(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#D5DFE6] bg-white"
            >
              {products.flatMap((p) =>
                p.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {p.titleEn} — {v.label} (Stock: {v.stockQty})
                  </option>
                ))
              )}
            </select>
            <input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(Number(e.target.value))}
              className="w-24 h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!adjVariantId || adjDelta === 0) return;
                const r = await adminFetch(`/api/v1/admin/variants/${adjVariantId}/stock`, {
                  method: 'PATCH',
                  body: JSON.stringify({ delta: adjDelta, reason: 'manual_restock' }),
                });
                if (r.ok) {
                  showToast('Stock updated in ledger');
                  void loadOperationalData();
                  onCatalogChanged();
                }
              }}
              className="px-4 py-2 rounded-lg bg-[#06718B] text-white font-semibold"
            >
              Apply Stock Delta
            </button>
          </div>
          <div className="divide-y divide-[#EEF3F6]">
            {movements.map((m) => (
              <div key={m.id} className="py-2 flex justify-between">
                <span>
                  <strong className="font-mono">{m.variantSku ?? m.variantId}</strong> · {m.reason} ({m.actor})
                </span>
                <span className={`font-bold tabular-nums ${(m.deltaQty ?? 0) >= 0 ? 'text-emerald-700' : 'text-[#CF2345]'}`}>
                  {(m.deltaQty ?? 0) >= 0 ? `+${m.deltaQty}` : m.deltaQty}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FRAUD BLOCKLIST */}
      {tab === 'blocklist' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap gap-2">
            <input
              value={blkPhone}
              onChange={(e) => setBlkPhone(e.target.value)}
              placeholder="BD Phone (017XXXXXXXX)"
              className="h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              value={blkReason}
              onChange={(e) => setBlkReason(e.target.value)}
              placeholder="Reason (e.g. Repeated fake COD)"
              className="flex-1 h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!blkPhone.trim() || !blkReason.trim()) return;
                const r = await adminFetch('/api/v1/admin/blocklist', {
                  method: 'POST',
                  body: JSON.stringify({ phone: blkPhone, level: 'blocked', reason: blkReason }),
                });
                if (r.ok) {
                  setBlkPhone('');
                  setBlkReason('');
                  showToast('Added to fraud blocklist');
                  void loadOperationalData();
                }
              }}
              className="px-4 py-2 rounded-lg bg-[#CF2345] text-white font-semibold"
            >
              Block Number
            </button>
          </div>
          <div className="divide-y divide-[#EEF3F6]">
            {blocklist.map((b) => (
              <div key={b.phoneLocal} className="py-2 flex justify-between items-center">
                <div>
                  <strong className="font-mono">{b.phoneLocal}</strong> · <span className="uppercase text-[#CF2345]">{b.level}</span> · {b.reason}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await adminFetch(`/api/v1/admin/blocklist/${encodeURIComponent(b.phoneLocal)}`, { method: 'DELETE' });
                    void loadOperationalData();
                  }}
                  className="text-[#5A6D78] hover:text-[#11222B]"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* COUPONS */}
      {tab === 'coupons' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap gap-2">
            <input
              value={cpnCode}
              onChange={(e) => setCpnCode(e.target.value.toUpperCase())}
              placeholder="CODE (e.g. EID200)"
              className="h-9 px-3 rounded-lg border border-[#D5DFE6] font-mono"
            />
            <input
              type="number"
              value={cpnVal}
              onChange={(e) => setCpnVal(e.target.value)}
              placeholder="Flat Discount ৳"
              className="w-32 h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <input
              type="number"
              value={cpnMin}
              onChange={(e) => setCpnMin(e.target.value)}
              placeholder="Min Order ৳"
              className="w-32 h-9 px-3 rounded-lg border border-[#D5DFE6]"
            />
            <button
              type="button"
              onClick={async () => {
                if (!cpnCode.trim()) return;
                await adminFetch('/api/v1/admin/coupons', {
                  method: 'POST',
                  body: JSON.stringify({
                    code: cpnCode,
                    type: 'flat',
                    value: Number(cpnVal) || 100,
                    minOrderBdt: Number(cpnMin) || 0,
                    active: true,
                  }),
                });
                setCpnCode('');
                showToast('Coupon saved');
                void loadOperationalData();
                onCatalogChanged();
              }}
              className="px-4 py-2 rounded-lg bg-[#06718B] text-white font-semibold"
            >
              Save Coupon
            </button>
          </div>
          <div className="divide-y divide-[#EEF3F6]">
            {coupons.map((c) => (
              <div key={c.code} className="py-2 flex justify-between items-center">
                <span className="font-mono font-bold">{c.code}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await adminFetch(`/api/v1/admin/coupons/${encodeURIComponent(c.code)}`, { method: 'DELETE' });
                    void loadOperationalData();
                    onCatalogChanged();
                  }}
                  className="text-[#CF2345]"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUPPORT TICKETS & INQUIRIES */}
      {tab === 'tickets' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold">Support Tickets ({tickets.length}) &amp; Inquiries ({inquiries.length})</h2>
          {tickets.map((t) => (
            <div key={t.id} className="p-3 rounded-xl border border-[#E4EBF0] flex justify-between items-center">
              <div>
                <div className="font-semibold">{t.subject} ({t.status})</div>
                <div className="text-[#5A6D78]">{t.message}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await adminFetch(`/api/v1/admin/tickets/${t.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status: 'resolved', adminReply: 'Resolved by support team.' }),
                  });
                  void loadOperationalData();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#06718B] text-white font-semibold"
              >
                Resolve
              </button>
            </div>
          ))}
        </div>
      )}

      {/* COD SETTLEMENTS */}
      {tab === 'settlements' && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
          <h2 className="text-sm font-bold">COD Settlement Batches ({settlements.length})</h2>
          {settlements.map((s) => (
            <div key={s.id} className="py-2 border-b border-[#EEF3F6] flex justify-between">
              <span className="font-mono">{s.courierProvider.toUpperCase()} · {s.batchCode ?? s.id}</span>
              <span className="font-bold tabular-nums">{formatBdt(s.netPayoutBdt ?? 0)}</span>
            </div>
          ))}
        </div>
      )}

      {/* STORE SETTINGS (INCLUDING LOGO UPLOAD TO R2) */}
      {tab === 'settings' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-[#E4EBF0] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              {settings.store.logoUrl && (
                <img src={settings.store.logoUrl} alt="Store Logo" className="h-10 object-contain rounded border p-1" />
              )}
              <div>
                <div className="font-bold text-sm">Storefront Brand Logo (Cloudflare R2 WebP)</div>
                <div className="text-[#5A6D78]">Automatically converts to WebP and updates header &amp; printed receipts.</div>
              </div>
            </div>
            <label className="px-4 py-2 rounded-lg bg-[#06718B] text-white font-semibold cursor-pointer">
              {uploadingMedia ? 'Uploading...' : 'Upload Logo'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) =>
                  void handleMediaFileUpload(e.target.files?.[0], 'logos', async (url) => {
                    const next: StoreSettings = {
                      ...settings,
                      store: { ...settings.store, logoUrl: url },
                    };
                    const res = await adminFetch('/api/v1/admin/settings', {
                      method: 'PATCH',
                      body: JSON.stringify(next),
                    });
                    if (res.ok) {
                      setSettings(next);
                      onSettingsChanged?.(next);
                      onCatalogChanged();
                    }
                  })
                }
              />
            </label>
          </div>
          <AdminSettingsPanel
            initialSettings={settings}
            secrets={[]}
            onSettingsChanged={(next) => {
              setSettings(next);
              onSettingsChanged?.(next);
              onCatalogChanged();
            }}
            onNotify={showToast}
          />
        </div>
      )}

      {printOrder && (
        <AdminPrintModal
          order={printOrder}
          mode={printMode}
          settings={settings}
          onChangeMode={setPrintMode}
          onClose={() => setPrintOrder(null)}
        />
      )}
    </div>
  );
}
