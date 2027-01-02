import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  LogIn,
  PackageCheck,
  Phone,
  Search,
  ShieldCheck,
  Truck,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/clientStore';
import { t, type Locale } from '../lib/i18n';
import { formatBdt, validateAndNormalizeBdPhone } from '../shared/bd';
import type {
  ApiEnvelope,
  OrderRecord,
  PublicOrderTrackingRecord,
  UserAccount,
} from '../shared/types';

interface OrderTrackingViewProps {
  initialQuery?: string;
  initialOrderNo?: string;
  locale?: Locale;
  user?: UserAccount | null;
  onNavigate?: (path: string) => void;
}

const PIPELINE = [
  { key: 'pending', labelEn: 'Order Placed', labelBn: 'অর্ডার গৃহীত' },
  { key: 'call_confirmed', labelEn: 'Confirmed', labelBn: 'কনফার্মড' },
  { key: 'packed', labelEn: 'Packed', labelBn: 'প্যাকড' },
  { key: 'handed_to_courier', labelEn: 'In Delivery', labelBn: 'ডেলিভারিতে আছে' },
  { key: 'delivered', labelEn: 'Delivered', labelBn: 'ডেলিভারড' },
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
  initialOrderNo = '',
  locale = 'en',
  user = null,
  onNavigate,
}: OrderTrackingViewProps) {
  const seedOrderNo = initialOrderNo || initialQuery;
  const [orderNo, setOrderNo] = useState(seedOrderNo);
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<PublicOrderTrackingRecord | OrderRecord | null>(null);
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [loadingMyOrders, setLoadingMyOrders] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedNo, setCopiedNo] = useState(false);

  useEffect(() => {
    const incoming = initialOrderNo || initialQuery;
    if (incoming) {
      setOrderNo(incoming);
    }
  }, [initialOrderNo, initialQuery]);

  useEffect(() => {
    if (!user) {
      setMyOrders([]);
      return;
    }
    let active = true;
    setLoadingMyOrders(true);
    apiFetch('/api/v1/account')
      .then((r) => r.json())
      .then((json: ApiEnvelope<{ orders: OrderRecord[] }>) => {
        if (!active || !json.success || !json.data) return;
        const orders = json.data.orders ?? [];
        setMyOrders(orders);
        if (!searched) {
          const matched = seedOrderNo
            ? orders.find((o) => o.orderNo.toLowerCase() === seedOrderNo.toLowerCase())
            : undefined;
          if (matched) {
            setResult(matched);
          } else if (orders[0]) {
            setResult(orders[0]);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingMyOrders(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, seedOrderNo]);

  const phoneCheck = phone.trim() ? validateAndNormalizeBdPhone(phone) : null;

  const runSearch = async () => {
    const trimmedOrder = orderNo.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedOrder || !trimmedPhone) {
      setErrorMsg(
        t(
          locale,
          'Please enter both your Order Number and your 11-digit BD phone number.',
          'অনুগ্রহ করে আপনার অর্ডার নম্বর এবং ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন।'
        )
      );
      return;
    }
    const normalized = validateAndNormalizeBdPhone(trimmedPhone);
    if (!normalized.valid || !normalized.local) {
      setErrorMsg(
        t(
          locale,
          'Please enter a valid 11-digit Bangladesh mobile number (013–019).',
          'অনুগ্রহ করে সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (013–019)।'
        )
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setSearched(true);
    try {
      const qs = new URLSearchParams({ orderNo: trimmedOrder, phone: normalized.local });
      const res = await apiFetch(`/api/v1/orders/track?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(
          json?.error?.message ??
            json?.message ??
            t(locale, 'Order not found for those details.', 'এই তথ্যে কোনো অর্ডার পাওয়া যায়নি।')
        );
        setResult(null);
        return;
      }
      const orderData = json?.data?.order ?? json?.data ?? json?.order ?? json;
      setResult(orderData as PublicOrderTrackingRecord);
    } catch {
      setErrorMsg(
        t(
          locale,
          'Network error looking up order. Please try again.',
          'নেটওয়ার্ক ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
        )
      );
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyOrderNo = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedNo(true);
      window.setTimeout(() => setCopiedNo(false), 1800);
    } catch {
      // ignore clipboard errors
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
            <h1 className="text-xl font-bold text-[#11222B]">
              {t(locale, 'Track Your Order', 'অর্ডার ট্র্যাক করুন')}
            </h1>
            <p className="text-sm text-[#5A6D78] mt-1">
              {user
                ? t(
                    locale,
                    'Your recent orders are loaded below automatically. You can also search any order using Order Number and phone number.',
                    'আপনার সাম্প্রতিক অর্ডারগুলো নিচে স্বয়ংক্রিয়ভাবে লোড হয়েছে। চাইলে অর্ডার নম্বর ও মোবাইল নম্বর দিয়েও খুঁজতে পারবেন।'
                  )
                : t(
                    locale,
                    'Enter your Order Number and the 11-digit Bangladesh mobile number used at checkout, or sign in to view your orders automatically.',
                    'চেকআউটে ব্যবহৃত অর্ডার নম্বর ও ১১ ডিজিটের মোবাইল নম্বর দিন, অথবা লগইন করে সব অর্ডার একসাথে দেখুন।'
                  )}
            </p>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#06718B] bg-[#E6F4F7] px-3 py-1.5 rounded-full shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            {t(locale, 'Privacy Protected', 'প্রাইভেসি সুরক্ষিত')}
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
              placeholder={t(locale, 'Order No (e.g. FSM-2026-1001)', 'অর্ডার নং (যেমন FSM-2026-1001)')}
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
              placeholder={t(locale, 'BD Phone (017XXXXXXXX)', 'মোবাইল নম্বর (017XXXXXXXX)')}
              required
              className={`w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border focus:outline-none font-mono ${
                phoneCheck && !phoneCheck.valid
                  ? 'border-[#CF2345] focus:border-[#CF2345]'
                  : 'border-[#D5DFE6] focus:border-[#06718B]'
              }`}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="sm:col-span-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055B70] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? t(locale, 'Checking...', 'খোঁজা হচ্ছে...') : t(locale, 'Track', 'ট্র্যাক')}
          </button>
        </form>
        {errorMsg && <p className="text-xs font-medium text-[#CF2345]">{errorMsg}</p>}
      </div>

      {/* Logged-out prompt for easy one-click tracking */}
      {!user && onNavigate && (
        <div className="bg-[#F4FAFC] rounded-2xl border border-[#CBE4EA] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="text-sm font-bold text-[#11222B]">
              {t(locale, 'Want automatic order tracking?', 'অটোমেটিক অর্ডার ট্র্যাকিং চান?')}
            </h2>
            <p className="text-xs text-[#5A6D78]">
              {t(
                locale,
                'Sign in or create an account to see all your orders and delivery updates automatically without typing order numbers.',
                'সাইন ইন বা অ্যাকাউন্ট তৈরি করলে অর্ডার নম্বর টাইপ না করেই আপনার সব অর্ডার ও ডেলিভারি আপডেট দেখতে পারবেন।'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/account')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055B70]"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t(locale, 'Sign In', 'সাইন ইন')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/account')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-[#06718B] text-[#06718B] text-xs font-semibold hover:bg-[#E6F4F7]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {t(locale, 'Create Account', 'অ্যাকাউন্ট খুলুন')}
            </button>
          </div>
        </div>
      )}

      {/* Logged-in automatic order list */}
      {user && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#11222B]">
              {t(locale, 'Your Orders', 'আপনার অর্ডারসমূহ')} ({myOrders.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/account/orders')}
                className="text-xs font-semibold text-[#06718B] hover:underline"
              >
                {t(locale, 'View All in Account', 'অ্যাকাউন্টে সব দেখুন')}
              </button>
            )}
          </div>
          {loadingMyOrders ? (
            <p className="text-xs text-[#5A6D78] py-2">
              {t(locale, 'Loading your orders...', 'আপনার অর্ডার লোড হচ্ছে...')}
            </p>
          ) : myOrders.length === 0 ? (
            <p className="text-xs text-[#5A6D78] py-2">
              {t(
                locale,
                'No orders found on your account yet. Place an order or use the lookup form above.',
                'আপনার অ্যাকাউন্টে এখনো কোনো অর্ডার নেই। অর্ডার করুন অথবা উপরের ফর্ম দিয়ে খুঁজুন।'
              )}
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
          {t(locale, 'No matching order found for', 'এই অর্ডার নম্বরে কোনো তথ্য পাওয়া যায়নি:')}{' '}
          <strong className="text-[#11222B]">{orderNo}</strong>.
        </div>
      )}

      {result && (
        <div className="bg-white rounded-2xl border border-[#E4EBF0] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF3F6] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-bold text-[#11222B]">
                  {result.orderNo}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyOrderNo(result.orderNo)}
                  aria-label={t(locale, 'Copy order number', 'অর্ডার নম্বর কপি করুন')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#DCE5EB] text-[11px] font-medium text-[#425560] hover:border-[#06718B] hover:text-[#06718B]"
                >
                  {copiedNo ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      {t(locale, 'Copied', 'কপিড')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      {t(locale, 'Copy', 'কপি')}
                    </>
                  )}
                </button>
              </div>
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
                {t(locale, 'Courier', 'কুরিয়ার')}:{' '}
                <strong className="uppercase">{result.courierProvider ?? 'Assigned'}</strong> ·{' '}
                {t(locale, 'Tracking', 'ট্র্যাকিং')}{' '}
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
                  <span>{locale === 'bn' ? step.labelBn : step.labelEn}</span>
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
