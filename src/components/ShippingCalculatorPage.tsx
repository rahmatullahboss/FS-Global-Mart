import { useEffect, useState } from 'react';
import { Calculator, CheckCircle2, RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import {
  ALL_BD_DISTRICTS,
  buildPublicZoneSummary,
  resolveDeliveryRate,
} from '../shared/settings';
import type { ApiEnvelope, DeliveryQuoteResult, StoreSettings } from '../shared/types';

const sortedDistricts = [...ALL_BD_DISTRICTS].sort((a, b) =>
  a.district.localeCompare(b.district)
);

export function ShippingCalculatorPage({ settings }: { settings: StoreSettings }) {
  const [district, setDistrict] = useState(settings.delivery.homeDistrict || 'Dhaka');
  const [weightKg, setWeightKg] = useState('0.8');
  const [subtotalBdt, setSubtotalBdt] = useState('1800');
  const [quote, setQuote] = useState<DeliveryQuoteResult | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);

  const estimate = resolveDeliveryRate({
    district,
    weightKg: Number(weightKg) || 0.5,
    subtotalBdt: Number(subtotalBdt) || 0,
    settings,
  });
  const zoneRows = buildPublicZoneSummary(settings);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingQuote(true);
      try {
        const qs = new URLSearchParams({
          district,
          weightKg: String(Math.max(0.1, Number(weightKg) || 0.5)),
          subtotalBdt: String(Math.max(0, Number(subtotalBdt) || 0)),
        });
        const res = await fetch(`/api/v1/delivery/quote?${qs.toString()}`, {
          signal: controller.signal,
        });
        const json = (await res.json()) as ApiEnvelope<DeliveryQuoteResult>;
        if (json.success && json.data) setQuote(json.data);
      } catch {
        // Ignore abort errors
      } finally {
        setLoadingQuote(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [district, weightKg, subtotalBdt, settings.updatedAt]);

  const badgeLabel = (src: DeliveryQuoteResult['courierOptions'][number]['source']) => {
    if (src === 'live_api') return { text: 'Live API', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    if (src === 'store_rule') return { text: 'Own Local Rider', cls: 'bg-teal-50 text-[#06718B] border-teal-200' };
    if (src === 'static_rate_chart') return { text: 'Store Rate Chart', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
    return { text: 'Store Rate (API Pending)', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="border-b border-[#E4EBF0] pb-4 space-y-1">
        <h1 className="text-2xl font-bold text-[#11222B]">
          Local Delivery Charges &amp; Courier Policy
        </h1>
        <p className="text-xs sm:text-sm text-[#5A6D78] max-w-3xl">
          Fast nationwide delivery from our {settings.delivery.homeDistrict} dispatch hub across all {ALL_BD_DISTRICTS.length} Bangladesh districts.
          {settings.delivery.openBoxCheckEnabled ? ' Open-box parcel inspection available on Cash on Delivery.' : ''}
          {settings.delivery.freeDeliveryEnabled && settings.delivery.freeDeliveryThresholdBdt > 0
            ? ` Free delivery on orders above ${formatBdt(settings.delivery.freeDeliveryThresholdBdt)}.`
            : ''}
        </p>
      </div>

      {/* Interactive Local Delivery Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start min-w-0">
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 sm:p-6 space-y-4 min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-[#06718B]">
            <Calculator className="w-4 h-4 shrink-0" />
            Bangladesh Delivery Fee Estimator (All 64 Districts)
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1 min-w-0">
              <label htmlFor="calc-dist" className="font-semibold text-[#2B3E48]">Delivery District</label>
              <select
                id="calc-dist"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-[#D5DFE6] bg-white"
              >
                {sortedDistricts.map((d) => (
                  <option key={d.district} value={d.district}>
                    {d.district} ({d.division})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="calc-weight" className="font-semibold text-[#2B3E48]">Parcel Weight (kg)</label>
              <input
                id="calc-weight"
                type="number"
                step="0.1"
                min="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="calc-sub" className="font-semibold text-[#2B3E48]">Order Value (BDT)</label>
              <input
                id="calc-sub"
                type="number"
                step="100"
                min="0"
                value={subtotalBdt}
                onChange={(e) => setSubtotalBdt(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D5DFE6] tabular-nums"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 pt-2 text-xs">
            {[
              {
                icon: Truck,
                title: 'Same/Next Day Dispatch',
                desc: `Orders confirmed before ${settings.delivery.sameDayCutoffHour}:00 leave our ${settings.delivery.homeDistrict} hub the same day.`,
              },
              {
                icon: ShieldCheck,
                title: settings.delivery.openBoxCheckEnabled ? 'Open-Box Inspection' : 'Safe Doorstep Delivery',
                desc: settings.delivery.openBoxCheckEnabled
                  ? 'Check color, size, and condition in front of the delivery rider.'
                  : 'Sealed parcel handover at your doorstep across all 64 districts.',
              },
              {
                icon: RefreshCw,
                title: `${settings.policies.returnWindowDays}-Day Size Exchange`,
                desc: 'Easy doorstep exchange across all 64 districts for unworn items.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="p-3.5 rounded-xl bg-[#F4F8FA] space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-[#11222B]">
                    <Icon className="w-4 h-4 text-[#06718B]" />
                    <span>{item.title}</span>
                  </div>
                  <p className="text-[11px] text-[#5A6D78] leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="bg-[#06586D] text-white rounded-2xl p-6 space-y-4">
          <div className="text-xs text-[#BFE9F2]">Estimated Delivery Charge ({district})</div>
          <div className="text-4xl font-bold tabular-nums">
            {estimate.isFreeDelivery ? 'FREE' : formatBdt(estimate.totalFeeBdt)}
          </div>
          {estimate.isFreeDelivery && (
            <div className="inline-flex items-center gap-1.5 text-xs text-emerald-200 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Free Delivery applied above {formatBdt(settings.delivery.freeDeliveryThresholdBdt)}
            </div>
          )}
          <div className="space-y-2 text-xs text-[#DCEEF2] border-t border-white/20 pt-3 tabular-nums">
            <div className="flex justify-between gap-2">
              <span>Delivery zone</span>
              <span className="font-semibold text-white text-right">{estimate.labelEn}</span>
            </div>
            <div className="flex justify-between">
              <span>Base fee (up to 1 kg)</span>
              <span className="font-semibold text-white">{formatBdt(estimate.baseFeeBdt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Extra weight charge</span>
              <span className="font-semibold text-white">{formatBdt(estimate.extraWeightFeeBdt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Estimated delivery</span>
              <span className="font-semibold text-white">{estimate.etaLabel}</span>
            </div>
            <div className="flex justify-between">
              <span>Cash on Delivery</span>
              <span className="font-semibold text-white">{estimate.codAvailable ? 'Available' : 'Prepaid Only'}</span>
            </div>
          </div>
        </aside>
      </div>

      {/* Live Courier Charge Comparison */}
      {quote && Array.isArray(quote.courierOptions) && quote.courierOptions.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#11222B]">
              Courier Options for {district}
            </h2>
            {loadingQuote && <span className="text-xs text-[#5A6D78]">Refreshing quotes...</span>}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {quote.courierOptions.map((opt) => {
              const badge = badgeLabel(opt.source);
              return (
                <div key={opt.provider} className="bg-white rounded-2xl border border-[#E4EBF0] p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-[#11222B]">{opt.label}</span>
                  </div>
                  <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                    {badge.text}
                  </span>
                  <div className="text-2xl font-extrabold text-[#06718B] tabular-nums">
                    {opt.deliveryChargeBdt === null ? 'N/A' : formatBdt(opt.deliveryChargeBdt)}
                  </div>
                  <div className="text-[11px] text-[#5A6D78] tabular-nums">
                    ETA: {opt.etaLabel}
                    {opt.codChargeBdt ? ` · Est. COD fee ${formatBdt(opt.codChargeBdt)}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Zone Rate Table */}
      <section className="bg-white rounded-2xl border border-[#E4EBF0] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E4EBF0]">
          <h2 className="text-base font-bold text-[#11222B]">Zone-Wise Local Delivery Rates</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F4F8FA] text-[#11222B]">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Zone</th>
                <th className="px-4 py-3 text-right font-semibold">Base Fee (1 kg)</th>
                <th className="px-4 py-3 text-right font-semibold">Per Extra kg</th>
                <th className="px-4 py-3 text-left font-semibold">Delivery Time</th>
                <th className="px-4 py-3 text-left font-semibold">COD</th>
                <th className="px-4 py-3 text-left font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6] tabular-nums">
              {zoneRows.map((rule) => (
                <tr key={rule.key} className="hover:bg-[#F8FAFB]">
                  <td className="px-4 py-3 font-semibold text-[#11222B]">{rule.labelEn}</td>
                  <td className="px-4 py-3 text-right font-bold text-[#06718B]">{formatBdt(rule.baseFeeBdt)}</td>
                  <td className="px-4 py-3 text-right text-[#11222B]">+{formatBdt(rule.extraKgFeeBdt)}</td>
                  <td className="px-4 py-3 text-[#425560] whitespace-nowrap">{rule.etaLabel}</td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap text-emerald-700">
                    {rule.codAvailable ? 'Available' : 'Prepaid'}
                  </td>
                  <td className="px-4 py-3 text-[#5A6D78] min-w-[220px]">{rule.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
