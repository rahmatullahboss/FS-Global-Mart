import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Mail,
  MessageSquare,
  Plus,
  Send,
  Tag,
  Trash2,
} from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import { formatBdt } from '../../shared/bd';
import { hasPermission, type AdminPermission } from '../../shared/permissions';
import type { ContactInquiry, CouponItem, SupportTicket } from '../../shared/types';
import {
  ConfirmModal,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  parseJsonSafe,
  type NotifyFn,
} from './AdminShared';

interface AdminEngagementTabProps {
  permissions: AdminPermission[];
  refreshTick: number;
  onCatalogChanged: () => void;
  onNotify: NotifyFn;
}

export function AdminEngagementTab({
  permissions,
  refreshTick,
  onCatalogChanged,
  onNotify,
}: AdminEngagementTabProps) {
  const canCoupons = hasPermission(permissions, 'coupons.manage');
  const canSupport = hasPermission(permissions, 'support.manage');

  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketTotal, setTicketTotal] = useState(0);
  const [inquiries, setInquiries] = useState<ContactInquiry[]>([]);
  const [inquiryPage, setInquiryPage] = useState(1);
  const [inquiryTotal, setInquiryTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // New Coupon form
  const [code, setCode] = useState('');
  const [discountBdt, setDiscountBdt] = useState('100');
  const [minSubtotalBdt, setMinSubtotalBdt] = useState('1000');
  const [label, setLabel] = useState('');
  const [creatingCoupon, setCreatingCoupon] = useState(false);

  // Delete coupon confirm
  const [deleteCouponCode, setDeleteCouponCode] = useState<string | null>(null);
  const [deletingCoupon, setDeletingCoupon] = useState(false);

  // Tickets filter & reply drafts
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [ticketStatusDrafts, setTicketStatusDrafts] = useState<
    Record<string, SupportTicket['status']>
  >({});
  const [savingTicketId, setSavingTicketId] = useState<string | null>(null);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [cRes, tRes, iRes] = await Promise.all([
          canCoupons ? adminFetch('/api/v1/admin/coupons') : Promise.resolve(null),
          canSupport
            ? adminFetch(`/api/v1/admin/tickets?limit=20&page=${ticketPage}`)
            : Promise.resolve(null),
          canSupport
            ? adminFetch(`/api/v1/admin/inquiries?limit=20&page=${inquiryPage}`)
            : Promise.resolve(null),
        ]);
        const [cJson, tJson, iJson] = await Promise.all([
          cRes ? parseJsonSafe<{ items?: CouponItem[] }>(cRes) : Promise.resolve(null),
          tRes
            ? parseJsonSafe<{ items?: SupportTicket[]; total?: number }>(tRes)
            : Promise.resolve(null),
          iRes
            ? parseJsonSafe<{ items?: ContactInquiry[]; total?: number }>(iRes)
            : Promise.resolve(null),
        ]);
        if (cRes?.ok && Array.isArray(cJson?.items)) setCoupons(cJson.items);
        if (tRes?.ok && Array.isArray(tJson?.items)) {
          setTickets(tJson.items);
          setTicketTotal(tJson.total ?? tJson.items.length);
          const nextReplies: Record<string, string> = {};
          const nextStatuses: Record<string, SupportTicket['status']> = {};
          for (const tk of tJson.items) {
            nextReplies[tk.id] = tk.adminReply ?? '';
            nextStatuses[tk.id] = tk.status;
          }
          setReplyDrafts(nextReplies);
          setTicketStatusDrafts(nextStatuses);
        }
        if (iRes?.ok && Array.isArray(iJson?.items)) {
          setInquiries(iJson.items);
          setInquiryTotal(iJson.total ?? iJson.items.length);
        }
      } catch {
        onNotify('Network error loading coupons & support.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onNotify, canCoupons, canSupport, ticketPage, inquiryPage]
  );

  useEffect(() => {
    void loadAll(coupons.length > 0 || tickets.length > 0 || inquiries.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAll, refreshTick]);

  const handleCreateCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingCoupon(true);
    try {
      const res = await adminFetch('/api/v1/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discountBdt: Math.max(0, Math.floor(Number(discountBdt) || 0)),
          minSubtotalBdt: Math.max(0, Math.floor(Number(minSubtotalBdt) || 0)),
          label: label.trim() || `${code.trim().toUpperCase()} Discount`,
          active: true,
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not create coupon.'), 'error');
        return;
      }
      setCode('');
      setLabel('');
      onNotify('Coupon saved.', 'success');
      onCatalogChanged();
      void loadAll(true);
    } catch {
      onNotify('Network error creating coupon.', 'error');
    } finally {
      setCreatingCoupon(false);
    }
  };

  const handleToggleCoupon = async (cp: CouponItem) => {
    try {
      const res = await adminFetch(`/api/v1/admin/coupons/${encodeURIComponent(cp.code)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: cp.active === false }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not toggle coupon.'), 'error');
        return;
      }
      onNotify(
        cp.active === false ? `Activated ${cp.code}.` : `Paused ${cp.code}.`,
        'success'
      );
      onCatalogChanged();
      void loadAll(true);
    } catch {
      onNotify('Network error toggling coupon.', 'error');
    }
  };

  const handleConfirmDeleteCoupon = async () => {
    if (!deleteCouponCode) return;
    setDeletingCoupon(true);
    try {
      const res = await adminFetch(
        `/api/v1/admin/coupons/${encodeURIComponent(deleteCouponCode)}`,
        { method: 'DELETE' }
      );
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not delete coupon.'), 'error');
        return;
      }
      onNotify(`Deleted coupon ${deleteCouponCode}.`, 'success');
      setDeleteCouponCode(null);
      onCatalogChanged();
      void loadAll(true);
    } catch {
      onNotify('Network error deleting coupon.', 'error');
    } finally {
      setDeletingCoupon(false);
    }
  };

  const handleSaveTicket = async (tk: SupportTicket) => {
    setSavingTicketId(tk.id);
    try {
      const res = await adminFetch(`/api/v1/admin/tickets/${encodeURIComponent(tk.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: ticketStatusDrafts[tk.id] ?? tk.status,
          adminReply: (replyDrafts[tk.id] ?? '').trim() || undefined,
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not update ticket.'), 'error');
        return;
      }
      onNotify('Support ticket updated.', 'success');
      void loadAll(true);
    } catch {
      onNotify('Network error updating ticket.', 'error');
    } finally {
      setSavingTicketId(null);
    }
  };

  const handleToggleInquiry = async (inq: ContactInquiry) => {
    const nextStatus = inq.status === 'resolved' ? 'open' : 'resolved';
    try {
      const res = await adminFetch(`/api/v1/admin/inquiries/${encodeURIComponent(inq.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not update inquiry.'), 'error');
        return;
      }
      onNotify(
        nextStatus === 'resolved' ? 'Inquiry marked as resolved.' : 'Inquiry reopened.',
        'success'
      );
      void loadAll(true);
    } catch {
      onNotify('Network error updating inquiry.', 'error');
    }
  };

  const filteredTickets =
    ticketFilter === 'all' ? tickets : tickets.filter((t) => t.status === ticketFilter);

  return (
    <div className="space-y-6">
      {/* Coupons */}
      {canCoupons && (
        <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#06718B]" />
          <h2 className="text-sm font-bold text-[#11222B]">Promo Coupons</h2>
        </div>

        <form onSubmit={handleCreateCoupon} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Coupon Code *
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="EID200"
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs font-mono text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Discount (৳) *
            <input
              type="number"
              min={0}
              required
              value={discountBdt}
              onChange={(e) => setDiscountBdt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs tabular-nums text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Min Order (৳)
            <input
              type="number"
              min={0}
              value={minSubtotalBdt}
              onChange={(e) => setMinSubtotalBdt(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs tabular-nums text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Description Label
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Flat ৳100 off on ৳1000+"
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs text-[#11222B]"
            />
          </label>
          <button
            type="submit"
            disabled={creatingCoupon}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            {creatingCoupon ? 'Saving...' : 'Add Coupon'}
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                <th className="py-2 pr-3 font-semibold">Code</th>
                <th className="py-2 pr-3 font-semibold">Label</th>
                <th className="py-2 pr-3 font-semibold text-right">Discount</th>
                <th className="py-2 pr-3 font-semibold text-right">Min Subtotal</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#5A6D78]">
                    Loading coupons...
                  </td>
                </tr>
              ) : coupons.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#5A6D78]">
                    No coupons created yet.
                  </td>
                </tr>
              ) : (
                coupons.map((cp) => (
                  <tr key={cp.code}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#11222B]">{cp.code}</td>
                    <td className="py-2.5 pr-3 text-[#425560]">{cp.label}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      {formatBdt(cp.discountBdt)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-[#5A6D78]">
                      {formatBdt(cp.minSubtotalBdt)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge
                        label={cp.active === false ? 'Paused' : 'Active'}
                        className={
                          cp.active === false
                            ? 'bg-slate-100 text-slate-600 border-slate-300'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }
                      />
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleCoupon(cp)}
                          className="px-2.5 py-1 rounded-md border border-[#D5DFE6] bg-white text-[11px] font-semibold text-[#11222B] hover:border-[#06718B]"
                        >
                          {cp.active === false ? 'Activate' : 'Pause'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteCouponCode(cp.code)}
                          className="p-1.5 rounded-md bg-rose-50 text-[#CF2345] hover:bg-rose-100"
                          title="Delete Coupon"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        </section>
      )}

      {/* Support Tickets */}
      {canSupport && (
        <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#06718B]" />
              <h2 className="text-sm font-bold text-[#11222B]">
                Support Tickets ({ticketTotal})
              </h2>
            </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'open', 'in_progress', 'resolved'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setTicketFilter(f)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  ticketFilter === f
                    ? 'bg-[#06718B] text-white'
                    : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E8EFF4]'
                }`}
              >
                {f.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {filteredTickets.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#5A6D78] bg-[#F8FAFC] rounded-xl border border-dashed border-[#DCE5EC]">
            No support tickets in this view.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTickets.map((tk) => (
              <div
                key={tk.id}
                className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-[#11222B]">{tk.subject}</span>
                    {tk.orderNo && (
                      <span className="ml-2 font-mono text-[11px] text-[#06718B]">
                        #{tk.orderNo}
                      </span>
                    )}
                    <div className="text-[11px] text-[#5A6D78]">
                      {tk.customerName} · {tk.userPhone} · {new Date(tk.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <StatusBadge
                    label={tk.status.replace('_', ' ')}
                    className={
                      tk.status === 'resolved'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : tk.status === 'in_progress'
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                    }
                  />
                </div>
                <p className="text-[#425560] bg-white rounded-lg border border-[#E6EDF2] p-2.5">
                  {tk.message}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={ticketStatusDrafts[tk.id] ?? tk.status}
                    onChange={(e) =>
                      setTicketStatusDrafts((prev) => ({
                        ...prev,
                        [tk.id]: e.target.value as SupportTicket['status'],
                      }))
                    }
                    className="rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-1.5 text-xs text-[#11222B]"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                  <input
                    value={replyDrafts[tk.id] ?? ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [tk.id]: e.target.value }))
                    }
                    placeholder="Write admin reply..."
                    className="flex-1 min-w-[200px] rounded-lg border border-[#D5DFE6] bg-white px-3 py-1.5 text-xs text-[#11222B]"
                  />
                  <button
                    type="button"
                    disabled={savingTicketId === tk.id}
                    onClick={() => void handleSaveTicket(tk)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#06718B] text-white font-semibold hover:bg-[#055A70] disabled:opacity-60"
                  >
                    <Send className="w-3 h-3" />
                    {savingTicketId === tk.id ? 'Saving...' : 'Update'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
          <PaginationBar
            page={ticketPage}
            limit={20}
            total={ticketTotal}
            onPageChange={setTicketPage}
          />
        </section>
      )}

      {/* Contact Inquiries */}
      {canSupport && (
        <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#06718B]" />
            <h2 className="text-sm font-bold text-[#11222B]">
              Contact Inquiries ({inquiryTotal})
            </h2>
          </div>

        {inquiries.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#5A6D78] bg-[#F8FAFC] rounded-xl border border-dashed border-[#DCE5EC]">
            No contact inquiries received yet.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF3F6]">
            {inquiries.map((inq) => {
              const isResolved = inq.status === 'resolved';
              return (
                <div
                  key={inq.id}
                  className="py-3 flex flex-wrap items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#11222B]">{inq.subject}</span>
                      <StatusBadge
                        label={isResolved ? 'Resolved' : 'Open'}
                        className={
                          isResolved
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }
                      />
                    </div>
                    <div className="text-[11px] text-[#5A6D78]">
                      {inq.name} · {inq.phone}
                      {inq.email ? ` · ${inq.email}` : ''} ·{' '}
                      {new Date(inq.createdAt).toLocaleString()}
                    </div>
                    <p className="text-[#425560]">{inq.message}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleInquiry(inq)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                      isResolved
                        ? 'border border-[#D5DFE6] bg-white text-[#425560] hover:bg-[#F4F6F8]'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isResolved ? 'Reopen' : 'Mark Resolved'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
          <PaginationBar
            page={inquiryPage}
            limit={20}
            total={inquiryTotal}
            onPageChange={setInquiryPage}
          />
        </section>
      )}

      <ConfirmModal
        open={Boolean(deleteCouponCode)}
        title="Delete Coupon?"
        message={`Delete promo coupon "${deleteCouponCode}"? Customers will no longer be able to apply it at checkout.`}
        confirmLabel="Delete Coupon"
        danger
        busy={deletingCoupon}
        onConfirm={() => void handleConfirmDeleteCoupon()}
        onCancel={() => setDeleteCouponCode(null)}
      />
    </div>
  );
}
