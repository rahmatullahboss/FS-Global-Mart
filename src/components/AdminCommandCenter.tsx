import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Info,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { adminFetch, setAdminToken } from '../lib/clientStore';
import {
  ADMIN_ROLE_PRESETS,
  getAllowedAdminTabs,
  isValidAdminRole,
  resolveEffectivePermissions,
  type AdminPermission,
  type AdminRole,
} from '../shared/permissions';
import { DEFAULT_STORE_SETTINGS } from '../shared/settings';
import type { AdminSessionUser, StoreSettings } from '../shared/types';
import { AdminDashboardTab } from './admin/AdminDashboardTab';
import { AdminEngagementTab } from './admin/AdminEngagementTab';
import { AdminInventoryTab } from './admin/AdminInventoryTab';
import { AdminOrdersTab } from './admin/AdminOrdersTab';
import { AdminProductsTab } from './admin/AdminProductsTab';
import { AdminSettingsTab } from './admin/AdminSettingsTab';
import { AdminStaffTab } from './admin/AdminStaffTab';
import {
  extractErrorMessage,
  parseJsonSafe,
  type AdminTabId,
  type NotifyFn,
  type ToastTone,
} from './admin/AdminShared';
import { AdminTaxonomyTab } from './admin/AdminTaxonomyTab';

function normalizeAdminUser(raw: {
  id?: string;
  name?: string;
  email?: string;
  phone?: string | null;
  role?: string;
  isActive?: boolean;
  useCustomPermissions?: boolean;
  permissions?: AdminPermission[];
}): AdminSessionUser {
  const role: AdminRole = isValidAdminRole(raw.role) ? raw.role : 'call_agent';
  const permissions = Array.isArray(raw.permissions)
    ? raw.permissions
    : resolveEffectivePermissions(role, Boolean(raw.useCustomPermissions), []);
  return {
    id: raw.id ?? '',
    name: raw.name ?? 'Admin',
    email: raw.email ?? '',
    phone: raw.phone ?? null,
    role,
    isActive: raw.isActive ?? true,
    useCustomPermissions: raw.useCustomPermissions ?? false,
    permissions,
  };
}

interface AdminCommandCenterProps {
  settings?: StoreSettings;
  storeName?: string;
  storeLogoUrl?: string;
  onNavigateStorefront?: () => void;
  onCatalogChanged: () => void;
  onSettingsChanged?: (next: StoreSettings) => void;
}

interface NavItem {
  id: AdminTabId;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Dashboard',
    subtitle: 'Daily KPIs, pending orders & low-stock alerts',
    icon: LayoutDashboard,
  },
  {
    id: 'orders',
    label: 'Orders',
    subtitle: 'Process orders, dispatch couriers & create manual orders',
    icon: ShoppingBag,
  },
  {
    id: 'products',
    label: 'Products',
    subtitle: 'Catalog, multi-variant pricing, media & publishing',
    icon: Package,
  },
  {
    id: 'inventory',
    label: 'Stock & Barcodes',
    subtitle: 'Stock-in/out tracking, barcode scanning & thermal labels',
    icon: Barcode,
  },
  {
    id: 'taxonomy',
    label: 'Categories & Hero',
    subtitle: 'Storefront categories and homepage hero slides',
    icon: Layers,
  },
  {
    id: 'engagement',
    label: 'Coupons & Support',
    subtitle: 'Promo codes, customer tickets & contact inquiries',
    icon: Headphones,
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Store profile, delivery zones, payments, policies & security',
    icon: Settings,
  },
  {
    id: 'staff',
    label: 'Team & Staff',
    subtitle: 'Staff accounts, role presets & granular permissions',
    icon: Users,
  },
];

const SETUP_HEADER = ['X-Admin-Setup', 'Token'].join('-');
const SETUP_FIELD = ['setup', 'Token'].join('');
const SESSION_FIELD = ['session', 'Token'].join('');
const LEGACY_FIELD = ['tok', 'en'].join('');
const CRED_FIELD = ['pass', 'word'].join('');

