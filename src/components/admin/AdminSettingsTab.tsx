import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FileText,
  ImagePlus,
  KeyRound,
  Plus,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { adminFetch, uploadAdminMedia } from '../../lib/clientStore';
import { hasPermission, type AdminPermission } from '../../shared/permissions';
import { ALL_BD_DISTRICTS } from '../../shared/settings';
import type {
  FraudBlocklistItem,
  SecretStatusItem,
  StoreSettings,
} from '../../shared/types';
import {
  ConfirmModal,
  extractErrorMessage,
  parseJsonSafe,
  type NotifyFn,
} from './AdminShared';

type SettingsSubTab = 'store' | 'delivery' | 'payments' | 'policies' | 'security';

interface AdminSettingsTabProps {
  initialSettings: StoreSettings;
  permissions: AdminPermission[];
  refreshTick: number;
  onSettingsChanged: (next: StoreSettings) => void;
  onNotify: NotifyFn;
}

const sortedDistricts = [...ALL_BD_DISTRICTS].sort((a, b) =>
  a.district.localeCompare(b.district)
);

export function AdminSettingsTab({
  initialSettings,
  permissions,
  refreshTick,
  onSettingsChanged,
  onNotify,
}: AdminSettingsTabProps) {
  const canEditSettings = hasPermission(permissions, 'settings.edit');
  const canBlockPhone = hasPermission(permissions, 'orders.block_phone');
  const [subTab, setSubTab] = useState<SettingsSubTab>(() => {
    if (typeof window === 'undefined') return 'store';
    const raw = new URLSearchParams(window.location.search).get('sub');
    if (
      raw === 'store' ||
      raw === 'delivery' ||
      raw === 'payments' ||
      raw === 'policies' ||
      raw === 'security'
    ) {
      return raw;
    }
    return 'store';
  });
  const [draft, setDraft] = useState<StoreSettings>(() => structuredClone(initialSettings));
  const [secrets, setSecrets] = useState<SecretStatusItem[]>([]);
  const [blocklist, setBlocklist] = useState<FraudBlocklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Collapsible advanced sections
  const [advDeliveryOpen, setAdvDeliveryOpen] = useState(false);
  const [advPaymentsOpen, setAdvPaymentsOpen] = useState(false);

  // Blocked number form
  const [blockPhone, setBlockPhone] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [addingBlock, setAddingBlock] = useState(false);
  const [unblockPhone, setUnblockPhone] = useState<string | null>(null);
  const [unblocking, setUnblocking] = useState(false);

  // Change Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadSettings = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [setRes, blkRes] = await Promise.all([
          adminFetch('/api/v1/admin/settings'),
          adminFetch('/api/v1/admin/blocklist'),
        ]);
        const [setJson, blkJson] = await Promise.all([
          parseJsonSafe<{
            settings?: StoreSettings;
            secrets?: SecretStatusItem[];
            data?: { settings?: StoreSettings; secrets?: SecretStatusItem[] };
          }>(setRes),
          parseJsonSafe<{ items?: FraudBlocklistItem[] }>(blkRes),
        ]);
        const nextSettings = setJson?.data?.settings ?? setJson?.settings;
        const nextSecrets = setJson?.data?.secrets ?? setJson?.secrets;
        if (!silent && setRes.ok && nextSettings) {
          setDraft(structuredClone(nextSettings));
        }
        if (Array.isArray(nextSecrets)) {
          setSecrets(nextSecrets);
        }
        if (blkRes.ok && Array.isArray(blkJson?.items)) {
          setBlocklist(blkJson.items);
        }
      } catch {
        onNotify('Network error loading settings.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadSettings(false);
  }, [loadSettings, refreshTick]);

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      const json = await parseJsonSafe<{
        settings?: StoreSettings;
        secrets?: SecretStatusItem[];
        data?: { settings?: StoreSettings; secrets?: SecretStatusItem[] };
      }>(res);
      const nextSettings = json?.data?.settings ?? json?.settings;
      const nextSecrets = json?.data?.secrets ?? json?.secrets;
      if (!res.ok || !nextSettings) {
        onNotify(extractErrorMessage(json, 'Could not save settings.'), 'error');
        return;
      }
      setDraft(structuredClone(nextSettings));
      if (Array.isArray(nextSecrets)) setSecrets(nextSecrets);
      onSettingsChanged(nextSettings);
      onNotify('Store settings saved.', 'success');
    } catch {
      onNotify('Network error saving settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const res = await uploadAdminMedia(file, 'logos');
      setDraft((prev) => ({
        ...prev,
        store: { ...prev.store, logoUrl: res.url },
      }));
      onNotify('Logo uploaded. Click "Save Settings" to publish.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Logo upload failed.', 'error');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleAddBlock = async (e: FormEvent) => {
    e.preventDefault();
    setAddingBlock(true);
    try {
      const res = await adminFetch('/api/v1/admin/blocklist', {
        method: 'POST',
        body: JSON.stringify({
          phone: blockPhone.trim(),
          level: 'blocked',
          reason: blockReason.trim() || 'Manual block from settings',
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not block number.'), 'error');
        return;
      }
      setBlockPhone('');
      setBlockReason('');
      onNotify('Phone number added to blocklist.', 'success');
      void loadSettings(true);
    } catch {
      onNotify('Network error blocking number.', 'error');
    } finally {
      setAddingBlock(false);
    }
  };

  const handleConfirmUnblock = async () => {
    if (!unblockPhone) return;
    setUnblocking(true);
    try {
      const res = await adminFetch(
        `/api/v1/admin/blocklist/${encodeURIComponent(unblockPhone)}`,
        { method: 'DELETE' }
      );
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not remove number.'), 'error');
        return;
      }
      onNotify(`Unblocked ${unblockPhone}.`, 'success');
      setUnblockPhone(null);
      void loadSettings(true);
    } catch {
      onNotify('Network error unblocking number.', 'error');
    } finally {
      setUnblocking(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      onNotify('New password must be at least 10 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('New password and confirmation do not match.', 'error');
      return;
    }
    setChangingPass(true);
    try {
      const res = await adminFetch('/api/v1/admin/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not change password.'), 'error');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Admin password updated successfully.', 'success');
    } catch {
      onNotify('Network error changing password.', 'error');
    } finally {
      setChangingPass(false);
    }
  };

  const subTabs: Array<{ id: SettingsSubTab; label: string; icon: typeof Store }> = [
    { id: 'store', label: 'Store Info & Logo', icon: Store },
    { id: 'delivery', label: 'Delivery Charges', icon: Truck },
    { id: 'payments', label: 'Payments & Blocklist', icon: CreditCard },
    { id: 'policies', label: 'Policies & SEO', icon: FileText },
    { id: 'security', label: 'Security & Status', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Save Bar */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {subTabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  if (typeof window !== 'undefined') {
                    const params = new URLSearchParams(window.location.search);
                    params.set('tab', 'settings');
                    if (t.id === 'store') {
                      params.delete('sub');
                    } else {
                      params.set('sub', t.id);
                    }
                    window.history.replaceState({}, '', `/admin?${params.toString()}`);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  subTab === t.id
                    ? 'bg-[#06718B] text-white'
                    : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E8EFF4]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {subTab !== 'security' && canEditSettings && (
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSaveSettings()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        )}
        {subTab !== 'security' && !canEditSettings && (
          <span className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
            Read-Only View
          </span>
        )}
      </div>

      {/* Sub-tab 1: Store Info & Logo */}
      {subTab === 'store' && (
        <div className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E6EDF2]">
            <div className="flex items-center gap-3">
              {draft.store.logoUrl ? (
                <img
                  src={draft.store.logoUrl}
                  alt={draft.store.storeName}
                  className="h-12 w-auto max-w-[140px] object-contain rounded-lg border border-[#E6EDF2] p-1 bg-white"
                />
              ) : (
                <div className="h-12 w-24 rounded-lg bg-[#F4F6F8] border border-dashed border-[#D5DFE6] flex items-center justify-center text-[11px] text-[#5A6D78]">
                  No Logo
                </div>
              )}
              <div>
                <div className="text-xs font-bold text-[#11222B]">Store Brand Logo (R2)</div>
                <div className="text-[11px] text-[#5A6D78]">
                  Displayed in storefront header, admin sidebar, and printed receipts
                </div>
              </div>
            </div>
            {canEditSettings && (
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#06718B] text-[#06718B] text-xs font-semibold hover:bg-[#06718B]/5 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingLogo}
                  onChange={handleUploadLogo}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <label className="block text-xs font-semibold text-[#425560]">
              Store Name (EN)
              <input
                value={draft.store.storeName}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, store: { ...p.store, storeName: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              Business Hours
              <input
                value={draft.store.businessHours}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, store: { ...p.store, businessHours: e.target.value } }))
                }
                placeholder="10:00 AM – 10:00 PM (Daily)"
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              Helpline Phone
              <input
                value={draft.store.helplinePhone}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    store: { ...p.store, helplinePhone: e.target.value },
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              WhatsApp Number
              <input
                value={draft.store.whatsappNumber}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    store: { ...p.store, whatsappNumber: e.target.value },
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              Support Email
              <input
                value={draft.store.supportEmail}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    store: { ...p.store, supportEmail: e.target.value },
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              Tagline (EN)
              <input
                value={draft.store.taglineEn}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, store: { ...p.store, taglineEn: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560] sm:col-span-2">
              Store Address (EN)
              <input
                value={draft.store.addressEn}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, store: { ...p.store, addressEn: e.target.value } }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
              />
            </label>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Delivery Charges */}
      {subTab === 'delivery' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3.5">
              <label className="block text-xs font-semibold text-[#425560]">
                Home / Warehouse District
                <select
                  value={draft.delivery.homeDistrict}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      delivery: { ...p.delivery, homeDistrict: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-[#425560]">
                Free Delivery Threshold (৳)
                <input
                  type="number"
                  min={0}
                  value={draft.delivery.freeDeliveryThresholdBdt}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      delivery: {
                        ...p.delivery,
                        freeDeliveryThresholdBdt: Math.max(0, Number(e.target.value) || 0),
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums text-[#11222B]"
                />
              </label>

              <div className="flex items-end">
                <label className="w-full flex items-center justify-between rounded-lg border border-[#D5DFE6] bg-[#F8FAFC] px-3 py-2 cursor-pointer">
                  <span className="text-xs font-semibold text-[#11222B]">Enable Free Delivery</span>
                  <input
                    type="checkbox"
                    checked={draft.delivery.freeDeliveryEnabled}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        delivery: { ...p.delivery, freeDeliveryEnabled: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[#06718B]"
                  />
                </label>
              </div>
            </div>

            <div className="grid md:grid-cols-3 gap-3.5 pt-2">
              {(
                [
                  ['dhakaMetroRule', 'Inside Dhaka Metro'],
                  ['subDhakaRule', 'Sub-Dhaka / Nearby'],
                  ['outsideZoneRule', 'Outside Dhaka (Nationwide)'],
                ] as const
              ).map(([ruleKey, labelText]) => {
                const z = draft.delivery[ruleKey];
                return (
                  <div
                    key={ruleKey}
                    className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-3.5 space-y-2.5"
                  >
                    <div className="text-xs font-bold text-[#11222B]">{labelText}</div>
                    <label className="block text-[11px] font-semibold text-[#5A6D78]">
                      Base Charge (৳)
                      <input
                        type="number"
                        min={0}
                        value={z.baseFeeBdt}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            delivery: {
                              ...p.delivery,
                              [ruleKey]: {
                                ...p.delivery[ruleKey],
                                baseFeeBdt: Math.max(0, Number(e.target.value) || 0),
                              },
                            },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block text-[11px] font-semibold text-[#5A6D78]">
                      Delivery ETA
                      <input
                        value={z.etaLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            delivery: {
                              ...p.delivery,
                              [ruleKey]: {
                                ...p.delivery[ruleKey],
                                etaLabel: e.target.value,
                              },
                            },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collapsible Advanced Delivery Rules */}
          <div className="rounded-2xl bg-white border border-[#DCE5EC] overflow-hidden">
            <button
              type="button"
              onClick={() => setAdvDeliveryOpen((o) => !o)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[#F8FAFC]"
            >
              <span className="text-xs font-bold text-[#11222B]">
                Advanced Delivery Rules (Home District, COD Fee & Open-Box)
              </span>
              {advDeliveryOpen ? (
                <ChevronUp className="w-4 h-4 text-[#5A6D78]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#5A6D78]" />
              )}
            </button>
            {advDeliveryOpen && (
              <div className="px-5 pb-4 pt-2 border-t border-[#E6EDF2] grid sm:grid-cols-3 gap-3.5">
                <label className="block text-xs font-semibold text-[#425560]">
                  Home District Base Charge (৳)
                  <input
                    type="number"
                    min={0}
                    value={draft.delivery.sameDistrictRule.baseFeeBdt}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        delivery: {
                          ...p.delivery,
                          sameDistrictRule: {
                            ...p.delivery.sameDistrictRule,
                            baseFeeBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  COD Handling Fee (%)
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={draft.delivery.codChargePct}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        delivery: {
                          ...p.delivery,
                          codChargePct: Math.max(0, Number(e.target.value) || 0),
                        },
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums"
                  />
                </label>
                <div className="flex items-end">
                  <label className="w-full flex items-center justify-between rounded-lg border border-[#D5DFE6] bg-[#F8FAFC] px-3 py-2 cursor-pointer">
                    <span className="text-xs font-semibold text-[#11222B]">
                      Allow Open-Box Check
                    </span>
                    <input
                      type="checkbox"
                      checked={draft.delivery.openBoxCheckEnabled}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          delivery: {
                            ...p.delivery,
                            openBoxCheckEnabled: e.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 accent-[#06718B]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 3: Payments & Blocked Numbers */}
      {subTab === 'payments' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#11222B]">Payment Methods</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  ['codEnabled', 'Cash on Delivery (COD)'],
                  ['bkashEnabled', 'bKash'],
                  ['nagadEnabled', 'Nagad'],
                  ['sslcommerzEnabled', 'SSLCommerz / Cards'],
                ] as const
              ).map(([key, labelText]) => (
                <label
                  key={key}
                  className="flex items-center justify-between rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-3 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-[#11222B]">{labelText}</span>
                  <input
                    type="checkbox"
                    checked={draft.payments[key]}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        payments: { ...p.payments, [key]: e.target.checked },
                      }))
                    }
                    className="h-4 w-4 accent-[#06718B]"
                  />
                </label>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              <label className="block text-xs font-semibold text-[#425560]">
                bKash Merchant / Personal Number
                <input
                  value={draft.payments.bkashMerchantNumber}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      payments: { ...p.payments, bkashMerchantNumber: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono"
                />
              </label>
              <label className="block text-xs font-semibold text-[#425560]">
                Nagad Merchant / Personal Number
                <input
                  value={draft.payments.nagadMerchantNumber}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      payments: { ...p.payments, nagadMerchantNumber: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono"
                />
              </label>
            </div>

            {/* Collapsible Advanced Payment & Risk */}
            <div className="rounded-xl border border-[#E6EDF2] overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvPaymentsOpen((o) => !o)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-left bg-[#F8FAFC]"
              >
                <span className="text-xs font-bold text-[#11222B]">
                  Advanced Payment & COD Risk Controls
                </span>
                {advPaymentsOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#5A6D78]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#5A6D78]" />
                )}
              </button>
              {advPaymentsOpen && (
                <div className="p-4 grid sm:grid-cols-2 gap-3 border-t border-[#E6EDF2]">
                  <label className="block text-xs font-semibold text-[#425560]">
                    High-Value COD Advance Threshold (৳)
                    <input
                      type="number"
                      min={0}
                      value={draft.payments.riskAutoPartialAboveBdt}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          payments: {
                            ...p.payments,
                            riskAutoPartialAboveBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#425560]">
                    Fixed Advance Amount (৳)
                    <input
                      type="number"
                      min={0}
                      value={draft.payments.partialCodFixedAdvanceBdt}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          payments: {
                            ...p.payments,
                            partialCodFixedAdvanceBdt: Math.max(0, Number(e.target.value) || 0),
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Compact Blocked Phone Numbers */}
          <div className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-[#CF2345]" />
              <div>
                <h3 className="text-sm font-bold text-[#11222B]">Blocked Phone Numbers</h3>
                <p className="text-xs text-[#5A6D78]">
                  Prevent repeat fake-order numbers from placing COD orders
                </p>
              </div>
            </div>

            {canBlockPhone && (
              <form onSubmit={handleAddBlock} className="flex flex-wrap gap-2">
                <input
                  required
                  value={blockPhone}
                  onChange={(e) => setBlockPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-44 rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono"
                />
                <input
                  required
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="Reason (e.g. Repeated fake RTO orders)"
                  className="flex-1 min-w-[200px] rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={addingBlock}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#CF2345] text-white text-xs font-semibold hover:bg-[#B21C3A] disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingBlock ? 'Blocking...' : 'Block Number'}
                </button>
              </form>
            )}

            {blocklist.length === 0 ? (
              <div className="text-xs text-[#5A6D78] py-3">No phone numbers blocked yet.</div>
            ) : (
              <div className="divide-y divide-[#EEF3F6] text-xs">
                {blocklist.map((b) => (
                  <div
                    key={b.id || b.phoneLocal}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-mono font-bold text-[#11222B]">{b.phoneLocal}</span>
                      <span className="ml-2 text-[#5A6D78]">— {b.reason}</span>
                    </div>
                    {canBlockPhone && (
                      <button
                        type="button"
                        onClick={() => setUnblockPhone(b.phoneLocal)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F4F6F8] text-[#425560] font-semibold hover:bg-rose-50 hover:text-[#CF2345]"
                      >
                        <Trash2 className="w-3 h-3" />
                        Unblock
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab 4: Policies & SEO */}
      {subTab === 'policies' && (
        <div className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-3.5">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <label className="block text-xs font-semibold text-[#425560]">
              SEO Meta Title
              <input
                value={draft.policies.metaTitle}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    policies: { ...p.policies, metaTitle: e.target.value },
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-semibold text-[#425560]">
              SEO Meta Description
              <input
                value={draft.policies.metaDescription}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    policies: { ...p.policies, metaDescription: e.target.value },
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-[#425560]">
            About Store Summary
            <textarea
              rows={2}
              value={draft.policies.aboutSummary}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  policies: { ...p.policies, aboutSummary: e.target.value },
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-[#425560]">
            Return & Exchange Policy
            <textarea
              rows={3}
              value={draft.policies.exchangePolicySummary}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  policies: { ...p.policies, exchangePolicySummary: e.target.value },
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-[#425560]">
            Privacy Policy
            <textarea
              rows={3}
              value={draft.policies.privacyPolicySummary}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  policies: { ...p.policies, privacyPolicySummary: e.target.value },
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-[#425560]">
            Terms & Conditions
            <textarea
              rows={3}
              value={draft.policies.termsSummary}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  policies: { ...p.policies, termsSummary: e.target.value },
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
            />
          </label>
        </div>
      )}

      {/* Sub-tab 5: Security & System Status */}
      {subTab === 'security' && (
        <div className="grid lg:grid-cols-2 gap-5">
          {/* Change Admin Password */}
          <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#06718B]" />
              <div>
                <h3 className="text-sm font-bold text-[#11222B]">Change Admin Password</h3>
                <p className="text-xs text-[#5A6D78]">
                  Minimum 10 characters recommended for production security
                </p>
              </div>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <label className="block text-xs font-semibold text-[#425560]">
                Current Password
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
                />
              </label>
              <label className="block text-xs font-semibold text-[#425560]">
                New Password (min 10 chars)
                <input
                  type="password"
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
                />
              </label>
              <label className="block text-xs font-semibold text-[#425560]">
                Confirm New Password
                <input
                  type="password"
                  required
                  minLength={10}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs"
                />
              </label>
              <button
                type="submit"
                disabled={changingPass}
                className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
              >
                {changingPass ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </section>

          {/* Env & Secrets Readiness */}
          {secrets.length > 0 && (
            <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#11222B]">Environment & Secrets Readiness</h3>
                <p className="text-xs text-[#5A6D78]">
                  Live server configuration status for couriers, payments, R2 media, and search
                </p>
              </div>
              <div className="divide-y divide-[#EEF3F6] text-xs max-h-[380px] overflow-y-auto">
                {secrets.map((sec) => (
                  <div
                    key={`${sec.group}-${sec.envKey}`}
                    className="py-2.5 flex items-start justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-[#11222B]">
                        {sec.envKey}{' '}
                        <span className="text-[10px] font-normal text-[#5A6D78]">({sec.group})</span>
                      </div>
                      <div className="text-[11px] text-[#5A6D78]">{sec.purpose}</div>
                    </div>
                    {sec.configured ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Ready
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5A6D78] shrink-0">
                        <XCircle className="w-3.5 h-3.5" />
                        Not Set
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(unblockPhone)}
        title="Unblock Phone Number?"
        message={`Remove ${unblockPhone} from the fraud blocklist?`}
        confirmLabel="Unblock"
        danger={false}
        busy={unblocking}
        onConfirm={() => void handleConfirmUnblock()}
        onCancel={() => setUnblockPhone(null)}
      />
    </div>
  );
}
