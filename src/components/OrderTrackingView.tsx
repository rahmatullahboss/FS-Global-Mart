import { useEffect, useState } from 'react';
import { PackageCheck, Search, Truck } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { ApiEnvelope, PublicOrderTrackingRecord } from '../shared/types';

interface OrderTrackingViewProps {
  initialQuery?: string;
}

const PIPELINE = [
  'pending',
  'call_confirmed',
  'processing',
  'packed',
  'handed_to_courier',
  'in_transit',
  'delivered',
] as const;

export function OrderTrackingView({ initialQuery = '' }: OrderTrackingViewProps) {
  const [query, setQuery] = useState(initialQuery || 'FSM-2026-1042');
  const [results, setResults] = useState<PublicOrderTrackingRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSearch = async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setLoading(true);
    setErrorMsg(null);
    setSearched(true);
    try {
      const res = await fetch(`/api/v1/orders/track?q=${encodeURIComponent(trimmed)}`);
      const json = (await res.json()) as ApiEnvelope<PublicOrderTrackingRecord[]>;
      if (!json.success || !json.data) {
        setErrorMsg(json.error?.message ?? 'Unable to lookup order.');
        setResults([]);
        return;
      }
      setResults(json.data);
    } catch {
      setErrorMsg('Network error looking up order.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      void runSearch(initialQuery);
    } else {
      void runSearch('FSM-2026-1042');
    }
  }, [initialQuery]);

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
        <div>
          <h1 className="text-xl font-bold text-[#11222B]">Track Your Order</h1>
          <p className="text-sm text-[#5A6D78] mt-1">
            Enter your order number (e.g. FSM-2026-1041, FSM-2026-1042) or 11-digit BD phone number. Phone numbers and street addresses are masked on public tracking.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#7B8E99] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Order No or 017XXXXXXXX"
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] whitespace-nowrap"
          >
            {loading ? 'Checking...' : 'Track'}
          </button>
        </form>
        {errorMsg && <p className="text-xs text-rose-700">{errorMsg}</p>}
      </div>

      {searched && results.length === 0 && !loading && (
        <div className="bg-white rounded-xl border border-[#E4EBF0] p-8 text-center text-sm text-[#5A6D78]">
          No matching orders found for <strong className="text-[#11222B]">{query}</strong>.
        </div>
      )}

      {results.map((order) => {
        const currentIdx = PIPELINE.indexOf(order.status as (typeof PIPELINE)[number]);
        return (
          <div
            key={order.id}
            className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF3F6] pb-4">
              <div>
                <div className="font-mono text-base font-bold text-[#11222B]">
                  {order.orderNo}
                </div>
                <div className="text-xs text-[#5A6D78] mt-0.5">
                  {order.customerName} · {order.upazila}, {order.district} ·{' '}
                  <span className="font-mono">{order.maskedPhone}</span>
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-base font-bold text-[#CF2345]">{formatBdt(order.totalBdt)}</div>
                <div className="text-xs text-[#06718B] font-medium capitalize">
                  {order.status.replaceAll('_', ' ')} ·{' '}
                  <span className="text-[#5A6D78]">
                    {order.paymentStatus.replaceAll('_', ' ')}
                  </span>
                </div>
              </div>
            </div>

            {order.courierProvider && order.consignmentId && (
              <div className="flex items-center gap-2 text-xs text-[#425560] bg-[#F4F6F8] px-4 py-2.5 rounded-lg">
                <Truck className="w-4 h-4 text-[#06718B]" />
                <span>
                  Courier: <strong className="uppercase">{order.courierProvider}</strong> · Consignment{' '}
                  <span className="font-mono font-semibold text-[#11222B]">{order.consignmentId}</span>
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {PIPELINE.map((step, idx) => {
                const done = currentIdx >= idx;
                return (
                  <div
                    key={step}
                    className={`rounded-lg p-2.5 text-center text-[11px] font-medium border ${
                      done
                        ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B]'
                        : 'bg-[#F8FAFC] border-[#E4EBF0] text-[#7B8E99]'
                    }`}
                  >
                    <PackageCheck className="w-3.5 h-3.5 mx-auto mb-1" />
                    <span className="capitalize">{step.replaceAll('_', ' ')}</span>
                  </div>
                );
              })}
            </div>

            <div className="divide-y divide-[#EEF3F6] text-xs">
              {order.items.map((item) => (
                <div key={item.variantId} className="flex justify-between py-2">
                  <span className="text-[#11222B]">
                    {item.titleEn} ({item.variantLabel}) × {item.qty}
                  </span>
                  <span className="font-semibold tabular-nums text-[#11222B]">
                    {formatBdt(item.unitPriceBdt * item.qty - (item.comboDiscountBdt ?? 0))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
