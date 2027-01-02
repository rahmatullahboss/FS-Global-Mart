import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { OrderRecord, OrderStatus, Product } from '../../shared/types';

export type AdminTabId =
  | 'overview'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'taxonomy'
  | 'engagement'
  | 'settings'
  | 'staff';

export type ToastTone = 'success' | 'error' | 'info';

export type NotifyFn = (message: string, tone?: ToastTone) => void;

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export async function parseJsonSafe<T = Record<string, unknown>>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function extractErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === 'object') {
    const rec = payload as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof rec.error === 'string' && rec.error.trim()) return rec.error;
    if (rec.error && typeof rec.error === 'object' && rec.error.message) {
      return rec.error.message;
    }
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message;
  }
  return fallback;
}

export const PRIMARY_ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'call_confirmed',
  'processing',
  'packed',
  'handed_to_courier',
  'delivered',
  'cancelled',
  'returned',
];

export const ORDER_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pending',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  call_confirmed: {
    label: 'Confirmed',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  no_answer: {
    label: 'No Answer',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  hold: {
    label: 'On Hold',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  processing: {
    label: 'Processing',
    className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  packed: {
    label: 'Packed',
    className: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  handed_to_courier: {
    label: 'Handed to Courier',
    className: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  in_transit: {
    label: 'In Transit',
    className: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  delivered: {
    label: 'Delivered',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  partial_delivered: {
    label: 'Partial Delivered',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
  },
  returned: {
    label: 'Returned / RTO',
    className: 'bg-rose-50 text-[#CF2345] border-rose-200',
  },
};

export const PAYMENT_STATUS_META: Record<
  OrderRecord['paymentStatus'],
  { label: string; className: string }
> = {
  unpaid: {
    label: 'Unpaid',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  pending_verification: {
    label: 'Verify TrxID',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  partial_paid: {
    label: 'Partial Paid',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  paid: {
    label: 'Paid',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  refunded: {
    label: 'Refunded',
    className: 'bg-rose-50 text-[#CF2345] border-rose-200',
  },
};

export const PRODUCT_STATUS_META: Record<
  NonNullable<Product['status']>,
  { label: string; className: string }
> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  draft: {
    label: 'Draft',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  archived: {
    label: 'Archived',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
  },
};

export function StatusBadge({
  label,
  className,
}: {
  label: string;
  className: string;
}) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full border whitespace-nowrap ${className}`}
    >
      {label}
    </span>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open || busy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/55 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-[#DCE5EC] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                danger ? 'bg-rose-50 text-[#CF2345]' : 'bg-[#06718B]/10 text-[#06718B]'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h3 className="text-base font-bold text-[#11222B]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="p-1 text-[#5A6D78] hover:text-[#11222B]"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[#425560] leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#D5DFE6] text-[#425560] hover:bg-[#F4F6F8]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 text-xs font-semibold rounded-lg text-white disabled:opacity-60 ${
              danger
                ? 'bg-[#CF2345] hover:bg-[#B21C3A]'
                : 'bg-[#06718B] hover:bg-[#055A70]'
            }`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PaginationBar({
  page,
  limit,
  total,
  onPageChange,
}: {
  page: number;
  limit: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit && page === 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E6EDF2] text-xs text-[#5A6D78]">
      <span>
        Showing{' '}
        <strong className="text-[#11222B]">
          {total === 0 ? 0 : (page - 1) * limit + 1}–{Math.min(page * limit, total)}
        </strong>{' '}
        of <strong className="text-[#11222B]">{total}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] bg-white text-[#11222B] font-semibold disabled:opacity-40 hover:bg-[#F4F6F8]"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <span className="px-2 font-semibold text-[#11222B] tabular-nums">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DFE6] bg-white text-[#11222B] font-semibold disabled:opacity-40 hover:bg-[#F4F6F8]"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function formatWhatsAppUrl(phone: string, text?: string): string {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.startsWith('880')
    ? digits
    : digits.startsWith('0')
      ? `88${digits}`
      : `880${digits}`;
  return text
    ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${intl}`;
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function formatDateTime(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return String(input);
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="p-10 text-center space-y-2.5">
      <div className="text-sm font-bold text-[#11222B]">{title}</div>
      {description && (
        <p className="text-xs text-[#5A6D78] max-w-md mx-auto leading-relaxed">{description}</p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
