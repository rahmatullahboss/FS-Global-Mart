import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  ClipboardList,
  Headphones,
  Lock,
  LogOut,
  MessageCircle,
  PackagePlus,
  PhoneCall,
  Plus,
  Printer,
  RotateCcw,
  Settings,
  ShieldCheck,
  Tag,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { adminHeaders, getAdminToken, setAdminToken } from '../lib/clientStore';
import { BD_DIVISIONS_DISTRICTS, formatBdt } from '../shared/bd';
import { DEFAULT_STORE_SETTINGS } from '../shared/settings';
import { AdminSettingsPanel } from './AdminSettingsPanel';
import type {
  ApiEnvelope,
  AvailabilityMode,
  CodSettlementRecord,
  ContactInquiry,
  CouponItem,
  CourierProvider,
  IncompleteCheckoutRecord,
  IntegrationReadiness,
  OrderRecord,
  OrderStatus,
  OverviewMetrics,
  Product,
  ReturnReason,
  SecretStatusItem,
  StockMovementRecord,
  StoreSettings,
  SupportTicket,
} from '../shared/types';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'incomplete'
  | 'pos'
  | 'catalog'
  | 'tickets'
  | 'coupons'
  | 'inventory'
  | 'settlements'
  | 'settings';
type PrintMode = 'a4' | 'thermal' | 'sticker';

interface AdminSnapshot {
  overview: OverviewMetrics;
  orders: OrderRecord[];
  incomplete: IncompleteCheckoutRecord[];
  products: Product[];
  movements: StockMovementRecord[];
  settlements: CodSettlementRecord[];
  tickets: SupportTicket[];
  inquiries: ContactInquiry[];
  coupons: CouponItem[];
  settings?: StoreSettings;
  secrets?: SecretStatusItem[];
  integrations?: IntegrationReadiness;
}

interface AdminAuthStatus {
  configured: boolean;
  needsSetup: boolean;
  source: 'env' | 'setup' | 'none';
  authenticated: boolean;
  integrations: IntegrationReadiness;
}

