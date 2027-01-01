import { useState } from 'react';
import { PackageCheck, Phone, Search, ShieldCheck, Truck } from 'lucide-react';
import { formatBdt } from '../shared/bd';
import type { PublicOrderTrackingRecord } from '../shared/types';

interface OrderTrackingViewProps {
  initialQuery?: string;
}

const PIPELINE = [
  'pending_call',
  'confirmed',
  'packed',
  'dispatched',
  'delivered',
] as const;

export function OrderTrackingView({ initialQuery = '' }: OrderTrackingViewProps) {
  const [orderNo, setOrderNo] = useState(initialQuery);
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<PublicOrderTrackingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runSearch = async () => {
    const trimmedOrder = orderNo.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedOrder || !trimmedPhone) {
      setErrorMsg('Please enter both your Order Number and your 11-digit BD phone number.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setSearched(true);
    try {
      const qs = new URLSearchParams({ orderNo: trimmedOrder, phone: trimmedPhone });
      const res = await fetch(`/api/v1/orders/track?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error?.message ?? json?.message ?? 'Order not found for those details.');
        setResult(null);
        return;
      }
      const orderData = json?.data?.order ?? json?.data ?? json?.order ?? json;
      setResult(orderData as PublicOrderTrackingRecord);
    } catch {
      setErrorMsg('Network error looking up order. Please try again.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const currentIdx = result
    ? PIPELINE.indexOf(result.status as (typeof PIPELINE)[number])
    : -1;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#11222B]">Track Your Order</h1>
            <p className="text-sm text-[#5A6D78] mt-1">
              Enter your Order Number and the 11-digit Bangladesh mobile number used at checkout to verify and view live delivery status.
            </p>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#06718B] bg-[#E6F4F7] px-3 py-1.5 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            Privacy Protected
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <div className="relative sm:col-span-5">
            <Search className="w-4 h-4 text-[#7B8E99] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              placeholder="Order No (e.g. FSM-2026-1001)"
              required
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
            />
          </div>
          <div className="relative sm:col-span-5">
            <Phone className="w-4 h-4 text-[#7B8E99] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="BD Phone (017XXXXXXXX)"
              required
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-[#D5DFE6] focus:outline-none focus:border-[#06718B]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="sm:col-span-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? 'Checking...' : 'Track'}
          </button>
        </form>
        {errorMsg && <p className="text-xs font-medium text-[#CF2345]">{errorMsg}</p>}
      </div>

      {searched && !result && !loading && !errorMsg && (
        <div className="bg-white rounded-xl border border-[#E4EBF0] p-8 text-center text-sm text-[#5A6D78]">
          No matching order found for <strong className="text-[#11222B]">{orderNo}</strong>.
        </div>
      )}

      {result && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF3F6] pb-4">
            <div>
              <div className="font-mono text-base font-bold text-[#11222B]">{result.orderNo}</div>
              <div className="text-xs text-[#5A6D78] mt-0.5">
                {result.customerName} · {result.district} ·{' '}
                <span className="font-mono">{result.maskedPhone}</span>
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-base font-bold text-[#CF2345]">{formatBdt(result.totalBdt)}</div>
              <div className="text-xs text-[#06718B] font-medium capitalize">
                {result.status.replaceAll('_', ' ')} ·{' '}
                <span className="text-[#5A6D78]">
                  {(result.paymentStatus ?? 'pending').replaceAll('_', ' ')}
                </span>
              </div>
            </div>
          </div>

          {(result.courierProvider || result.consignmentId) && (
            <div className="flex items-center gap-2 text-xs text-[#425560] bg-[#F4F6F8] px-4 py-2.5 rounded-lg">
              <Truck className="w-4 h-4 text-[#06718B]" />
              <span>
                Courier:{' '}
                <strong className="uppercase">{result.courierProvider ?? 'Assigned'}</strong> ·
                Tracking{' '}
                <span className="font-mono font-semibold text-[#11222B]">
                  {result.consignmentId}
                </span>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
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
            {result.items.map((item) => (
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
      )}
    </div>
  );
}