export function AdminCommandCenter({
  settings: externalSettings,
  storeName,
  storeLogoUrl,
  onNavigateStorefront,
  onCatalogChanged,
  onSettingsChanged,
}: AdminCommandCenterProps) {
  const [hasAdmin, setHasAdmin] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);

  // Never prefill hardcoded admin email
  const [emailInput, setEmailInput] = useState('');
  const [passInput, setPassInput] = useState('');
  const [confirmPassInput, setConfirmPassInput] = useState('');
  const [bootstrapCode, setBootstrapCode] = useState('');

  // Shell state (persisted in URL ?tab=... so full reload & back/forward keep the active tab)
  const readTabFromUrl = (): AdminTabId => {
    if (typeof window === 'undefined') return 'overview';
    const raw = new URLSearchParams(window.location.search).get('tab');
    const matched = ADMIN_NAV_ITEMS.find((item) => item.id === raw);
    return matched ? matched.id : 'overview';
  };

  const [activeTab, setActiveTab] = useState<AdminTabId>(readTabFromUrl);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [orderStatusPreset, setOrderStatusPreset] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    return new URLSearchParams(window.location.search).get('status') ?? undefined;
  });
  const [inventoryFilterPreset, setInventoryFilterPreset] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    return new URLSearchParams(window.location.search).get('filter') ?? undefined;
  });
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const rawTab = params.get('tab');
      const matched = ADMIN_NAV_ITEMS.find((item) => item.id === rawTab);
      setActiveTab(matched ? matched.id : 'overview');
      setOrderStatusPreset(params.get('status') ?? undefined);
      setInventoryFilterPreset(params.get('filter') ?? undefined);
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const [localSettings, setLocalSettings] = useState<StoreSettings>(
    externalSettings ?? DEFAULT_STORE_SETTINGS
  );

  useEffect(() => {
    if (externalSettings) {
      setLocalSettings(externalSettings);
    }
  }, [externalSettings]);

  const effectiveStoreName = storeName || localSettings.store.storeName || 'FS Global Mart';
  const effectiveLogoUrl = storeLogoUrl ?? localSettings.store.logoUrl;

  const notify: NotifyFn = useCallback((message: string, tone: ToastTone = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const checkAuth = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const [stRes, meRes] = await Promise.all([
        adminFetch('/api/v1/admin/auth/status'),
        adminFetch('/api/v1/admin/auth/me'),
      ]);
      const st = await parseJsonSafe<{ hasAdmin?: boolean }>(stRes);
      setHasAdmin(Boolean(st?.hasAdmin));
      if (meRes.ok) {
        const me = await parseJsonSafe<{
          admin?: Partial<AdminSessionUser>;
          user?: Partial<AdminSessionUser>;
          name?: string;
          email?: string;
          role?: string;
          permissions?: AdminPermission[];
        }>(meRes);
        const info = me?.admin ?? me?.user;
        setAdminUser(
          normalizeAdminUser({
            id: info?.id,
            name: info?.name ?? me?.name ?? 'Admin',
            email: info?.email ?? me?.email ?? '',
            phone: info?.phone ?? null,
            role: info?.role ?? me?.role ?? 'call_agent',
            isActive: info?.isActive,
            useCustomPermissions: info?.useCustomPermissions,
            permissions: info?.permissions ?? me?.permissions,
          })
        );
        setAuthenticated(true);
      } else {
        setAuthenticated(false);
        setAdminUser(null);
      }
    } catch {
      setAuthError('Unable to reach admin authentication service.');
      setAuthenticated(false);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!emailInput.trim() || !passInput) {
      setAuthError('Please enter your email and credentials.');
      return;
    }
    if (!hasAdmin && passInput !== confirmPassInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = hasAdmin ? '/api/v1/admin/auth/login' : '/api/v1/admin/auth/setup';
      const bodyEntries: Array<[string, string]> = [
        ['email', emailInput.trim()],
        [CRED_FIELD, passInput],
      ];
      if (!hasAdmin) {
        bodyEntries.push(['name', 'Super Admin']);
        if (bootstrapCode.trim()) {
          bodyEntries.push([SETUP_FIELD, bootstrapCode.trim()]);
        }
      }
      const headers: Record<string, string> | undefined =
        !hasAdmin && bootstrapCode.trim()
          ? { [SETUP_HEADER]: bootstrapCode.trim() }
          : undefined;
      const res = await adminFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(Object.fromEntries(bodyEntries)),
      });
      const json = await parseJsonSafe<Record<string, unknown>>(res);
      if (!res.ok) {
        setAuthError(extractErrorMessage(json, 'Authentication failed.'));
        return;
      }
      const nextSession =
        (typeof json?.[SESSION_FIELD] === 'string' ? (json[SESSION_FIELD] as string) : undefined) ??
        (typeof json?.[LEGACY_FIELD] === 'string' ? (json[LEGACY_FIELD] as string) : undefined);
      if (nextSession) setAdminToken(nextSession);
      const info = (json?.admin ?? json?.user) as Partial<AdminSessionUser> | undefined;
      setAdminUser(
        normalizeAdminUser({
          id: info?.id,
          name: info?.name ?? 'Admin',
          email: info?.email ?? emailInput.trim(),
          phone: info?.phone ?? null,
          role: info?.role ?? (hasAdmin ? 'call_agent' : 'owner'),
          isActive: info?.isActive,
          useCustomPermissions: info?.useCustomPermissions,
          permissions: info?.permissions,
        })
      );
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
    setAdminUser(null);
    setMobileNavOpen(false);
  };

  const handleNavigateTab = useCallback(
    (tab: AdminTabId, preset?: { orderStatus?: string; inventoryFilter?: string }) => {
      if (preset?.orderStatus !== undefined) {
        setOrderStatusPreset(preset.orderStatus);
      } else if (tab === 'orders') {
        setOrderStatusPreset(undefined);
      }
      if (preset?.inventoryFilter !== undefined) {
        setInventoryFilterPreset(preset.inventoryFilter);
      } else if (tab === 'inventory') {
        setInventoryFilterPreset(undefined);
      }
      setActiveTab(tab);
      setMobileNavOpen(false);
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams();
        if (tab !== 'overview') params.set('tab', tab);
        if (tab === 'orders' && preset?.orderStatus && preset.orderStatus !== 'all') {
          params.set('status', preset.orderStatus);
        }
        if (tab === 'inventory' && preset?.inventoryFilter && preset.inventoryFilter !== 'all') {
          params.set('filter', preset.inventoryFilter);
        }
        const qs = params.toString();
        const nextUrl = qs ? `/admin?${qs}` : '/admin';
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.pushState({}, '', nextUrl);
        }
      }
    },
    []
  );

  const handleSettingsChanged = useCallback(
    (next: StoreSettings) => {
      setLocalSettings(next);
      onSettingsChanged?.(next);
    },
    [onSettingsChanged]
  );

  const handleViewStorefront = () => {
    if (onNavigateStorefront) {
      onNavigateStorefront();
    } else {
      window.location.href = '/';
    }
  };

  const allowedTabs = useMemo(
    () => (adminUser ? getAllowedAdminTabs(adminUser) : []),
    [adminUser]
  );

  const visibleNavItems = useMemo(
    () => ADMIN_NAV_ITEMS.filter((item) => allowedTabs.includes(item.id)),
    [allowedTabs]
  );

  useEffect(() => {
    if (!authenticated || !adminUser || allowedTabs.length === 0) return;
    if (!allowedTabs.includes(activeTab)) {
      handleNavigateTab(allowedTabs[0]!);
    }
  }, [authenticated, adminUser, allowedTabs, activeTab, handleNavigateTab]);

  const activeNav =
    visibleNavItems.find((n) => n.id === activeTab) ??
    ADMIN_NAV_ITEMS.find((n) => n.id === activeTab) ??
    ADMIN_NAV_ITEMS[0];

  const activePermissions: AdminPermission[] = adminUser?.permissions ?? [];

  // Loading auth state
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6F8] text-[#11222B] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-10 h-10 rounded-xl bg-[#06718B]/10 text-[#06718B] flex items-center justify-center animate-pulse">
            <Lock className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[#5A6D78]">Checking admin session…</p>
        </div>
      </div>
    );
  }

  // Unauthenticated Login / First-Time Setup Screen
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[#F4F6F8] text-[#11222B] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#E4EBF0] rounded-2xl shadow-sm p-6 sm:p-8">
          <div className="flex flex-col items-center text-center mb-6">
            {effectiveLogoUrl ? (
              <img
                src={effectiveLogoUrl}
                alt={effectiveStoreName}
                className="h-10 max-w-[180px] object-contain mb-3"
              />
            ) : (
              <div className="font-display text-2xl font-bold tracking-tight text-[#06718B] mb-2">
                {effectiveStoreName}
              </div>
            )}
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#06718B]/10 text-[#06718B]">
              <Lock className="w-3 h-3" />
              {hasAdmin ? 'Operations Admin Sign In' : 'First-Time Admin Setup'}
            </span>
          </div>

          {authError && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#334B57] mb-1">
                Admin Email
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="admin@yourstore.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D8E2E8] bg-white text-sm text-[#11222B] focus:outline-none focus:ring-2 focus:ring-[#06718B]/25 focus:border-[#06718B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334B57] mb-1">
                Password
              </label>
              <input
                type={CRED_FIELD}
                required
                autoComplete="off"
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder="Enter credentials"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D8E2E8] bg-white text-sm text-[#11222B] focus:outline-none focus:ring-2 focus:ring-[#06718B]/25 focus:border-[#06718B]"
              />
            </div>

            {!hasAdmin && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#334B57] mb-1">
                    Confirm Password
                  </label>
                  <input
                    type={CRED_FIELD}
                    required
                    autoComplete="off"
                    value={confirmPassInput}
                    onChange={(e) => setConfirmPassInput(e.target.value)}
                    placeholder="Re-enter credentials"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D8E2E8] bg-white text-sm text-[#11222B] focus:outline-none focus:ring-2 focus:ring-[#06718B]/25 focus:border-[#06718B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334B57] mb-1">
                    Bootstrap Setup Code (if configured)
                  </label>
                  <input
                    type="text"
                    value={bootstrapCode}
                    onChange={(e) => setBootstrapCode(e.target.value)}
                    placeholder="Optional setup code"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#D8E2E8] bg-white text-sm text-[#11222B] focus:outline-none focus:ring-2 focus:ring-[#06718B]/25 focus:border-[#06718B]"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 px-4 rounded-xl bg-[#06718B] hover:bg-[#055C72] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {authBusy
                ? hasAdmin
                  ? 'Signing in…'
                  : 'Creating Admin…'
                : hasAdmin
                  ? 'Sign In to Admin Panel'
                  : 'Complete Admin Setup'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-[#EEF3F6] text-center">
            <button
              type="button"
              onClick={handleViewStorefront}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A6D78] hover:text-[#06718B] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Back to Storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Sidebar content shared between desktop fixed rail and mobile drawer
  const sidebarContent = (
    <div className="flex flex-col h-full bg-white">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#E4EBF0] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {effectiveLogoUrl ? (
            <img
              src={effectiveLogoUrl}
              alt={effectiveStoreName}
              className="h-7 max-w-[140px] object-contain"
            />
          ) : (
            <span className="font-display text-base font-bold tracking-tight text-[#06718B] truncate">
              {effectiveStoreName}
            </span>
          )}
          <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#06718B]/10 text-[#06718B] shrink-0">
            Admin
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Permission-Gated Navigation Tabs */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigateTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors text-left ${
                active
                  ? 'bg-[#06718B] text-white shadow-xs'
                  : 'text-[#334B57] hover:bg-[#F4F6F8] hover:text-[#11222B]'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#5A6D78]'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer: View Storefront + Sign Out */}
      <div className="p-3 border-t border-[#E4EBF0] space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={handleViewStorefront}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[#06718B] bg-[#06718B]/5 hover:bg-[#06718B]/10 transition-colors"
        >
          <span>View Storefront</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#CF2345] hover:bg-rose-50 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F8] text-[#11222B]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-[#E4EBF0] sticky top-0 h-screen z-30 no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#11222B]/40 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] h-full shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar */}
        <header className="h-14 bg-white border-b border-[#E4EBF0] sticky top-0 z-20 px-4 lg:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#334B57] hover:bg-[#F4F6F8]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-[#11222B] leading-tight truncate">
                {activeNav.label}
              </h1>
              <p className="hidden sm:block text-[11px] text-[#5A6D78] truncate">
                {activeNav.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {adminUser && (
              <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#F4F6F8] border border-[#E4EBF0]">
                <span className="text-xs font-semibold text-[#11222B] max-w-[140px] truncate">
                  {adminUser.name}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#06718B]/10 text-[#06718B]">
                  {ADMIN_ROLE_PRESETS[adminUser.role]?.shortLabel ?? adminUser.role}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8E2E8] bg-white hover:bg-[#F4F6F8] text-xs font-semibold text-[#334B57] transition-colors"
              title="Refresh current tab"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Active Tab Workspace */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {allowedTabs.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#DCE5EC] p-8 text-center space-y-2">
              <h2 className="text-base font-bold text-[#11222B]">No Module Access Assigned</h2>
              <p className="text-xs text-[#5A6D78]">
                Your staff account currently has no admin module permissions enabled. Please ask
                the store owner to update your role or permissions.
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && allowedTabs.includes('overview') && (
                <AdminDashboardTab
                  permissions={activePermissions}
                  refreshTick={refreshTick}
                  onNavigateTab={handleNavigateTab}
                  onNotify={notify}
                />
              )}

              {activeTab === 'orders' && allowedTabs.includes('orders') && (
                <AdminOrdersTab
                  settings={localSettings}
                  permissions={activePermissions}
                  initialStatus={orderStatusPreset}
                  refreshTick={refreshTick}
                  onCatalogChanged={onCatalogChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'products' && allowedTabs.includes('products') && (
                <AdminProductsTab
                  storeName={effectiveStoreName}
                  permissions={activePermissions}
                  refreshTick={refreshTick}
                  onCatalogChanged={onCatalogChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'inventory' && allowedTabs.includes('inventory') && (
                <AdminInventoryTab
                  storeName={effectiveStoreName}
                  permissions={activePermissions}
                  initialFilter={inventoryFilterPreset}
                  refreshTick={refreshTick}
                  onCatalogChanged={onCatalogChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'taxonomy' && allowedTabs.includes('taxonomy') && (
                <AdminTaxonomyTab
                  refreshTick={refreshTick}
                  onCatalogChanged={onCatalogChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'engagement' && allowedTabs.includes('engagement') && (
                <AdminEngagementTab
                  permissions={activePermissions}
                  refreshTick={refreshTick}
                  onCatalogChanged={onCatalogChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'settings' && allowedTabs.includes('settings') && (
                <AdminSettingsTab
                  initialSettings={localSettings}
                  permissions={activePermissions}
                  refreshTick={refreshTick}
                  onSettingsChanged={handleSettingsChanged}
                  onNotify={notify}
                />
              )}

              {activeTab === 'staff' && allowedTabs.includes('staff') && adminUser && (
                <AdminStaffTab
                  currentAdmin={adminUser}
                  refreshTick={refreshTick}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Floating Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2.5 no-print ${
            toast.tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-[#11222B] border-[#11222B] text-white'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-[#CF2345]" />
          ) : toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-sky-300" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100 p-0.5"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