export function AdminCommandCenter({
  onCatalogChanged,
  onSettingsChanged,
}: {
  onCatalogChanged: () => void;
  onSettingsChanged?: (next: StoreSettings) => void;
}) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');

  const [tab, setTab] = useState<AdminTab>('orders');
  const [data, setData] = useState<AdminSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [courierChoice, setCourierChoice] = useState<CourierProvider>('steadfast');
  const [manualConsignmentId, setManualConsignmentId] = useState('');
  const [callNote, setCallNote] = useState('');
  const [callOutcome, setCallOutcome] = useState<'confirmed' | 'no_answer' | 'hold' | 'cancelled'>('confirmed');
  const [printOrder, setPrintOrder] = useState<OrderRecord | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('thermal');
  const [toast, setToast] = useState<string | null>(null);

  // Manual F-Commerce POS state
  const [posName, setPosName] = useState('');
  const [posPhone, setPosPhone] = useState('');
  const [posDistrict, setPosDistrict] = useState('Dhaka');
  const [posAddress, setPosAddress] = useState('');
  const [posProductId, setPosProductId] = useState('prod-panjabi-01');
  const [posQty, setPosQty] = useState(1);

  // Inventory adjustment state
  const [adjVariantId, setAdjVariantId] = useState('var-pan-l');
  const [adjDelta, setAdjDelta] = useState(5);
  const [adjNote, setAdjNote] = useState('Supplier restock received');

  // Catalog CRUD state
  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState('bags');
  const [newPrice, setNewPrice] = useState('1290');
  const [newStock, setNewStock] = useState('25');
  const [newAvailability, setNewAvailability] = useState<AvailabilityMode>('ready_stock');

  // Support reply state
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Coupons state
  const [cpnCode, setCpnCode] = useState('');
  const [cpnDiscount, setCpnDiscount] = useState('150');
  const [cpnMin, setCpnMin] = useState('1500');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const handleUnauthorized = useCallback(() => {
    setAdminToken(null);
    setData(null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
    setAuthError('Session expired. Please sign in again.');
  }, []);

  const fetchSnapshot = useCallback(async () => {
    if (!getAdminToken()) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/v1/admin/snapshot', { headers: adminHeaders() });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const json = (await res.json()) as ApiEnvelope<AdminSnapshot>;
      if (json.success && json.data) {
        setData(json.data);
      }
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized]);

  const checkAuthStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/auth/status', { headers: adminHeaders() });
      const json = (await res.json()) as ApiEnvelope<AdminAuthStatus>;
      if (json.success && json.data) {
        setAuthStatus(json.data);
        if (json.data.authenticated) {
          await fetchSnapshot();
          return;
        }
      }
    } catch {
      setAuthError('Could not reach admin authentication endpoint.');
    } finally {
      setLoading(false);
    }
  }, [fetchSnapshot]);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (passwordInput.length < 8) {
      setAuthError('Choose a password with at least 8 characters.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/v1/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = (await res.json()) as ApiEnvelope<{ token: string }>;
      if (!json.success || !json.data?.token) {
        setAuthError(json.error?.message ?? 'Setup failed.');
        return;
      }
      setAdminToken(json.data.token);
      setPasswordInput('');
      setConfirmPasswordInput('');
      setAuthStatus((prev) =>
        prev ? { ...prev, configured: true, needsSetup: false, source: 'setup', authenticated: true } : prev
      );
      setLoading(true);
      await fetchSnapshot();
    } catch {
      setAuthError('Network error completing admin setup.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = (await res.json()) as ApiEnvelope<{ token: string }>;
      if (!json.success || !json.data?.token) {
        setAuthError(json.error?.message ?? 'Invalid admin password.');
        return;
      }
      setAdminToken(json.data.token);
      setPasswordInput('');
      setAuthStatus((prev) => (prev ? { ...prev, authenticated: true } : prev));
      setLoading(true);
      await fetchSnapshot();
    } catch {
      setAuthError('Network error signing in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/v1/admin/auth/logout', { method: 'POST', headers: adminHeaders() });
    } catch {
      /* ignore */
    }
    setAdminToken(null);
    setData(null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus, returnReason?: ReturnReason) => {
    const res = await fetch(`/api/v1/admin/orders/${orderId}/status`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ status, returnReason }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      showToast(`Order updated to ${status.replaceAll('_', ' ')}`);
    }
  };

  const handlePaymentStatusChange = async (orderId: string, paymentStatus: OrderRecord['paymentStatus']) => {
    const res = await fetch(`/api/v1/admin/orders/${orderId}/payment-status`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ paymentStatus }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      showToast(`Payment status updated to ${paymentStatus.replaceAll('_', ' ')}`);
    } else {
      const json = (await res.json()) as ApiEnvelope<unknown>;
      showToast(json.error?.message ?? 'Could not update payment status');
    }
  };

  const handleDispatch = async (orderId: string) => {
    const res = await fetch('/api/v1/admin/orders/dispatch', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        orderIds: [orderId],
        provider: courierChoice,
        consignmentId: manualConsignmentId.trim() || undefined,
      }),
    });
    if (res.status === 401) return handleUnauthorized();
    const json = (await res.json()) as ApiEnvelope<OrderRecord[]>;
    if (json.success && json.data?.[0]) {
      setManualConsignmentId('');
      await fetchSnapshot();
      const cid = json.data[0].consignmentId ? ` (${json.data[0].consignmentId})` : '';
      showToast(`Dispatched via ${courierChoice.toUpperCase()}${cid}`);
    } else {
      showToast(json.error?.message ?? 'Dispatch failed — enter a tracking ID or configure courier API keys.');
    }
  };

  const handleAddCallLog = async (orderId: string) => {
    const res = await fetch(`/api/v1/admin/orders/${orderId}/call-logs`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ outcome: callOutcome, note: callNote || `Call outcome: ${callOutcome}` }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      setCallNote('');
      await fetchSnapshot();
      showToast('Call attempt logged');
    }
  };

  const handleConvertIncomplete = async (leadId: string) => {
    const res = await fetch(`/api/v1/admin/incomplete/${leadId}/convert`, {
      method: 'POST',
      headers: adminHeaders(),
    });
    if (res.status === 401) return handleUnauthorized();
    const json = (await res.json()) as ApiEnvelope<OrderRecord>;
    if (json.success && json.data) {
      await fetchSnapshot();
      onCatalogChanged();
      showToast(`Converted to order ${json.data.orderNo}`);
    } else {
      showToast(json.error?.message ?? 'Could not convert lead');
    }
  };

  const handlePosSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = data?.products.find((p) => p.id === posProductId);
    const variant = prod?.variants[0];
    if (!prod || !variant) return;
    const upazila =
      BD_DIVISIONS_DISTRICTS.find((d) => d.district === posDistrict)?.upazilas[0] ?? 'Sadar';
    const res = await fetch('/api/v1/checkout', {
      method: 'POST',
      headers: adminHeaders({ 'Idempotency-Key': `pos-${Date.now()}` }),
      body: JSON.stringify({
        channel: 'pos_phone',
        customerName: posName,
        phone: posPhone,
        district: posDistrict,
        upazila,
        address: posAddress,
        paymentMethod: 'cod',
        items: [
          {
            productId: prod.id,
            productSlug: prod.slug,
            titleEn: prod.titleEn,
            titleBn: prod.titleBn,
            variantId: variant.id,
            variantLabel: variant.label,
            imageUrl: prod.imageUrl,
            visualPreset: prod.visualPreset,
            unitPriceBdt: variant.priceBdt,
            costPriceBdt: variant.costPriceBdt,
            qty: posQty,
            weightGrams: variant.weightGrams,
          },
        ],
      }),
    });
    const json = (await res.json()) as ApiEnvelope<{ order: OrderRecord }>;
    if (json.success && json.data) {
      setPosName('');
      setPosPhone('');
      setPosAddress('');
      await fetchSnapshot();
      onCatalogChanged();
      showToast(`POS Order ${json.data.order.orderNo} created`);
      setTab('orders');
    } else {
      showToast(json.error?.message ?? 'POS order failed');
    }
  };

  const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    let productId = '';
    for (const p of data?.products ?? []) {
      if (p.variants.some((v) => v.id === adjVariantId)) {
        productId = p.id;
        break;
      }
    }
    if (!productId) return;
    const res = await fetch('/api/v1/admin/inventory/adjust', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        productId,
        variantId: adjVariantId,
        deltaQty: Number(adjDelta),
        reason: Number(adjDelta) > 0 ? 'purchase_in' : 'damage',
        note: adjNote,
      }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      onCatalogChanged();
      showToast('Inventory ledger updated');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/admin/products', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        titleEn: newTitle,
        categorySlug: newCat,
        priceBdt: Number(newPrice),
        stockQty: Number(newStock),
        availability: newAvailability,
      }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      setNewTitle('');
      await fetchSnapshot();
      onCatalogChanged();
      showToast('New product published to storefront');
    } else {
      showToast('Could not create product');
    }
  };

  const handleToggleFlashSale = async (product: Product) => {
    const res = await fetch(`/api/v1/admin/products/${product.id}`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify({ flashSale: !product.flashSale }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      onCatalogChanged();
      showToast('Updated product flag');
    }
  };

  const handleReplyTicket = async (ticketId: string) => {
    const reply = (replyDrafts[ticketId] ?? '').trim();
    const res = await fetch(`/api/v1/admin/tickets/${ticketId}/reply`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ reply, status: 'resolved' }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      showToast('Support ticket resolved & replied');
    }
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/admin/coupons', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        code: cpnCode,
        discountBdt: Number(cpnDiscount),
        minSubtotalBdt: Number(cpnMin),
      }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      setCpnCode('');
      await fetchSnapshot();
      showToast('Coupon saved');
    }
  };

  const handleToggleCoupon = async (c: CouponItem) => {
    const res = await fetch('/api/v1/admin/coupons', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        code: c.code,
        discountBdt: c.discountBdt,
        minSubtotalBdt: c.minSubtotalBdt,
        active: !c.active,
      }),
    });
    if (res.status === 401) return handleUnauthorized();
    if (res.ok) {
      await fetchSnapshot();
      showToast(`Coupon ${c.code} updated`);
    }
  };

  if (loading && !authStatus) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm text-[#5A6D78]">
        Checking admin session...
      </div>
    );
  }

  // First-Run Setup or Sign-In Gate
  if (!authStatus?.authenticated) {
    const isSetup = Boolean(authStatus?.needsSetup);
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-[#E6F4F7] text-[#06718B] flex items-center justify-center">
              {isSetup ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <h1 className="text-xl font-bold text-[#11222B]">
              {isSetup ? 'Set Up Admin Password' : 'Admin Sign In'}
            </h1>
            <p className="text-xs text-[#5A6D78] leading-relaxed">
              {isSetup
                ? 'First-run setup: create an admin password (8+ characters) to lock this operations console, or configure ADMIN_PASSCODE in Settings → Secrets.'
                : 'Enter your operations admin password to manage orders, inventory, payments, and courier dispatch.'}
            </p>
          </div>

          <form onSubmit={isSetup ? handleAdminSetup : handleAdminLogin} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label htmlFor="admin-password" className="font-semibold text-[#2B3E48]">
                {isSetup ? 'New Admin Password' : 'Admin Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                minLength={isSetup ? 8 : 1}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder={isSetup ? 'Minimum 8 characters' : 'Enter admin password'}
                className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] text-sm"
              />
            </div>

            {isSetup && (
              <div className="space-y-1">
                <label htmlFor="admin-password-confirm" className="font-semibold text-[#2B3E48]">
                  Confirm Password
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-11 px-3 rounded-lg border border-[#D5DFE6] text-sm"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full h-11 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70] disabled:opacity-50"
            >
              {authBusy ? 'Please wait...' : isSetup ? 'Save Password & Enter Console' : 'Sign In'}
            </button>
          </form>

          {authError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs text-center">
              {authError}
            </div>
          )}

          {authStatus?.source === 'env' && (
            <p className="text-[11px] text-[#6B7E89] text-center">
              Protected by environment passcode (<span className="font-mono">ADMIN_PASSCODE</span>).
            </p>
          )}
        </div>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-sm text-[#5A6D78]">
        Loading operations command center...
      </div>
    );
  }

  const filteredOrders =
    statusFilter === 'all'
      ? data.orders
      : data.orders.filter((o) => o.status === statusFilter);
  const selectedOrder = data.orders.find((o) => o.id === selectedOrderId) ?? null;

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof ClipboardList; count?: number }> = [
    { id: 'overview', label: 'Profit & RTO', icon: BarChart3 },
    { id: 'orders', label: 'Order Center', icon: ClipboardList, count: data.overview.totalOrders },
    { id: 'incomplete', label: 'Incomplete Leads', icon: RotateCcw, count: data.overview.incompleteLeads },
    { id: 'pos', label: 'F-Commerce POS', icon: Plus },
    { id: 'catalog', label: 'Catalog CRUD', icon: PackagePlus, count: data.products.length },
    { id: 'tickets', label: 'Support & Leads', icon: Headphones, count: data.overview.openTickets },
    { id: 'coupons', label: 'Coupons', icon: Tag, count: data.coupons.length },
    { id: 'inventory', label: 'Inventory Ledger', icon: Boxes },
    { id: 'settlements', label: 'COD Ledger', icon: Wallet },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const integrations = data.integrations ?? authStatus.integrations;
  const activeSettings = data.settings ?? DEFAULT_STORE_SETTINGS;

  return (
    <div className="max-w-[1380px] mx-auto px-4 py-6 grid lg:grid-cols-[230px_1fr] gap-6 items-start">
      <aside className="bg-white rounded-2xl border border-[#E4EBF0] p-3 space-y-1 lg:sticky lg:top-20">
        <div className="px-3 py-2 text-xs font-semibold text-[#5A6D78]">
          Operations Console
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                active
                  ? 'bg-[#06718B] text-white'
                  : 'text-[#384B56] hover:bg-[#F4F6F8]'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </span>
              {typeof item.count === 'number' && (
                <span className={`tabular-nums text-[11px] ${active ? 'text-white/90' : 'text-[#7B8E99]'}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
        <div className="pt-2 mt-2 border-t border-[#EEF3F6]">
          <button
            type="button"
            onClick={() => void handleAdminLogout()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold rounded-lg text-[#CF2345] hover:bg-rose-50"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="space-y-5 min-w-0">
        {toast && (
          <div className="bg-[#11222B] text-white text-xs font-medium px-4 py-2.5 rounded-lg inline-flex items-center gap-2">
            <span>{toast}</span>
          </div>
        )}

        {tab === 'overview' && (
          <div className="space-y-5">
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Gross Revenue', value: formatBdt(data.overview.grossRevenueBdt), sub: `${data.overview.totalOrders} total orders` },
                { label: 'Net Profit (After COGS)', value: formatBdt(data.overview.netProfitBdt), sub: `COGS ${formatBdt(data.overview.cogsBdt)}` },
                { label: 'RTO Shipping Loss', value: formatBdt(data.overview.rtoLossBdt), sub: `${data.overview.returnedOrders} returned parcels` },
                { label: 'Pending Verification', value: String(data.overview.pendingConfirmation), sub: `${data.overview.incompleteLeads} incomplete leads` },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-1">
                  <div className="text-xs text-[#5A6D78] font-medium">{kpi.label}</div>
                  <div className="text-2xl font-bold text-[#11222B] tabular-nums">{kpi.value}</div>
                  <div className="text-xs text-[#7B8E99] tabular-nums">{kpi.sub}</div>
                </div>
              ))}
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              <div className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#11222B]">Weekly RTO Leakage by Reason</h2>
                {data.overview.rtoByReason.length === 0 ? (
                  <p className="text-xs text-[#5A6D78]">No returns recorded yet.</p>
                ) : (
                  <div className="space-y-3">
                    {data.overview.rtoByReason.map((row) => (
                      <div key={row.reason} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-[#11222B]">{row.label}</span>
                          <span className="tabular-nums text-[#CF2345] font-semibold">
                            {row.count} parcel · {formatBdt(row.lossBdt)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#EEF3F6] overflow-hidden">
                          <div className="h-full bg-[#CF2345] rounded-full" style={{ width: `${Math.min(100, row.count * 40)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#11222B]">Revenue by Order Channel</h2>
                <div className="divide-y divide-[#EEF3F6] text-xs">
                  {data.overview.channelBreakdown.map((ch) => (
                    <div key={ch.channel} className="flex items-center justify-between py-2.5">
                      <span className="capitalize font-medium text-[#11222B]">
                        {ch.channel.replaceAll('_', ' ')}
                      </span>
                      <span className="tabular-nums text-[#425560]">
                        {ch.orders} orders · <strong className="text-[#11222B]">{formatBdt(ch.revenueBdt)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#E4EBF0] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#11222B]">Live Gateway &amp; Courier Readiness</h2>
                <span className="text-[11px] text-[#6B7E89]">Configure keys in Settings → Secrets</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                {(
                  [
                    { label: 'SMS OTP', on: integrations.smsConfigured },
                    { label: 'bKash', on: integrations.bkashConfigured },
                    { label: 'Nagad', on: integrations.nagadConfigured },
                    { label: 'SSLCommerz', on: integrations.sslcommerzConfigured },
                    { label: 'Steadfast', on: integrations.steadfastConfigured },
                    { label: 'Pathao', on: integrations.pathaoConfigured },
                    { label: 'RedX', on: integrations.redxConfigured },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.label}
                    className={`rounded-lg border px-3 py-2 ${
                      item.on
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-[#F8FAFB] border-[#E4EBF0] text-[#5A6D78]'
                    }`}
                  >
                    <div className="font-semibold">{item.label}</div>
                    <div className="text-[11px]">{item.on ? 'Configured' : 'Manual / Pending'}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
            <div className="p-4 border-b border-[#E4EBF0] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {['all', 'pending', 'call_confirmed', 'handed_to_courier', 'delivered', 'returned'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                      statusFilter === st
                        ? 'bg-[#11222B] text-white'
                        : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E4EBF0]'
                    }`}
                  >
                    {st.replaceAll('_', ' ')}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#5A6D78]">Dispatch via</span>
                <select
                  value={courierChoice}
                  onChange={(e) => setCourierChoice(e.target.value as CourierProvider)}
                  className="px-2.5 py-1.5 rounded-md border border-[#D5DFE6] bg-white font-medium"
                >
                  <option value="own_rider">Own Local Rider</option>
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao">Pathao</option>
                  <option value="redx">RedX</option>
                </select>
                <input
                  value={manualConsignmentId}
                  onChange={(e) => setManualConsignmentId(e.target.value)}
                  placeholder="Manual tracking ID (optional)"
                  aria-label="Manual consignment tracking ID"
                  className="w-48 px-2.5 py-1.5 rounded-md border border-[#D5DFE6] font-mono text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[#5A6D78]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Order</th>
                    <th className="px-4 py-3 font-semibold">Customer &amp; Zone</th>
                    <th className="px-4 py-3 font-semibold">Risk Check</th>
                    <th className="px-4 py-3 font-semibold text-right">Total</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F6]">
                  {filteredOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-[#11222B]">{order.orderNo}</div>
                        <div className="text-[11px] text-[#7B8E99] capitalize">
                          {order.channel.replaceAll('_', ' ')} · {order.paymentMethod.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#11222B]">{order.customerName}</div>
                        <div className="text-[11px] text-[#5A6D78] font-mono">
                          {order.phone} · {order.district}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div
                          className={`font-semibold capitalize ${
                            order.riskLevel === 'low'
                              ? 'text-[#0E7A5F]'
                              : order.riskLevel === 'medium'
                                ? 'text-amber-700'
                                : 'text-[#CF2345]'
                          }`}
                        >
                          {order.riskLevel} ({order.riskScore})
                        </div>
                        <div className="text-[11px] text-[#7B8E99] tabular-nums">
                          {order.courierSuccessRatePct}% delivery rate
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#11222B] tabular-nums">
                        <div>{formatBdt(order.totalBdt)}</div>
                        <select
                          aria-label={`Payment status for ${order.orderNo}`}
                          value={order.paymentStatus}
                          onChange={(e) =>
                            void handlePaymentStatusChange(
                              order.id,
                              e.target.value as OrderRecord['paymentStatus']
                            )
                          }
                          className={`mt-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border bg-white ${
                            order.paymentStatus === 'paid'
                              ? 'border-emerald-200 text-emerald-700'
                              : order.paymentStatus === 'pending_verification'
                                ? 'border-amber-200 text-amber-700'
                                : 'border-[#D5DFE6] text-[#5A6D78]'
                          }`}
                        >
                          <option value="unpaid">Unpaid</option>
                          <option value="pending_verification">Pending Verify</option>
                          <option value="partial_paid">Partial Paid</option>
                          <option value="paid">Paid</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Status for ${order.orderNo}`}
                          value={order.status}
                          onChange={(e) => {
                            const next = e.target.value as OrderStatus;
                            void handleStatusChange(
                              order.id,
                              next,
                              next === 'returned' ? 'size_mismatch' : undefined
                            );
                          }}
                          className="px-2 py-1 text-xs rounded border border-[#D5DFE6] bg-white capitalize"
                        >
                          {['pending', 'call_confirmed', 'no_answer', 'hold', 'processing', 'packed', 'handed_to_courier', 'in_transit', 'delivered', 'returned', 'cancelled'].map((s) => (
                            <option key={s} value={s}>
                              {s.replaceAll('_', ' ')}
                            </option>
                          ))}
                        </select>
                        {order.consignmentId && (
                          <div className="text-[11px] font-mono text-[#06718B] mt-1">
                            {order.consignmentId}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            title="Call-center log"
                            aria-label={`Log call for ${order.orderNo}`}
                            className="p-1.5 rounded border border-[#D5DFE6] text-[#425560] hover:border-[#06718B] hover:text-[#06718B]"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDispatch(order.id)}
                            title={`Dispatch via ${courierChoice}`}
                            aria-label={`Dispatch ${order.orderNo}`}
                            className="p-1.5 rounded border border-[#D5DFE6] text-[#06718B] hover:bg-[#E6F4F7]"
                          >
                            <Truck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPrintOrder(order);
                              setPrintMode('thermal');
                            }}
                            title="Print invoice or thermal receipt"
                            aria-label={`Print ${order.orderNo}`}
                            className="p-1.5 rounded border border-[#D5DFE6] text-[#425560] hover:bg-[#F4F6F8]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'incomplete' && (
          <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
            <div className="p-4 border-b border-[#E4EBF0]">
              <h2 className="text-sm font-bold text-[#11222B]">
                Incomplete / Abandoned Checkout Recovery
              </h2>
              <p className="text-xs text-[#5A6D78] mt-0.5">
                Automatically captured as soon as shoppers enter a valid 11-digit BD phone number.
              </p>
            </div>
            <div className="divide-y divide-[#EEF3F6]">
              {data.incomplete.map((lead) => (
                <div
                  key={lead.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-semibold text-[#11222B]">
                      {lead.customerName} <span className="font-mono text-[#06718B]">{lead.phone}</span>
                    </div>
                    <div className="text-[#5A6D78]">
                      {lead.district}, {lead.upazila} · {lead.items.map((i) => `${i.titleEn} x${i.qty}`).join(', ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-bold text-[#CF2345] tabular-nums">
                      {formatBdt(lead.estimatedTotalBdt)}
                    </span>
                    {lead.convertedOrderNo ? (
                      <span className="font-mono text-[#0E7A5F] font-semibold">
                        Converted ({lead.convertedOrderNo})
                      </span>
                    ) : (
                      <>
                        <a
                          href={`https://wa.me/88${lead.phone}?text=${encodeURIComponent(`Assalamu Alaikum ${lead.customerName}, your FS Global Mart order draft is saved. Would you like us to confirm delivery?`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D5DFE6] text-[#0E7A5F] hover:bg-[#EEF9F5] font-medium"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleConvertIncomplete(lead.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055B70]"
                        >
                          Convert to Order
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'pos' && (
          <form
            onSubmit={handlePosSubmit}
            className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4 max-w-2xl"
          >
            <div>
              <h2 className="text-sm font-bold text-[#11222B]">Manual F-Commerce / Phone POS</h2>
              <p className="text-xs text-[#5A6D78] mt-0.5">
                Books Messenger, WhatsApp, or phone orders through the exact same atomic stock reservation API.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">Customer Name *</span>
                <input
                  required
                  value={posName}
                  onChange={(e) => setPosName(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">BD Phone *</span>
                <input
                  required
                  value={posPhone}
                  onChange={(e) => setPosPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">Product</span>
                <select
                  value={posProductId}
                  onChange={(e) => setPosProductId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg bg-white"
                >
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.titleEn} ({formatBdt(p.priceBdt)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">Quantity</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={posQty}
                  onChange={(e) => setPosQty(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg"
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">District</span>
                <select
                  value={posDistrict}
                  onChange={(e) => setPosDistrict(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg bg-white"
                >
                  {BD_DIVISIONS_DISTRICTS.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs">
                <span className="font-medium text-[#425560]">Address *</span>
                <input
                  required
                  value={posAddress}
                  onChange={(e) => setPosAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg"
                />
              </label>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70]"
            >
              Create POS Order
            </button>
          </form>
        )}

        {tab === 'inventory' && (
          <div className="space-y-5">
            <form
              onSubmit={handleStockAdjust}
              className="bg-white rounded-2xl border border-[#E4EBF0] p-5 flex flex-wrap items-end gap-3 text-xs"
            >
              <label className="space-y-1 flex-1 min-w-[200px]">
                <span className="font-medium text-[#425560]">Variant SKU</span>
                <select
                  value={adjVariantId}
                  onChange={(e) => setAdjVariantId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg bg-white"
                >
                  {data.products.flatMap((p) =>
                    p.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.sku} — {p.titleEn} (Stock: {v.stockQty})
                      </option>
                    ))
                  )}
                </select>
              </label>
              <label className="space-y-1 w-28">
                <span className="font-medium text-[#425560]">Delta Qty</span>
                <input
                  type="number"
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1 flex-1 min-w-[180px]">
                <span className="font-medium text-[#425560]">Audit Note</span>
                <input
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-2 font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70]"
              >
                Post Movement
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4EBF0] text-sm font-bold text-[#11222B]">
                Immutable Stock Movements Ledger
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[#5A6D78]">
                    <tr>
                      <th className="px-4 py-2.5">SKU</th>
                      <th className="px-4 py-2.5">Reason</th>
                      <th className="px-4 py-2.5 text-right">Delta</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                      <th className="px-4 py-2.5">Ref / Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F6]">
                    {data.movements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-mono font-medium text-[#11222B]">{m.variantSku}</td>
                        <td className="px-4 py-2.5 capitalize text-[#425560]">{m.reason.replaceAll('_', ' ')}</td>
                        <td className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${m.deltaQty > 0 ? 'text-[#0E7A5F]' : 'text-[#CF2345]'}`}>
                          {m.deltaQty > 0 ? `+${m.deltaQty}` : m.deltaQty}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#11222B]">{m.balanceAfter}</td>
                        <td className="px-4 py-2.5 text-[#5A6D78]">
                          {m.refOrderNo ? `${m.refOrderNo} · ` : ''}{m.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'settlements' && (
          <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
            <div className="p-4 border-b border-[#E4EBF0]">
              <h2 className="text-sm font-bold text-[#11222B]">Courier COD Settlement Ledger</h2>
              <p className="text-xs text-[#5A6D78] mt-0.5">
                Reconciles expected COD collection against courier delivery fees and 1% COD charges.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[#5A6D78]">
                  <tr>
                    <th className="px-4 py-3">Batch Code</th>
                    <th className="px-4 py-3">Courier</th>
                    <th className="px-4 py-3 text-right">Parcels</th>
                    <th className="px-4 py-3 text-right">Gross COD</th>
                    <th className="px-4 py-3 text-right">Delivery Fee</th>
                    <th className="px-4 py-3 text-right">COD Charge</th>
                    <th className="px-4 py-3 text-right">Net Payout</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F6]">
                  {data.settlements.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-[#11222B]">{s.batchCode}</td>
                      <td className="px-4 py-3 uppercase text-[#425560]">{s.courierProvider}</td>
                      <td className="px-4 py-3 text-right">{s.orderCount}</td>
                      <td className="px-4 py-3 text-right">{formatBdt(s.grossCodBdt)}</td>
                      <td className="px-4 py-3 text-right text-[#CF2345]">-{formatBdt(s.courierFeeBdt)}</td>
                      <td className="px-4 py-3 text-right text-[#CF2345]">-{formatBdt(s.codChargeBdt)}</td>
                      <td className="px-4 py-3 text-right font-bold text-[#0E7A5F]">{formatBdt(s.netPayoutBdt)}</td>
                      <td className="px-4 py-3 capitalize font-medium text-[#11222B]">{s.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <AdminSettingsPanel
            initialSettings={activeSettings}
            secrets={data.secrets ?? []}
            onSettingsChanged={(next) => {
              setData((prev) => (prev ? { ...prev, settings: next } : prev));
              onSettingsChanged?.(next);
            }}
            onNotify={(msg) => setToast(msg)}
          />
        )}

        {tab === 'catalog' && (
          <div className="space-y-5">
            <form onSubmit={handleCreateProduct} className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-[#11222B]">Add New Product to Storefront</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Product title"
                  className="lg:col-span-2 h-10 px-3 rounded-lg border border-[#D5DFE6]"
                />
                <select value={newCat} onChange={(e) => setNewCat(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                  <option value="bags">Bags</option>
                  <option value="shoes">Shoes</option>
                  <option value="jewelry">Jewelry</option>
                  <option value="watches">Watches</option>
                  <option value="mens-wear">Mens Wear</option>
                  <option value="women-wear">Women Wear</option>
                  <option value="beauty">Beauty</option>
                  <option value="eyewear">Eyewear</option>
                  <option value="baby-items">Baby Items</option>
                  <option value="gadgets">Gadgets</option>
                </select>
                <input required type="number" min="1" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} placeholder="Price BDT" className="h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums" />
                <input required type="number" min="0" value={newStock} onChange={(e) => setNewStock(e.target.value)} placeholder="Stock Qty" className="h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums" />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select value={newAvailability} onChange={(e) => setNewAvailability(e.target.value as AvailabilityMode)} className="h-9 px-3 rounded-lg border border-[#D5DFE6] bg-white">
                  <option value="ready_stock">Ready Stock (24–48h)</option>
                  <option value="pre_order">Pre-Order (3–5d)</option>
                </select>
                <button type="submit" className="h-9 px-5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70]">
                  Publish Product
                </button>
              </div>
            </form>

            <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
              <div className="p-4 border-b border-[#E4EBF0] text-sm font-bold text-[#11222B]">
                Live Catalog ({data.products.length} products)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left tabular-nums">
                  <thead className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[#5A6D78]">
                    <tr>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3 text-right">Price</th>
                      <th className="px-4 py-3 text-right">Stock</th>
                      <th className="px-4 py-3">Availability</th>
                      <th className="px-4 py-3">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F6]">
                    {data.products.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-semibold text-[#11222B] max-w-[260px] truncate">{p.titleEn}</td>
                        <td className="px-4 py-3 text-[#425560]">{p.categoryName}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#CF2345]">{formatBdt(p.priceBdt)}</td>
                        <td className="px-4 py-3 text-right">{p.variants.reduce((s, v) => s + v.stockQty, 0)}</td>
                        <td className="px-4 py-3 text-[#425560] capitalize">{p.availability.replace('_', ' ')}</td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void handleToggleFlashSale(p)}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                              p.flashSale ? 'bg-[#FEF2F4] text-[#CF2345]' : 'bg-[#F4F8FA] text-[#5A6D78]'
                            }`}
                          >
                            {p.flashSale ? 'Flash Sale' : 'Standard'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'tickets' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#11222B]">Customer Support Tickets ({data.tickets.length})</h2>
              <div className="space-y-3">
                {data.tickets.map((t) => (
                  <div key={t.id} className="p-4 rounded-xl border border-[#E4EBF0] space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#06718B]">{t.ticketNo}</span>
                      <span className="uppercase font-semibold px-2 py-0.5 rounded bg-[#F4F8FA]">{t.status}</span>
                    </div>
                    <div className="font-semibold text-[#11222B]">{t.subject}</div>
                    <div className="text-[#5A6D78]">{t.customerName} · {t.userPhone} {t.orderNo ? `· ${t.orderNo}` : ''}</div>
                    <p className="text-[#425560]">{t.message}</p>
                    {t.adminReply ? (
                      <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-900">
                        <strong>Replied:</strong> {t.adminReply}
                      </div>
                    ) : (
                      <div className="flex gap-2 pt-1">
                        <input
                          value={replyDrafts[t.id] ?? ''}
                          onChange={(e) => setReplyDrafts((d) => ({ ...d, [t.id]: e.target.value }))}
                          placeholder="Write reply & resolve..."
                          className="flex-1 h-9 px-3 rounded-lg border border-[#D5DFE6]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleReplyTicket(t.id)}
                          className="h-9 px-4 rounded-lg bg-[#06718B] text-white font-semibold"
                        >
                          Reply &amp; Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#11222B]">Customer &amp; Corporate Inquiries ({data.inquiries.length})</h2>
              <div className="space-y-2.5 text-xs">
                {data.inquiries.map((inq) => (
                  <div key={inq.id} className="p-3.5 rounded-xl bg-[#F8FAFB] border border-[#EEF3F6] space-y-1">
                    <div className="font-bold text-[#11222B]">{inq.subject}</div>
                    <div className="text-[#5A6D78]">{inq.name} · {inq.phone} · {inq.email}</div>
                    <p className="text-[#425560]">{inq.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'coupons' && (
          <div className="space-y-5">
            <form onSubmit={handleSaveCoupon} className="bg-white rounded-2xl border border-[#E4EBF0] p-5 flex flex-wrap gap-3 items-end text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-[#2B3E48]">Coupon Code</label>
                <input required value={cpnCode} onChange={(e) => setCpnCode(e.target.value.toUpperCase())} placeholder="SAVE150" className="h-10 px-3 rounded-lg border border-[#D5DFE6] font-mono w-36" />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#2B3E48]">Discount (৳)</label>
                <input required type="number" min="1" value={cpnDiscount} onChange={(e) => setCpnDiscount(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums w-28" />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#2B3E48]">Min Order (৳)</label>
                <input required type="number" min="0" value={cpnMin} onChange={(e) => setCpnMin(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums w-32" />
              </div>
              <button type="submit" className="h-10 px-5 rounded-lg bg-[#06718B] text-white font-semibold">
                Save Coupon
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="bg-[#F8FAFC] border-b border-[#E4EBF0] text-[#5A6D78]">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Rule</th>
                    <th className="px-4 py-3 text-right">Discount</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F6]">
                  {data.coupons.map((c) => (
                    <tr key={c.code}>
                      <td className="px-4 py-3 font-mono font-bold text-[#06718B]">{c.code}</td>
                      <td className="px-4 py-3 text-[#425560]">{c.label}</td>
                      <td className="px-4 py-3 text-right font-bold">{formatBdt(c.discountBdt)}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleCoupon(c)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                            c.active ? 'bg-emerald-50 text-emerald-700' : 'bg-[#F4F8FA] text-[#6B7E89]'
                          }`}
                        >
                          {c.active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Call-Center Attempt Log Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#11222B]">
                Call Log · {selectedOrder.orderNo}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Close call log"
                className="p-1 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <select
                value={callOutcome}
                onChange={(e) => setCallOutcome(e.target.value as typeof callOutcome)}
                className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg bg-white"
              >
                <option value="confirmed">Confirmed — Ready to Pack</option>
                <option value="no_answer">No Answer — Call Again</option>
                <option value="hold">Hold — Customer Requested Delay</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <textarea
                rows={2}
                value={callNote}
                onChange={(e) => setCallNote(e.target.value)}
                placeholder="Add staff note..."
                className="w-full px-3 py-2 border border-[#D5DFE6] rounded-lg"
              />
              <button
                type="button"
                onClick={() => void handleAddCallLog(selectedOrder.id)}
                className="w-full py-2 font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70]"
              >
                Save Call Attempt
              </button>
            </div>
            <div className="border-t border-[#EEF3F6] pt-3 space-y-2 max-h-40 overflow-y-auto text-xs">
              {selectedOrder.callLogs.length === 0 ? (
                <p className="text-[#7B8E99]">No call attempts yet.</p>
              ) : (
                selectedOrder.callLogs.map((cl) => (
                  <div key={cl.id} className="bg-[#F8FAFC] p-2.5 rounded-lg">
                    <div className="font-semibold text-[#11222B] capitalize">
                      {cl.outcome.replace('_', ' ')} · {cl.actor}
                    </div>
                    <div className="text-[#5A6D78] mt-0.5">{cl.note}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Printable Invoice / 80mm Thermal / Barcode Sticker Modal */}
      {printOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between no-print">
              <div className="flex gap-1.5">
                {(['thermal', 'a4', 'sticker'] as PrintMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPrintMode(m)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize ${
                      printMode === m ? 'bg-[#06718B] text-white' : 'bg-[#F4F6F8] text-[#425560]'
                    }`}
                  >
                    {m === 'thermal' ? '80mm Thermal' : m === 'a4' ? 'A4 Invoice' : 'Courier Sticker'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                aria-label="Close print preview"
                className="p-1 text-[#5A6D78]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`border border-[#11222B] rounded-lg p-5 mx-auto bg-white text-[#11222B] ${printMode === 'thermal' ? 'max-w-[300px] font-mono text-[11px]' : printMode === 'sticker' ? 'max-w-[320px]' : 'w-full text-xs'}`}>
              <div className="text-center border-b border-dashed border-[#5A6D78] pb-2 mb-3">
                <div className="font-display font-bold text-base">{activeSettings.store.storeName}</div>
                <div className="text-[11px] text-[#5A6D78]">
                  {activeSettings.store.addressEn} · {activeSettings.store.helplinePhone}
                </div>
              </div>
              <div className="space-y-1 mb-3">
                <div><strong>Order:</strong> {printOrder.orderNo}</div>
                <div><strong>Customer:</strong> {printOrder.customerName}</div>
                <div><strong>Phone:</strong> {printOrder.phone}</div>
                <div><strong>Address:</strong> {printOrder.address}, {printOrder.upazila}, {printOrder.district}</div>
                {printOrder.consignmentId && (
                  <div><strong>Consignment:</strong> {printOrder.consignmentId}</div>
                )}
              </div>
              {printMode !== 'sticker' && (
                <div className="border-t border-dashed border-[#5A6D78] pt-2 space-y-1">
                  {printOrder.items.map((i) => (
                    <div key={i.variantId} className="flex justify-between gap-2">
                      <span>{i.titleEn} x{i.qty}</span>
                      <span className="tabular-nums">{formatBdt(i.unitPriceBdt * i.qty)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold border-t border-dashed border-[#5A6D78] pt-2 mt-2">
                    <span>TOTAL ({printOrder.paymentMethod.toUpperCase()})</span>
                    <span className="tabular-nums">{formatBdt(printOrder.totalBdt)}</span>
                  </div>
                  {activeSettings.store.invoiceFooterNote && (
                    <div className="text-[10px] text-[#5A6D78] text-center pt-2 border-t border-dashed border-[#D5DFE6] mt-2">
                      {activeSettings.store.invoiceFooterNote}
                    </div>
                  )}
                </div>
              )}
              {printMode === 'sticker' && (
                <div className="mt-3 pt-3 border-t-2 border-[#11222B] text-center">
                  <div className="font-mono tracking-[0.25em] text-sm font-bold">
                    || ||| || |||| | |||
                  </div>
                  <div className="text-xs font-bold mt-1">
                    COD COLLECT: {formatBdt(printOrder.totalBdt)}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#06718B] text-white"
              >
                <Printer className="w-3.5 h-3.5" /> Print Document
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
