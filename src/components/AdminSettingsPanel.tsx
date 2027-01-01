import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  KeyRound,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Store,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '../lib/clientStore';
import { ALL_BD_DISTRICTS } from '../shared/settings';
import { formatBdt } from '../shared/bd';
import type {
  ApiEnvelope,
  DeliveryQuoteResult,
  DistrictRateOverride,
  SecretStatusItem,
  StoreSettings,
  ZoneRateConfig,
} from '../shared/types';

type SettingsSection =
  | 'store'
  | 'delivery'
  | 'couriers'
  | 'payments'
  | 'policies'
  | 'secrets';

interface AdminSettingsPanelProps {
  initialSettings: StoreSettings;
  secrets: SecretStatusItem[];
  onSettingsChanged: (next: StoreSettings) => void;
  onNotify: (msg: string) => void;
}

const sortedDistricts = [...ALL_BD_DISTRICTS].sort((a, b) =>
  a.district.localeCompare(b.district)
);

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 cursor-pointer hover:border-slate-300">
      <div>
        <span className="block text-sm font-semibold text-slate-900">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-4 w-4 shrink-0 accent-[#2D8C83]"
      />
    </label>
  );
}

function ZoneRuleCard({
  title,
  value,
  onChange,
}: {
  title: string;
  value: ZoneRateConfig;
  onChange: (next: ZoneRateConfig) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">{title}</h4>
        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={value.codAvailable}
            onChange={(e) => onChange({ ...value, codAvailable: e.target.checked })}
            className="h-3.5 w-3.5 accent-[#2D8C83]"
          />
          COD Allowed
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-xs font-semibold text-slate-600">
          Base Charge (৳)
          <input
            type="number"
            min={0}
            value={value.baseFeeBdt}
            onChange={(e) =>
              onChange({ ...value, baseFeeBdt: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 tabular-nums"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Extra per kg (৳)
          <input
            type="number"
            min={0}
            value={value.extraKgFeeBdt}
            onChange={(e) =>
              onChange({ ...value, extraKgFeeBdt: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 tabular-nums"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Delivery ETA
          <input
            value={value.etaLabel}
            onChange={(e) => onChange({ ...value, etaLabel: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          Label (EN)
          <input
            value={value.labelEn}
            onChange={(e) => onChange({ ...value, labelEn: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900"
          />
        </label>
      </div>
    </div>
  );
}

export function AdminSettingsPanel({
  initialSettings,
  secrets: initialSecrets,
  onSettingsChanged,
  onNotify,
}: AdminSettingsPanelProps) {
  const [section, setSection] = useState<SettingsSection>('delivery');
  const [draft, setDraft] = useState<StoreSettings>(() => structuredClone(initialSettings));
  const [secrets, setSecrets] = useState<SecretStatusItem[]>(initialSecrets);
  const [saving, setSaving] = useState(false);

  // Override builder
  const [ovDistrict, setOvDistrict] = useState('Barguna');
  const [ovLabel, setOvLabel] = useState('');
  const [ovBaseFee, setOvBaseFee] = useState('25');
  const [ovExtraKg, setOvExtraKg] = useState('10');
  const [ovEta, setOvEta] = useState('Same Day');
  const [ovOwnRider, setOvOwnRider] = useState(true);

  // District chip adder for Own Rider / Nearby Districts
  const [ownDistrictPick, setOwnDistrictPick] = useState('Barguna');
  const [nearbyDistrictPick, setNearbyDistrictPick] = useState('Patuakhali');

  // Live charge tester
  const [testDistrict, setTestDistrict] = useState(initialSettings.delivery.homeDistrict || 'Barguna');
  const [testWeight, setTestWeight] = useState('0.8');
  const [testSubtotal, setTestSubtotal] = useState('1000');
  const [testQuote, setTestQuote] = useState<DeliveryQuoteResult | null>(null);
  const [testingQuote, setTestingQuote] = useState(false);

  useEffect(() => {
    setDraft(structuredClone(initialSettings));
  }, [initialSettings]);

  useEffect(() => {
    setSecrets(initialSecrets);
  }, [initialSecrets]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await adminFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
      const json = (await res.json()) as {
        success?: boolean;
        settings?: StoreSettings;
        secrets?: SecretStatusItem[];
        data?: { settings?: StoreSettings; secrets?: SecretStatusItem[] };
        error?: { message?: string };
      };
      const nextSettings = json.data?.settings ?? json.settings;
      const nextSecrets = json.data?.secrets ?? json.secrets;
      if (!res.ok || !nextSettings) {
        onNotify(json.error?.message || 'Could not save settings.');
        return;
      }
      setDraft(nextSettings);
      if (Array.isArray(nextSecrets)) setSecrets(nextSecrets);
      onSettingsChanged(nextSettings);
      onNotify('All store settings saved & live across storefront.');
    } catch {
      onNotify('Network error while saving settings.');
    } finally {
      setSaving(false);
    }
  };

  const applyBargunaPreset = () => {
    setDraft((prev) => ({
      ...prev,
      delivery: {
        ...prev.delivery,
        homeDistrict: 'Barguna',
        ownDeliveryEnabled: true,
        ownDeliveryDistricts: ['Barguna'],
        ownDeliveryFeeBdt: 30,
        ownDeliveryExtraKgFeeBdt: 10,
        ownDeliveryEtaLabel: 'Same Day (2–6 Hours)',
        ownDeliveryCodAllowed: true,
        sameDistrictRule: {
          ...prev.delivery.sameDistrictRule,
          labelEn: 'Inside Barguna (Local)',
          labelBn: 'বরগুনার ভেতরে',
          baseFeeBdt: 30,
          extraKgFeeBdt: 10,
          etaLabel: 'Same Day',
          codAvailable: true,
        },
        nearbyDistricts: ['Patuakhali', 'Barishal', 'Jhalokati', 'Pirojpur'],
        nearbyZoneRule: {
          ...prev.delivery.nearbyZoneRule,
          labelEn: 'Nearby Barishal Division',
          labelBn: 'পার্শ্ববর্তী বরিশাল বিভাগ',
          baseFeeBdt: 80,
          extraKgFeeBdt: 20,
          etaLabel: '1–2 Days',
          codAvailable: true,
        },
        dhakaMetroRule: {
          ...prev.delivery.dhakaMetroRule,
          baseFeeBdt: 120,
          extraKgFeeBdt: 20,
          etaLabel: '2–3 Days',
        },
        outsideZoneRule: {
          ...prev.delivery.outsideZoneRule,
          baseFeeBdt: 130,
          extraKgFeeBdt: 20,
          etaLabel: '2–4 Days',
        },
      },
    }));
    setTestDistrict('Barguna');
    onNotify('Barguna preset loaded — click Save Settings to apply.');
  };

  const addOwnDistrict = () => {
    setDraft((prev) => ({
      ...prev,
      delivery: {
        ...prev.delivery,
        ownDeliveryDistricts: Array.from(new Set([...prev.delivery.ownDeliveryDistricts, ownDistrictPick])),
      },
    }));
  };

  const addNearbyDistrict = () => {
    setDraft((prev) => ({
      ...prev,
      delivery: {
        ...prev.delivery,
        nearbyDistricts: Array.from(new Set([...prev.delivery.nearbyDistricts, nearbyDistrictPick])),
      },
    }));
  };

  const addOverride = () => {
    const newItem: DistrictRateOverride = {
      id: `ov-${Date.now()}`,
      district: ovDistrict,
      label: ovLabel.trim() || `${ovDistrict} Local Rate`,
      baseFeeBdt: Math.max(0, Number(ovBaseFee) || 0),
      extraKgFeeBdt: Math.max(0, Number(ovExtraKg) || 0),
      etaLabel: ovEta.trim() || 'Same Day',
      useOwnRider: ovOwnRider,
      codAvailable: true,
    };
    setDraft((prev) => ({
      ...prev,
      delivery: {
        ...prev.delivery,
        districtOverrides: [
          ...prev.delivery.districtOverrides.filter((o) => o.district !== ovDistrict),
          newItem,
        ],
      },
    }));
    setOvLabel('');
  };

  const removeOverride = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      delivery: {
        ...prev.delivery,
        districtOverrides: prev.delivery.districtOverrides.filter((o) => o.id !== id),
      },
    }));
  };

  const runLiveQuoteTest = async () => {
    setTestingQuote(true);
    try {
      const qs = new URLSearchParams({
        district: testDistrict,
        weightKg: testWeight,
        subtotalBdt: testSubtotal,
      });
      const res = await fetch(`/api/v1/delivery/quote?${qs.toString()}`);
      const json = (await res.json()) as ApiEnvelope<DeliveryQuoteResult>;
      if (json.success && json.data) {
        setTestQuote(json.data);
      }
    } finally {
      setTestingQuote(false);
    }
  };

  const tabs: Array<{ id: SettingsSection; label: string; icon: typeof Store }> = [
    { id: 'store', label: 'Store Info', icon: Store },
    { id: 'delivery', label: 'Delivery & Own Rider', icon: MapPin },
    { id: 'couriers', label: 'Couriers & Live Rates', icon: Truck },
    { id: 'payments', label: 'Payments & Risk', icon: CreditCard },
    { id: 'policies', label: 'Policies & Content', icon: FileText },
    { id: 'secrets', label: 'Env & Secrets', icon: KeyRound },
  ];

  const sourceBadge = (src: DeliveryQuoteResult['courierOptions'][number]['source']) => {
    if (src === 'live_api') return { text: 'Live API', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (src === 'store_rule') return { text: 'Own Rider Rule', cls: 'bg-teal-50 text-[#2D8C83] border-teal-200' };
    if (src === 'static_rate_chart') return { text: 'Store Rate Chart', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    return { text: 'API Key Not Set (Using Store Rate)', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
  };

  return (
    <div className="space-y-5">
      {/* Header & Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Store Settings Console</h2>
          <p className="text-xs text-slate-500">
            Configure store identity, 64-district delivery charges, own local rider, couriers, payments, and policies.
          </p>
        </div>
        {section !== 'secrets' && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2D8C83] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#237068] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'border-[#2D8C83] bg-[#2D8C83] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* STORE INFO */}
      {section === 'store' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Brand Identity & Invoice Contact</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Store Name
              <input
                value={draft.store.storeName}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, storeName: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Promo Banner Coupon Code
              <input
                value={draft.store.promoBannerCoupon}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    store: { ...draft.store, promoBannerCoupon: e.target.value.toUpperCase() },
                  })
                }
                placeholder="FS100"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Tagline (English)
              <input
                value={draft.store.taglineEn}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, taglineEn: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Tagline (বাংলা)
              <input
                value={draft.store.taglineBn}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, taglineBn: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Helpline Phone
              <input
                value={draft.store.helplinePhone}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, helplinePhone: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              WhatsApp Number (with 880, digits only)
              <input
                value={draft.store.whatsappNumber}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, whatsappNumber: e.target.value } })}
                placeholder="8801711000222"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Support Email
              <input
                value={draft.store.supportEmail}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, supportEmail: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Business Hours
              <input
                value={draft.store.businessHours}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, businessHours: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Shop / Warehouse Address (EN)
              <input
                value={draft.store.addressEn}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, addressEn: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Shop / Warehouse Address (বাংলা)
              <input
                value={draft.store.addressBn}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, addressBn: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Trade License No (optional)
              <input
                value={draft.store.tradeLicenseNo}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, tradeLicenseNo: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Facebook Page URL (optional)
              <input
                value={draft.store.facebookPageUrl}
                onChange={(e) => setDraft({ ...draft, store: { ...draft.store, facebookPageUrl: e.target.value } })}
                placeholder="https://facebook.com/yourpage"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Meta (Facebook) Pixel ID
              <input
                value={draft.store.metaPixelId ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    store: { ...draft.store, metaPixelId: e.target.value.replace(/[^\d]/g, '') },
                  })
                }
                placeholder="e.g. 123456789012345"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Google Tag Manager (GTM) ID
              <input
                value={draft.store.gtmId ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    store: { ...draft.store, gtmId: e.target.value.trim().toUpperCase() },
                  })
                }
                placeholder="e.g. GTM-XXXXXXX"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              GA4 Measurement ID
              <input
                value={draft.store.ga4MeasurementId ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    store: { ...draft.store, ga4MeasurementId: e.target.value.trim().toUpperCase() },
                  })
                }
                placeholder="e.g. G-XXXXXXXXXX"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            Invoice Footer Note
            <textarea
              rows={2}
              value={draft.store.invoiceFooterNote}
              onChange={(e) => setDraft({ ...draft, store: { ...draft.store, invoiceFooterNote: e.target.value } })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        </div>
      )}

      {/* DELIVERY & OWN RIDER */}
      {section === 'delivery' && (
        <div className="space-y-5">
          {/* Home District + One-Click Barguna Preset */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Home District & Global Delivery Rules</h3>
                <p className="text-xs text-slate-500">
                  All {ALL_BD_DISTRICTS.length} Bangladesh districts supported. Set your dispatch hub (e.g. Barguna) and own local rider rate.
                </p>
              </div>
              <button
                type="button"
                onClick={applyBargunaPreset}
                className="rounded-xl border border-[#2D8C83] bg-teal-50 px-3.5 py-2 text-xs font-bold text-[#2D8C83] hover:bg-teal-100"
              >
                Load Barguna Local Preset (৳30)
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-4">
              <label className="block text-xs font-semibold text-slate-700">
                Store Home District
                <select
                  value={draft.delivery.homeDistrict}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: { ...draft.delivery, homeDistrict: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district} ({d.division})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Free Delivery Threshold (৳)
                <input
                  type="number"
                  min={0}
                  value={draft.delivery.freeDeliveryThresholdBdt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: {
                        ...draft.delivery,
                        freeDeliveryThresholdBdt: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Same-Day Cutoff Hour (0–23)
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={draft.delivery.sameDayCutoffHour}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: {
                        ...draft.delivery,
                        sameDayCutoffHour: Math.min(23, Math.max(0, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Estimated Courier COD Fee (%)
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  max={10}
                  value={draft.delivery.codChargePct}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: {
                        ...draft.delivery,
                        codChargePct: Math.min(10, Math.max(0, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleRow
                label="Free Delivery Threshold Enabled"
                hint={`Orders at or above ৳${draft.delivery.freeDeliveryThresholdBdt.toLocaleString()} get ৳0 delivery.`}
                checked={draft.delivery.freeDeliveryEnabled}
                onChange={(v) =>
                  setDraft({ ...draft, delivery: { ...draft.delivery, freeDeliveryEnabled: v } })
                }
              />
              <ToggleRow
                label="Open-Box Check Before Payment"
                hint="Allow customers to inspect parcels in front of the rider."
                checked={draft.delivery.openBoxCheckEnabled}
                onChange={(v) =>
                  setDraft({ ...draft, delivery: { ...draft.delivery, openBoxCheckEnabled: v } })
                }
              />
            </div>
          </div>

          {/* Own Local Rider Configuration */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Own Local Delivery Service / Rider</h3>
                <p className="text-xs text-slate-600">
                  Deliver inside your home district (e.g. Barguna) using your own rider at ৳20, ৳30, or any custom charge — 0% courier commission.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-sm font-bold text-slate-900 border border-teal-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.delivery.ownDeliveryEnabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: { ...draft.delivery, ownDeliveryEnabled: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-[#2D8C83]"
                />
                Enabled
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-4">
              <label className="block text-xs font-semibold text-slate-700">
                Local Rider Fee (৳)
                <input
                  type="number"
                  min={0}
                  value={draft.delivery.ownDeliveryFeeBdt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: {
                        ...draft.delivery,
                        ownDeliveryFeeBdt: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Extra per kg (৳)
                <input
                  type="number"
                  min={0}
                  value={draft.delivery.ownDeliveryExtraKgFeeBdt}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: {
                        ...draft.delivery,
                        ownDeliveryExtraKgFeeBdt: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                ETA Label
                <input
                  value={draft.delivery.ownDeliveryEtaLabel}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: { ...draft.delivery, ownDeliveryEtaLabel: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Display Name (EN)
                <input
                  value={draft.delivery.ownDeliveryLabelEn}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      delivery: { ...draft.delivery, ownDeliveryLabelEn: e.target.value },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700">Districts Covered by Own Rider</span>
              <div className="flex flex-wrap gap-2">
                {draft.delivery.ownDeliveryDistricts.map((dist) => (
                  <span
                    key={dist}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-bold text-[#2D8C83]"
                  >
                    {dist}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          delivery: {
                            ...draft.delivery,
                            ownDeliveryDistricts: draft.delivery.ownDeliveryDistricts.filter((d) => d !== dist),
                          },
                        })
                      }
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={`Remove ${dist}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={ownDistrictPick}
                  onChange={(e) => setOwnDistrictPick(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addOwnDistrict}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2D8C83] px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> Add District
                </button>
              </div>
            </div>
          </div>

          {/* Zone Rate Rules */}
          <div className="space-y-3">
            <h3 className="text-base font-bold text-slate-900">Zone Delivery Charges</h3>
            <ZoneRuleCard
              title="Home District Rule (if Own Rider disabled)"
              value={draft.delivery.sameDistrictRule}
              onChange={(next) =>
                setDraft({ ...draft, delivery: { ...draft.delivery, sameDistrictRule: next } })
              }
            />
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">Nearby Districts</span>
                <div className="flex gap-2">
                  <select
                    value={nearbyDistrictPick}
                    onChange={(e) => setNearbyDistrictPick(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  >
                    {sortedDistricts.map((d) => (
                      <option key={d.district} value={d.district}>
                        {d.district}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addNearbyDistrict}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-white"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {draft.delivery.nearbyDistricts.length === 0 && (
                  <span className="text-xs text-slate-400">No nearby districts selected yet.</span>
                )}
                {draft.delivery.nearbyDistricts.map((dist) => (
                  <span
                    key={dist}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    {dist}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          delivery: {
                            ...draft.delivery,
                            nearbyDistricts: draft.delivery.nearbyDistricts.filter((d) => d !== dist),
                          },
                        })
                      }
                      className="text-slate-400 hover:text-rose-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <ZoneRuleCard
                title="Nearby Districts Charge"
                value={draft.delivery.nearbyZoneRule}
                onChange={(next) =>
                  setDraft({ ...draft, delivery: { ...draft.delivery, nearbyZoneRule: next } })
                }
              />
            </div>
            <ZoneRuleCard
              title="Inside Dhaka Metro"
              value={draft.delivery.dhakaMetroRule}
              onChange={(next) =>
                setDraft({ ...draft, delivery: { ...draft.delivery, dhakaMetroRule: next } })
              }
            />
            <ZoneRuleCard
              title="Sub-Dhaka (Gazipur, Savar, Narayanganj, Manikganj, Munshiganj)"
              value={draft.delivery.subDhakaRule}
              onChange={(next) =>
                setDraft({ ...draft, delivery: { ...draft.delivery, subDhakaRule: next } })
              }
            />
            <ZoneRuleCard
              title="Outside / Rest of Bangladesh (All 64 Districts)"
              value={draft.delivery.outsideZoneRule}
              onChange={(next) =>
                setDraft({ ...draft, delivery: { ...draft.delivery, outsideZoneRule: next } })
              }
            />
          </div>

          {/* Per-District Custom Overrides */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Per-District Custom Rate Overrides</h3>
            <div className="grid gap-2 sm:grid-cols-6 items-end">
              <label className="text-xs font-semibold text-slate-600">
                District
                <select
                  value={ovDistrict}
                  onChange={(e) => setOvDistrict(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Label
                <input
                  value={ovLabel}
                  onChange={(e) => setOvLabel(e.target.value)}
                  placeholder="Town Special"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Base (৳)
                <input
                  type="number"
                  min={0}
                  value={ovBaseFee}
                  onChange={(e) => setOvBaseFee(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                +kg (৳)
                <input
                  type="number"
                  min={0}
                  value={ovExtraKg}
                  onChange={(e) => setOvExtraKg(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                ETA
                <input
                  value={ovEta}
                  onChange={(e) => setOvEta(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </label>
              <button
                type="button"
                onClick={addOverride}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#2D8C83] px-3 py-2 text-xs font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={ovOwnRider}
                onChange={(e) => setOvOwnRider(e.target.checked)}
                className="accent-[#2D8C83]"
              />
              Mark override as Own Local Rider
            </label>

            {draft.delivery.districtOverrides.length > 0 && (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {draft.delivery.districtOverrides.map((ov) => (
                  <div key={ov.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div>
                      <span className="font-bold text-slate-900">{ov.district}</span>
                      {ov.label && <span className="ml-2 text-slate-500">{ov.label}</span>}
                      {ov.useOwnRider && (
                        <span className="ml-2 rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#2D8C83]">
                          Own Rider
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="font-bold text-slate-900">৳{ov.baseFeeBdt}</span>
                      <span className="text-slate-500">+৳{ov.extraKgFeeBdt}/kg</span>
                      <span className="text-slate-500">{ov.etaLabel}</span>
                      <button
                        type="button"
                        onClick={() => removeOverride(ov.id)}
                        className="text-rose-600 hover:text-rose-800"
                        aria-label={`Remove override for ${ov.district}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Delivery Charge & Courier Quote Tester */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Test Delivery Charge & Courier Quotes</h3>
              <p className="text-xs text-slate-500">
                Tests currently <strong>saved</strong> store settings + live Pathao/RedX APIs when keys & IDs are configured.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-4 items-end">
              <label className="text-xs font-semibold text-slate-700">
                District
                <select
                  value={testDistrict}
                  onChange={(e) => setTestDistrict(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {sortedDistricts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Weight (kg)
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={testWeight}
                  onChange={(e) => setTestWeight(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Subtotal (৳)
                <input
                  type="number"
                  min="0"
                  value={testSubtotal}
                  onChange={(e) => setTestSubtotal(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </label>
              <button
                type="button"
                disabled={testingQuote}
                onClick={() => void runLiveQuoteTest()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${testingQuote ? 'animate-spin' : ''}`} />
                Check Quote
              </button>
            </div>

            {testQuote && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <span className="font-bold text-slate-900">{testQuote.district}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-600">{testQuote.zoneLabel}</span>
                  </div>
                  <div className="font-extrabold text-[#2D8C83] tabular-nums">
                    Checkout Fee: {testQuote.isFreeDelivery ? 'FREE (৳0)' : formatBdt(testQuote.deliveryFeeBdt)}
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {(testQuote.courierOptions ?? []).map((opt) => {
                    const badge = sourceBadge(opt.source);
                    return (
                      <div key={opt.provider} className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{opt.label}</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                            {badge.text}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between text-xs tabular-nums">
                          <span className="font-bold text-slate-900">
                            {opt.deliveryChargeBdt === null ? 'N/A' : formatBdt(opt.deliveryChargeBdt)}
                            {opt.codChargeBdt ? ` (+৳${opt.codChargeBdt} COD)` : ''}
                          </span>
                          <span className="text-slate-500">{opt.etaLabel}</span>
                        </div>
                        <p className="text-[11px] text-slate-500">{opt.note}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* COURIERS & LIVE RATES */}
      {section === 'couriers' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Courier Providers & Live Charge Quote Support</h3>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 space-y-1">
            <p className="font-bold">Official API Quote Support Summary:</p>
            <p>• <strong>Pathao Hermes API</strong> (<code className="font-mono">POST /aladdin/api/v1/merchant/price-plan</code>) — Returns live delivery charge & COD %. Needs <code className="font-mono">PATHAO_ACCESS_TOKEN</code> + Store ID.</p>
            <p>• <strong>RedX Open API</strong> (<code className="font-mono">GET /v1.0.0-beta/charge/charge_calculator</code>) — Returns live delivery & COD charge. Needs <code className="font-mono">REDX_API_TOKEN</code> + Pickup Area ID.</p>
            <p>• <strong>Steadfast Packzy V1</strong> — No pre-order quote endpoint exists in V1 (only <code className="font-mono">/create_order</code> & <code className="font-mono">/get_balance</code>). Always displays your configured store zone rates.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <ToggleRow
              label="Enable Own Local Rider"
              checked={draft.couriers.enableOwnRider}
              onChange={(v) => setDraft({ ...draft, couriers: { ...draft.couriers, enableOwnRider: v } })}
            />
            <ToggleRow
              label="Enable Steadfast Courier"
              checked={draft.couriers.enableSteadfast}
              onChange={(v) => setDraft({ ...draft, couriers: { ...draft.couriers, enableSteadfast: v } })}
            />
            <ToggleRow
              label="Enable Pathao Courier"
              checked={draft.couriers.enablePathao}
              onChange={(v) => setDraft({ ...draft, couriers: { ...draft.couriers, enablePathao: v } })}
            />
            <ToggleRow
              label="Enable RedX Courier"
              checked={draft.couriers.enableRedx}
              onChange={(v) => setDraft({ ...draft, couriers: { ...draft.couriers, enableRedx: v } })}
            />
            <ToggleRow
              label="Use Live Courier Quote APIs When Configured"
              hint="Calls Pathao / RedX quote APIs server-side with automatic fallback to store zone rates."
              checked={draft.couriers.liveChargeQuoteEnabled}
              onChange={(v) =>
                setDraft({ ...draft, couriers: { ...draft.couriers, liveChargeQuoteEnabled: v } })
              }
            />
            <label className="block rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs font-semibold text-slate-700">
              Default Dispatch Provider
              <select
                value={draft.couriers.defaultProvider}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    couriers: {
                      ...draft.couriers,
                      defaultProvider: e.target.value as StoreSettings['couriers']['defaultProvider'],
                    },
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="own_rider">Own Local Rider</option>
                <option value="steadfast">Steadfast Courier</option>
                <option value="pathao">Pathao Courier</option>
                <option value="redx">RedX Courier</option>
              </select>
            </label>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              Pathao Store ID (numeric, non-secret)
              <input
                value={draft.couriers.pathaoStoreId}
                onChange={(e) =>
                  setDraft({ ...draft, couriers: { ...draft.couriers, pathaoStoreId: e.target.value } })
                }
                placeholder="e.g. 142850"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              RedX Pickup Area ID (numeric, non-secret)
              <input
                value={draft.couriers.redxPickupAreaId}
                onChange={(e) =>
                  setDraft({ ...draft, couriers: { ...draft.couriers, redxPickupAreaId: e.target.value } })
                }
                placeholder="e.g. 1"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {/* PAYMENTS & RISK */}
      {section === 'payments' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Payment Methods, MFS Numbers & COD Risk Rules</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <ToggleRow
              label="Cash on Delivery (COD)"
              checked={draft.payments.codEnabled}
              onChange={(v) => setDraft({ ...draft, payments: { ...draft.payments, codEnabled: v } })}
            />
            <ToggleRow
              label="Partial COD (Advance Delivery Fee)"
              checked={draft.payments.partialCodEnabled}
              onChange={(v) =>
                setDraft({ ...draft, payments: { ...draft.payments, partialCodEnabled: v } })
              }
            />
            <ToggleRow
              label="bKash Payment"
              checked={draft.payments.bkashEnabled}
              onChange={(v) => setDraft({ ...draft, payments: { ...draft.payments, bkashEnabled: v } })}
            />
            <ToggleRow
              label="Nagad Payment"
              checked={draft.payments.nagadEnabled}
              onChange={(v) => setDraft({ ...draft, payments: { ...draft.payments, nagadEnabled: v } })}
            />
            <ToggleRow
              label="SSLCommerz (Card / Netbanking)"
              checked={draft.payments.sslcommerzEnabled}
              onChange={(v) =>
                setDraft({ ...draft, payments: { ...draft.payments, sslcommerzEnabled: v } })
              }
            />
            <ToggleRow
              label="Allow Guest Checkout"
              checked={draft.payments.guestCheckoutEnabled}
              onChange={(v) =>
                setDraft({ ...draft, payments: { ...draft.payments, guestCheckoutEnabled: v } })
              }
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-700">
              Prepaid Discount (৳)
              <input
                type="number"
                min={0}
                value={draft.payments.prepaidDiscountBdt}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: { ...draft.payments, prepaidDiscountBdt: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Partial COD Advance Mode
              <select
                value={draft.payments.partialCodAdvanceMode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: {
                      ...draft.payments,
                      partialCodAdvanceMode: e.target.value === 'fixed_amount' ? 'fixed_amount' : 'delivery_fee',
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="delivery_fee">Exact Delivery Fee</option>
                <option value="fixed_amount">Fixed Amount (৳)</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Fixed Partial Advance (৳)
              <input
                type="number"
                min={0}
                value={draft.payments.partialCodFixedAdvanceBdt}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: {
                      ...draft.payments,
                      partialCodFixedAdvanceBdt: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Public bKash Number (Send Money / Merchant)
              <input
                value={draft.payments.bkashMerchantNumber}
                onChange={(e) =>
                  setDraft({ ...draft, payments: { ...draft.payments, bkashMerchantNumber: e.target.value } })
                }
                placeholder="017XXXXXXXX"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Public Nagad Number (Send Money / Merchant)
              <input
                value={draft.payments.nagadMerchantNumber}
                onChange={(e) =>
                  setDraft({ ...draft, payments: { ...draft.payments, nagadMerchantNumber: e.target.value } })
                }
                placeholder="017XXXXXXXX"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Min Order Amount (৳)
              <input
                type="number"
                min={0}
                value={draft.payments.minOrderBdt}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: { ...draft.payments, minOrderBdt: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Max COD Order Limit (৳)
              <input
                type="number"
                min={0}
                value={draft.payments.maxCodOrderBdt}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: { ...draft.payments, maxCodOrderBdt: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Auto Partial-COD Above (৳)
              <input
                type="number"
                min={0}
                value={draft.payments.riskAutoPartialAboveBdt}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: {
                      ...draft.payments,
                      riskAutoPartialAboveBdt: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Risk Success Rate Threshold (%)
              <input
                type="number"
                min={0}
                max={100}
                value={draft.payments.riskSuccessRateThresholdPct}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: {
                      ...draft.payments,
                      riskSuccessRateThresholdPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ToggleRow
              label="Enable COD Risk Assessment"
              checked={draft.payments.codRiskCheckEnabled}
              onChange={(v) =>
                setDraft({ ...draft, payments: { ...draft.payments, codRiskCheckEnabled: v } })
              }
            />
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.payments.vatEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, payments: { ...draft.payments, vatEnabled: e.target.checked } })
                  }
                  className="h-4 w-4 accent-[#2D8C83]"
                />
                Apply VAT / Tax (%)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step="0.5"
                value={draft.payments.vatPct}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    payments: { ...draft.payments, vatPct: Math.min(30, Math.max(0, Number(e.target.value) || 0)) },
                  })
                }
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums"
              />
            </div>
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            Checkout Payment Instruction Note
            <textarea
              rows={2}
              value={draft.payments.paymentInstructionNote}
              onChange={(e) =>
                setDraft({ ...draft, payments: { ...draft.payments, paymentInstructionNote: e.target.value } })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        </div>
      )}

      {/* POLICIES & CONTENT */}
      {section === 'policies' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Storefront Policies, SEO & Notifications</h3>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-700">
              Default Storefront Language
              <select
                value={draft.policies.defaultLocale}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    policies: { ...draft.policies, defaultLocale: e.target.value === 'bn' ? 'bn' : 'en' },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="en">English</option>
                <option value="bn">বাংলা (Bengali)</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Return / Exchange Window (Days)
              <input
                type="number"
                min={0}
                max={60}
                value={draft.policies.returnWindowDays}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    policies: { ...draft.policies, returnWindowDays: Math.max(0, Number(e.target.value) || 0) },
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              SEO Page Title
              <input
                value={draft.policies.metaTitle}
                onChange={(e) => setDraft({ ...draft, policies: { ...draft.policies, metaTitle: e.target.value } })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            SEO Meta Description
            <textarea
              rows={2}
              value={draft.policies.metaDescription}
              onChange={(e) =>
                setDraft({ ...draft, policies: { ...draft.policies, metaDescription: e.target.value } })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <ToggleRow
              label="Top Announcement Bar Enabled"
              checked={draft.policies.announcementBarEnabled}
              onChange={(v) =>
                setDraft({ ...draft, policies: { ...draft.policies, announcementBarEnabled: v } })
              }
            />
            <label className="block text-xs font-semibold text-slate-700">
              Announcement Bar Text
              <input
                value={draft.policies.announcementBarText}
                onChange={(e) =>
                  setDraft({ ...draft, policies: { ...draft.policies, announcementBarText: e.target.value } })
                }
                placeholder="Eid Special: Free delivery inside Barguna!"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-700">
              About Us Summary
              <textarea
                rows={3}
                value={draft.policies.aboutSummary}
                onChange={(e) =>
                  setDraft({ ...draft, policies: { ...draft.policies, aboutSummary: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Return & Exchange Policy
              <textarea
                rows={3}
                value={draft.policies.exchangePolicySummary}
                onChange={(e) =>
                  setDraft({ ...draft, policies: { ...draft.policies, exchangePolicySummary: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Privacy Policy
              <textarea
                rows={3}
                value={draft.policies.privacyPolicySummary}
                onChange={(e) =>
                  setDraft({ ...draft, policies: { ...draft.policies, privacyPolicySummary: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Terms & Conditions
              <textarea
                rows={3}
                value={draft.policies.termsSummary}
                onChange={(e) =>
                  setDraft({ ...draft, policies: { ...draft.policies, termsSummary: e.target.value } })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <ToggleRow
              label="SMS Order Confirmation Alerts"
              hint="Requires SMS_API_KEY & SMS_SENDER_ID configured in Secrets."
              checked={draft.policies.smsOrderConfirmEnabled}
              onChange={(v) =>
                setDraft({ ...draft, policies: { ...draft.policies, smsOrderConfirmEnabled: v } })
              }
            />
            <ToggleRow
              label="SMS Courier Tracking Alerts"
              hint="Requires active SMS gateway credentials in Secrets."
              checked={draft.policies.smsTrackingEnabled}
              onChange={(v) =>
                setDraft({ ...draft, policies: { ...draft.policies, smsTrackingEnabled: v } })
              }
            />
          </div>
        </div>
      )}

      {/* READ-ONLY ENV & SECRETS READINESS */}
      {section === 'secrets' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Server Environment & Secrets Readiness (Read-Only)</h3>
            <p className="text-xs text-slate-500">
              For security, private API keys, passwords, and tokens are never stored in browser settings or entered in this UI. Add them in your hosting environment variables / Secrets panel and restart the server.
            </p>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase tracking-wide">
                <tr>
                  <th className="px-3 py-2.5">Group</th>
                  <th className="px-3 py-2.5">Environment Variable</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {secrets.map((item) => (
                  <tr key={item.envKey} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-semibold text-slate-700">{item.group}</td>
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900">{item.envKey}</td>
                    <td className="px-3 py-2.5">
                      {item.configured ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Configured
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                          <XCircle className="h-3.5 w-3.5" /> Not Set
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{item.purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
