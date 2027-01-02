import { useEffect, useState } from 'react';
import { LogIn, PackageCheck, Phone, Search, ShieldCheck, Truck, UserPlus } from 'lucide-react';
import { apiHeaders } from '../lib/clientStore';
import { formatBdt } from '../shared/bd';
import type {
  ApiEnvelope,
  OrderRecord,
  PublicOrderTrackingRecord,
  UserAccount,
} from '../shared/types';

interface OrderTrackingViewProps {
  initialQuery?: string;
  user?: UserAccount | null;
  onNavigate?: (path: string) => void;
}

const PIPELINE = [
  { key: 'pending', label: 'Order Placed' },
  { key: 'call_confirmed', label: 'Confirmed' },
  { key: 'packed', label: 'Packed' },
  { key: 'handed_to_courier', label: 'In Delivery' },
  { key: 'delivered', label: 'Delivered' },
] as const;

function getPipelineIndex(status: string): number {
  if (status === 'pending' || status === 'no_answer' || status === 'hold') return 0;
  if (status === 'call_confirmed' || status === 'processing') return 1;
  if (status === 'packed') return 2;
  if (status === 'handed_to_courier' || status === 'in_transit') return 3;
  if (status === 'delivered' || status === 'partial_delivered') return 4;
  return -1;
}

export function OrderTrackingView({
  initialQuery = '',
  user = null,
  onNavigate,
}: OrderTrackingViewProps) {
  const [orderNo, setOrderNo] = useState(initialQuery);
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<PublicOrderTrackingRecord | OrderRecord | null>(null);
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [loadingMyOrders, setLoadingMyOrders] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setMyOrders([]);
      return;
    }
    let active = true;
    setLoadingMyOrders(true);
    fetch('/api/v1/account', { headers: apiHeaders() })
      .then((r) => r.json())
      .then((json: ApiEnvelope<{ orders: OrderRecord[] }>) => {
        if (!active || !json.success || !json.data) return;
        const orders = json.data.orders ?? [];
        setMyOrders(orders);
        if (orders[0] && !searched) {
          setResult(orders[0]);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingMyOrders(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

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

  const currentIdx = result ? getPipelineIndex(result.status) : -1;
  const displayPhone =
    result && 'maskedPhone' in result ? result.maskedPhone : result ? result.phone : '';

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[#11222B]">Track Your Order</h1>
            <p className="text-sm text-[#5A6D78] mt-1">
              {user
                ? 'Your recent orders are loaded below automatically. You can also search any order using Order Number and phone number.'
                : 'Enter your Order Number and the 11-digit Bangladesh mobile number used at checkout, or sign in to view your orders automatically.'}
            </p>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#06718B] bg-[#E6F4F7] px-3 py-1.5 rounded-full shrink-0">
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

      {/* Logged-out prompt for easy one-click tracking */}
      {!user && onNavigate && (
        <div className="bg-[#F4FAFC] rounded-2xl border border-[#CBE4EA] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-[#11222B]">
              Want automatic order tracking?
            </h2>
            <p className="text-xs text-[#5A6D78]">
              Sign in or create an account to see all your orders and delivery updates automatically without typing order numbers.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/account')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055B70]"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/account')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-[#06718B] text-[#06718B] text-xs font-semibold hover:bg-[#E6F4F7]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Create Account
            </button>
          </div>
        </div>
      )}

      {/* Logged-in automatic order list */}
      {user && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#11222B]">
              Your Orders ({myOrders.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/account/orders')}
                className="text-xs font-semibold text-[#06718B] hover:underline"
              >
                View All in Account
              </button>
            )}
          </div>
          {loadingMyOrders ? (
            <p className="text-xs text-[#5A6D78] py-2">Loading your orders...</p>
          ) : myOrders.length === 0 ? (
            <p className="text-xs text-[#5A6D78] py-2">
              No orders found on your account yet. Place an order or use the lookup form above.
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {myOrders.slice(0, 6).map((ord) => {
                const selected = result?.orderNo === ord.orderNo;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setResult(ord)}
                    className={`text-left p-3 rounded-xl border transition-colors text-xs ${
                      selected
                        ? 'border-[#06718B] bg-[#E6F4F7]/60'
                        : 'border-[#E4EBF0] hover:border-[#06718B]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#11222B]">{ord.orderNo}</span>
                      <span className="font-bold text-[#CF2345] tabular-nums">
                        {formatBdt(ord.totalBdt)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[#5A6D78]">
                      <span className="capitalize">{ord.status.replaceAll('_', ' ')}</span>
                      <span>{ord.district}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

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
                <span className="font-mono">{displayPhone}</span>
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
                  {result.consignmentId || 'Assigned'}
                </span>
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {PIPELINE.map((step, idx) => {
              const done = currentIdx >= idx;
              return (
                <div
                  key={step.key}
                  className={`rounded-lg p-2.5 text-center text-[11px] font-medium border ${
                    done
                      ? 'bg-[#E6F4F7] border-[#06718B] text-[#06718B]'
                      : 'bg-[#F8FAFC] border-[#E4EBF0] text-[#7B8E99]'
                  }`}
                >
                  <PackageCheck className="w-3.5 h-3.5 mx-auto mb-1" />
                  <span>{step.label}</span>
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
