import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  Eye,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  ScanLine,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import { formatBdt } from '../../shared/bd';
import { hasPermission, type AdminPermission } from '../../shared/permissions';
import { ALL_BD_DISTRICTS } from '../../shared/settings';
import type {
  InventoryVariantRow,
  OrderRecord,
  OrderStatus,
  Product,
  ReturnReason,
  StoreSettings,
} from '../../shared/types';
import { AdminPrintModal, type PrintMode } from '../AdminPrintModal';
import {
  ConfirmModal,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  PRIMARY_ORDER_STATUSES,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatWhatsAppUrl,
  parseJsonSafe,
  useDebouncedValue,
  type NotifyFn,
} from './AdminShared';

interface AdminOrdersTabProps {
  settings: StoreSettings;
  permissions: AdminPermission[];
  initialStatus?: string;
  refreshTick: number;
  onCatalogChanged: () => void;
  onNotify: NotifyFn;
}

interface ManualCartLine {
  productId: string;
  variantId: string;
  titleEn: string;
  variantLabel: string;
  sku: string;
  priceBdt: number;
  maxStock: number;
  qty: number;
}

const sortedDistrictNames = [...ALL_BD_DISTRICTS]
  .map((d) => d.district)
  .sort((a, b) => a.localeCompare(b));

export function AdminOrdersTab({
  settings,
  permissions,
  initialStatus,
  refreshTick,
  onCatalogChanged,
  onNotify,
}: AdminOrdersTabProps) {
  const canCreateManual = hasPermission(permissions, 'orders.create_manual');
  const canUpdateStatus = hasPermission(permissions, 'orders.update_status');
  const canDispatchCourier = hasPermission(permissions, 'orders.dispatch_courier');
  const canCallLog = hasPermission(permissions, 'orders.call_log');
  const canBlockPhone = hasPermission(permissions, 'orders.block_phone');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus || 'all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Order Detail Drawer
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [editStatus, setEditStatus] = useState<OrderStatus>('pending');
  const [editPaymentStatus, setEditPaymentStatus] =
    useState<OrderRecord['paymentStatus']>('unpaid');
  const [editReturnReason, setEditReturnReason] = useState<ReturnReason>('customer_refused');
  const [editRtoLoss, setEditRtoLoss] = useState('0');
  const [savingOrder, setSavingOrder] = useState(false);

  // Courier Dispatch
  const [courier, setCourier] = useState<'own_rider' | 'steadfast' | 'pathao' | 'redx'>('own_rider');
  const [manualTracking, setManualTracking] = useState('');
  const [dispatching, setDispatching] = useState(false);

  // Call Log
  const [callOutcome, setCallOutcome] = useState<
    'confirmed' | 'no_answer' | 'wrong_number' | 'hold' | 'cancelled'
  >('confirmed');
  const [callNote, setCallNote] = useState('');
  const [savingCall, setSavingCall] = useState(false);

  // Print Modal
  const [printState, setPrintState] = useState<{ order: OrderRecord; mode: PrintMode } | null>(
    null
  );

  // Block Phone confirmation
  const [blockTarget, setBlockTarget] = useState<OrderRecord | null>(null);
  const [blocking, setBlocking] = useState(false);

  // Manual Order Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualLines, setManualLines] = useState<ManualCartLine[]>([]);
  const [manualBarcode, setManualBarcode] = useState('');
  const [manualProdQuery, setManualProdQuery] = useState('');
  const debouncedManualProdQuery = useDebouncedValue(manualProdQuery, 300);
  const [manualSearchProducts, setManualSearchProducts] = useState<Product[]>([]);
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mDistrict, setMDistrict] = useState(settings.delivery.homeDistrict || 'Dhaka');
  const [mUpazila, setMUpazila] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mPayment, setMPayment] = useState<'cod' | 'bkash' | 'nagad' | 'pos_cash'>('cod');
  const [mZeroDelivery, setMZeroDelivery] = useState(false);
  const [mIsShipping, setMIsShipping] = useState(true);
  const [mNote, setMNote] = useState('');
  const [creatingManual, setCreatingManual] = useState(false);

  useEffect(() => {
    if (initialStatus) {
      setStatusFilter(initialStatus);
      setPage(1);
    }
  }, [initialStatus]);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: '20',
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
        });
        const res = await adminFetch(`/api/v1/admin/orders?${qs.toString()}`);
        const json = await parseJsonSafe<{ items?: OrderRecord[]; total?: number }>(res);
        if (!res.ok || !json) {
          onNotify(extractErrorMessage(json, 'Could not load orders.'), 'error');
          return;
        }
        const nextItems = Array.isArray(json.items) ? json.items : [];
        setOrders(nextItems);
        setTotal(json.total ?? 0);
        setSelectedOrder((prev) => {
          if (!prev) return null;
          const refreshed = nextItems.find((o) => o.id === prev.id);
          if (refreshed) {
            setEditStatus(refreshed.status);
            setEditPaymentStatus(refreshed.paymentStatus);
            return refreshed;
          }
          return prev;
        });
      } catch {
        onNotify('Network error loading orders.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, statusFilter, debouncedSearch, onNotify]
  );

  useEffect(() => {
    void loadOrders(orders.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOrders, refreshTick]);

  // Search products inside Manual Order Modal
  useEffect(() => {
    if (!manualOpen) return;
    let active = true;
    const load = async () => {
      const qs = new URLSearchParams({
        status: 'active',
        limit: '10',
        page: '1',
        ...(debouncedManualProdQuery.trim() ? { q: debouncedManualProdQuery.trim() } : {}),
      });
      try {
        const res = await adminFetch(`/api/v1/admin/products?${qs.toString()}`);
        const json = await parseJsonSafe<{ items?: Product[] }>(res);
        if (active && res.ok && Array.isArray(json?.items)) {
          setManualSearchProducts(json.items);
        }
      } catch {
        /* ignore */
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [manualOpen, debouncedManualProdQuery]);

  const openOrderDetail = (ord: OrderRecord) => {
    setSelectedOrder(ord);
    setEditStatus(ord.status);
    setEditPaymentStatus(ord.paymentStatus);
    setEditReturnReason(ord.returnReason ?? 'customer_refused');
    setEditRtoLoss(String(ord.rtoLossBdt ?? 0));
    setCourier(
      ord.courierProvider === 'steadfast' ||
        ord.courierProvider === 'pathao' ||
        ord.courierProvider === 'redx' ||
        ord.courierProvider === 'own_rider'
        ? ord.courierProvider
        : 'own_rider'
    );
    setManualTracking(ord.consignmentId ?? '');
    setCallOutcome('confirmed');
    setCallNote('');
  };

  const handleSaveOrderStatus = async () => {
    if (!selectedOrder) return;
    setSavingOrder(true);
    try {
      const body: Record<string, unknown> = {
        status: editStatus,
        paymentStatus: editPaymentStatus,
      };
      if (editStatus === 'returned') {
        body.returnReason = editReturnReason;
        body.rtoLossBdt = Math.max(0, Math.floor(Number(editRtoLoss) || 0));
      }
      const res = await adminFetch(
        `/api/v1/admin/orders/${encodeURIComponent(selectedOrder.id)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify(body),
        }
      );
      const json = await parseJsonSafe<{ order?: OrderRecord; restocked?: boolean }>(res);
      if (!res.ok || !json?.order) {
        onNotify(extractErrorMessage(json, 'Could not update order status.'), 'error');
        return;
      }
      setSelectedOrder(json.order);
      onNotify(
        json.restocked
          ? `Order ${json.order.orderNo} updated & stock automatically restocked.`
          : `Order ${json.order.orderNo} updated.`,
        'success'
      );
      if (json.restocked) onCatalogChanged();
      void loadOrders(true);
    } catch {
      onNotify('Network error updating order.', 'error');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDispatchCourier = async () => {
    if (!selectedOrder) return;
    setDispatching(true);
    try {
      const res = await adminFetch('/api/v1/admin/orders/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          orderId: selectedOrder.id,
          courier,
          manualTrackingCode: manualTracking.trim() || undefined,
        }),
      });
      const json = await parseJsonSafe<{
        shipment?: { consignmentId?: string; courier?: string };
      }>(res);
      if (!res.ok || !json) {
        onNotify(extractErrorMessage(json, 'Courier dispatch failed.'), 'error');
        return;
      }
      onNotify(
        `Dispatched ${selectedOrder.orderNo} via ${courier}${
          json.shipment?.consignmentId ? ` (${json.shipment.consignmentId})` : ''
        }.`,
        'success'
      );
      void loadOrders(true);
    } catch {
      onNotify('Network error dispatching courier.', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleAddCallLog = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    setSavingCall(true);
    try {
      const res = await adminFetch(
        `/api/v1/admin/orders/${encodeURIComponent(selectedOrder.id)}/call-log`,
        {
          method: 'POST',
          body: JSON.stringify({ outcome: callOutcome, note: callNote.trim() }),
        }
      );
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not save call log.'), 'error');
        return;
      }
      setCallNote('');
      onNotify('Call log saved.', 'success');
      void loadOrders(true);
    } catch {
      onNotify('Network error saving call log.', 'error');
    } finally {
      setSavingCall(false);
    }
  };

  const handleConfirmBlockPhone = async () => {
    if (!blockTarget) return;
    setBlocking(true);
    try {
      const res = await adminFetch('/api/v1/admin/blocklist', {
        method: 'POST',
        body: JSON.stringify({
          phone: blockTarget.phone,
          level: 'blocked',
          reason: `Blocked from order ${blockTarget.orderNo}`,
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not block phone number.'), 'error');
        return;
      }
      onNotify(`Blocked phone ${blockTarget.phone}.`, 'success');
      setBlockTarget(null);
    } catch {
      onNotify('Network error blocking phone.', 'error');
    } finally {
      setBlocking(false);
    }
  };

  const addLineToManualCart = (line: Omit<ManualCartLine, 'qty'>) => {
    setManualLines((prev) => {
      const idx = prev.findIndex((i) => i.variantId === line.variantId);
      if (idx >= 0) {
        const next = [...prev];
        const cur = next[idx]!;
        next[idx] = { ...cur, qty: Math.min(cur.maxStock || 50, cur.qty + 1) };
        return next;
      }
      return [...prev, { ...line, qty: 1 }];
    });
  };

  const handleManualBarcodeLookup = async () => {
    const code = manualBarcode.trim();
    if (!code) return;
    try {
      const res = await adminFetch(`/api/v1/admin/variants/by-barcode/${encodeURIComponent(code)}`);
      const json = await parseJsonSafe<{ item?: InventoryVariantRow }>(res);
      if (!res.ok || !json?.item) {
        onNotify(extractErrorMessage(json, `No variant matches "${code}".`), 'error');
        return;
      }
      const it = json.item;
      if (it.stockQty <= 0) {
        onNotify(`${it.productTitleEn} (${it.label}) is out of stock.`, 'error');
        return;
      }
      addLineToManualCart({
        productId: it.productId,
        variantId: it.variantId,
        titleEn: it.productTitleEn,
        variantLabel: it.label,
        sku: it.sku,
        priceBdt: it.priceBdt,
        maxStock: it.stockQty,
      });
      setManualBarcode('');
      onNotify(`Added ${it.productTitleEn} (${it.label}).`, 'info');
    } catch {
      onNotify('Network error looking up barcode.', 'error');
    }
  };

  const handleCreateManualOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (manualLines.length === 0) {
      onNotify('Add at least one product variant first.', 'error');
      return;
    }
    setCreatingManual(true);
    try {
      const res = await adminFetch('/api/v1/admin/pos/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: mName.trim() || 'Walk-in Customer',
          phone: mPhone.trim(),
          district: mDistrict,
          upazila: mUpazila.trim() || (mZeroDelivery ? 'Showroom Counter' : mDistrict),
          address: mAddress.trim() || (mZeroDelivery ? 'Showroom Counter Pickup' : mDistrict),
          paymentMethod: mPayment,
          zeroDeliveryFee: mZeroDelivery || mPayment === 'pos_cash',
          isShipping: mPayment === 'pos_cash' ? mIsShipping : true,
          note: mNote.trim() || undefined,
          items: manualLines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            qty: l.qty,
          })),
        }),
      });
      const json = await parseJsonSafe<{ order?: OrderRecord }>(res);
      if (!res.ok || !json?.order) {
        onNotify(extractErrorMessage(json, 'Could not create manual order.'), 'error');
        return;
      }
      onNotify(`Created manual order ${json.order.orderNo}.`, 'success');
      setManualOpen(false);
      setManualLines([]);
      setMName('');
      setMPhone('');
      setMUpazila('');
      setMAddress('');
      setMNote('');
      onCatalogChanged();
      void loadOrders(true);
    } catch {
      onNotify('Network error creating manual order.', 'error');
    } finally {
      setCreatingManual(false);
    }
  };

  const manualSubtotal = manualLines.reduce((sum, l) => sum + l.priceBdt * l.qty, 0);

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-[#5A6D78] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search order no, phone, customer, consignment..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D5DFE6] text-xs text-[#11222B] focus:border-[#06718B] outline-none"
            />
          </div>
          {canCreateManual && (
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
            >
              <Plus className="w-4 h-4" />
              Create Manual Order
            </button>
          )}
        </div>

        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setPage(1);
            }}
            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
              statusFilter === 'all'
                ? 'bg-[#06718B] text-white border-[#06718B]'
                : 'bg-[#F4F6F8] text-[#425560] border-transparent hover:border-[#D5DFE6]'
            }`}
          >
            All Orders
          </button>
          {PRIMARY_ORDER_STATUSES.map((st) => {
            const meta = ORDER_STATUS_META[st]!;
            return (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
                  statusFilter === st
                    ? 'bg-[#06718B] text-white border-[#06718B]'
                    : 'bg-[#F4F6F8] text-[#425560] border-transparent hover:border-[#D5DFE6]'
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Orders Table */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-3">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                <th className="py-2.5 pr-3 font-semibold">Order / Date</th>
                <th className="py-2.5 pr-3 font-semibold">Customer</th>
                <th className="py-2.5 pr-3 font-semibold">Items</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Total</th>
                <th className="py-2.5 pr-3 font-semibold">Payment</th>
                <th className="py-2.5 pr-3 font-semibold">Status</th>
                <th className="py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#5A6D78]">
                    Loading orders...
                  </td>
                </tr>
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#5A6D78]">
                    No orders match your filter.
                  </td>
                </tr>
              ) : (
                orders.map((ord) => {
                  const stMeta = ORDER_STATUS_META[ord.status] ?? {
                    label: ord.status,
                    className: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const payMeta = PAYMENT_STATUS_META[ord.paymentStatus] ?? PAYMENT_STATUS_META.unpaid;
                  return (
                    <tr
                      key={ord.id}
                      onClick={() => openOrderDetail(ord)}
                      className="hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-[#11222B]">{ord.orderNo}</div>
                        <div className="text-[11px] text-[#5A6D78]">
                          {new Date(ord.createdAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-[#11222B]">{ord.customerName}</div>
                        <div className="text-[11px] text-[#5A6D78]">
                          {ord.phone} · {ord.district}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[#425560]">
                        <div className="truncate max-w-[200px]">
                          {ord.items[0]?.titleEn ?? '—'}
                          {ord.items.length > 1 ? ` +${ord.items.length - 1} more` : ''}
                        </div>
                        {ord.consignmentId && (
                          <div className="text-[10px] font-mono text-[#06718B]">
                            {ord.courierProvider}: {ord.consignmentId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-right font-bold text-[#11222B] tabular-nums">
                        {formatBdt(ord.totalBdt)}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="uppercase text-[10px] font-bold text-[#5A6D78] mb-0.5">
                          {ord.paymentMethod.replace(/_/g, ' ')}
                        </div>
                        <StatusBadge label={payMeta.label} className={payMeta.className} />
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge label={stMeta.label} className={stMeta.className} />
                      </td>
                      <td
                        className="py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openOrderDetail(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#06718B]/10 text-[#06718B] font-semibold hover:bg-[#06718B]/20"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setPrintState({ order: ord, mode: 'thermal' })}
                            title="Print Receipt / Invoice"
                            className="p-1.5 rounded-lg bg-[#F4F6F8] text-[#11222B] hover:bg-[#E4EBF0]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar page={page} limit={20} total={total} onPageChange={setPage} />
      </div>

      {/* Order Detail Drawer */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#11222B]/50">
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto shadow-2xl border-l border-[#DCE5EC] flex flex-col">
            <div className="sticky top-0 z-10 bg-white border-b border-[#E6EDF2] px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold font-mono text-[#11222B]">
                    {selectedOrder.orderNo}
                  </h3>
                  <StatusBadge
                    label={ORDER_STATUS_META[selectedOrder.status]?.label ?? selectedOrder.status}
                    className={
                      ORDER_STATUS_META[selectedOrder.status]?.className ??
                      'bg-slate-100 text-slate-700 border-slate-200'
                    }
                  />
                </div>
                <p className="text-xs text-[#5A6D78]">
                  Placed {new Date(selectedOrder.createdAt).toLocaleString()} · Channel:{' '}
                  {selectedOrder.channel}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPrintState({ order: selectedOrder, mode: 'thermal' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F6F8] text-xs font-semibold text-[#11222B] hover:bg-[#E4EBF0]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="Close order details"
                  className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-5 flex-1">
              {/* Customer & Address */}
              <div className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#11222B]">
                      {selectedOrder.customerName}
                    </div>
                    <div className="text-xs text-[#425560]">{selectedOrder.phone}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={`tel:${selectedOrder.phone}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#D5DFE6] text-xs font-semibold text-[#11222B] hover:border-[#06718B]"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#06718B]" />
                      Call
                    </a>
                    <a
                      href={formatWhatsAppUrl(
                        selectedOrder.phone,
                        `Assalamu Alaikum ${selectedOrder.customerName}, confirming your order ${selectedOrder.orderNo} from ${settings.store.storeName}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                    {canBlockPhone && (
                      <button
                        type="button"
                        onClick={() => setBlockTarget(selectedOrder)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-[#CF2345] hover:bg-rose-100"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Block Phone
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-xs text-[#425560] pt-1 border-t border-[#E6EDF2]">
                  <strong>Address:</strong> {selectedOrder.address}
                  {selectedOrder.upazila ? `, ${selectedOrder.upazila}` : ''},{' '}
                  {selectedOrder.district} ({selectedOrder.deliveryZone.replace(/_/g, ' ')})
                </div>
                {selectedOrder.paymentGatewayNote && (
                  <div className="text-xs text-[#06718B] bg-white rounded-lg border border-[#DCE5EC] px-3 py-2">
                    <strong>Payment / TrxID Note:</strong> {selectedOrder.paymentGatewayNote}
                  </div>
                )}
              </div>

              {/* Line Items */}
              <div className="rounded-xl border border-[#DCE5EC] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E6EDF2] text-xs font-bold text-[#11222B]">
                  Order Items ({selectedOrder.items.length})
                </div>
                <div className="divide-y divide-[#EEF3F6] px-4">
                  {selectedOrder.items.map((item, idx) => (
                    <div
                      key={`${item.variantId}-${idx}`}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#11222B]">{item.titleEn}</div>
                        <div className="text-[11px] text-[#5A6D78] font-mono">
                          {item.variantLabel} · Qty {item.qty} × {formatBdt(item.unitPriceBdt)}
                        </div>
                      </div>
                      <div className="font-bold text-[#11222B] tabular-nums shrink-0">
                        {formatBdt(item.unitPriceBdt * item.qty)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="bg-[#F8FAFC] border-t border-[#E6EDF2] px-4 py-3 space-y-1 text-xs">
                  <div className="flex justify-between text-[#425560]">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatBdt(selectedOrder.subtotalBdt)}</span>
                  </div>
                  {selectedOrder.comboDiscountBdt > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Combo Discount</span>
                      <span className="tabular-nums">
                        -{formatBdt(selectedOrder.comboDiscountBdt)}
                      </span>
                    </div>
                  )}
                  {selectedOrder.couponDiscountBdt > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Coupon Discount</span>
                      <span className="tabular-nums">
                        -{formatBdt(selectedOrder.couponDiscountBdt)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#425560]">
                    <span>Delivery Fee</span>
                    <span className="tabular-nums">{formatBdt(selectedOrder.deliveryFeeBdt)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-[#11222B] pt-1 border-t border-[#DCE5EC]">
                    <span>Grand Total</span>
                    <span className="tabular-nums">{formatBdt(selectedOrder.totalBdt)}</span>
                  </div>
                </div>
              </div>

              {/* Status & Payment Update */}
              {canUpdateStatus && (
                <div className="rounded-xl border border-[#DCE5EC] p-4 space-y-3">
                  <div className="text-xs font-bold text-[#11222B]">
                    Order Status & Payment Status
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-semibold text-[#425560]">
                      Order Status
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as OrderStatus)}
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                      >
                        {PRIMARY_ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_META[st]?.label ?? st}
                          </option>
                        ))}
                        {!PRIMARY_ORDER_STATUSES.includes(selectedOrder.status) && (
                          <option value={selectedOrder.status}>
                            {ORDER_STATUS_META[selectedOrder.status]?.label ?? selectedOrder.status}{' '}
                            (Legacy)
                          </option>
                        )}
                      </select>
                    </label>
                    <label className="block text-xs font-semibold text-[#425560]">
                      Payment Status ({selectedOrder.paymentMethod.toUpperCase()})
                      <select
                        value={editPaymentStatus}
                        onChange={(e) =>
                          setEditPaymentStatus(e.target.value as OrderRecord['paymentStatus'])
                        }
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                      >
                        <option value="unpaid">Unpaid</option>
                        <option value="partial_paid">Partial Paid</option>
                        <option value="pending_verification">Pending Verification</option>
                        <option value="paid">Paid</option>
                        <option value="refunded">Refunded</option>
                      </select>
                    </label>
                  </div>

                  {editStatus === 'returned' && (
                    <div className="grid sm:grid-cols-2 gap-3 pt-1">
                      <label className="block text-xs font-semibold text-[#425560]">
                        Return / RTO Reason
                        <select
                          value={editReturnReason}
                          onChange={(e) => setEditReturnReason(e.target.value as ReturnReason)}
                          className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                        >
                          <option value="customer_refused">Customer Refused</option>
                          <option value="wrong_number">Wrong / Unreachable Number</option>
                          <option value="size_mismatch">Size Mismatch</option>
                          <option value="damaged">Damaged in Transit</option>
                          <option value="late_delivery">Late Delivery</option>
                          <option value="fake_order">Fake Order</option>
                        </select>
                      </label>
                      <label className="block text-xs font-semibold text-[#425560]">
                        RTO Shipping Loss (৳)
                        <input
                          type="number"
                          min={0}
                          value={editRtoLoss}
                          onChange={(e) => setEditRtoLoss(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B] tabular-nums"
                        />
                      </label>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveOrderStatus()}
                      disabled={savingOrder}
                      className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                    >
                      {savingOrder ? 'Saving...' : 'Save Order & Payment Status'}
                    </button>
                  </div>
                </div>
              )}

              {/* Courier Dispatch */}
              {canDispatchCourier && (
                <div className="rounded-xl border border-[#DCE5EC] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#11222B]">
                      <Truck className="w-4 h-4 text-[#06718B]" />
                      Courier Dispatch
                    </div>
                    {selectedOrder.consignmentId && (
                      <span className="text-[11px] font-mono font-semibold text-[#06718B]">
                        {selectedOrder.courierProvider}: {selectedOrder.consignmentId}
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <select
                      value={courier}
                      onChange={(e) =>
                        setCourier(e.target.value as 'own_rider' | 'steadfast' | 'pathao' | 'redx')
                      }
                      className="rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                    >
                      <option value="own_rider">Own Rider</option>
                      <option value="steadfast">Steadfast Courier</option>
                      <option value="pathao">Pathao Courier</option>
                      <option value="redx">RedX</option>
                    </select>
                    <input
                      value={manualTracking}
                      onChange={(e) => setManualTracking(e.target.value)}
                      placeholder="Optional tracking / CN code"
                      className="rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void handleDispatchCourier()}
                      disabled={dispatching}
                      className="px-3 py-2 rounded-lg bg-[#11222B] text-white text-xs font-semibold hover:bg-[#1E3542] disabled:opacity-60"
                    >
                      {dispatching ? 'Dispatching...' : 'Dispatch Courier'}
                    </button>
                  </div>
                </div>
              )}

              {/* Call Log & Internal Notes */}
              {(canCallLog || (selectedOrder.callLogs && selectedOrder.callLogs.length > 0)) && (
                <div className="rounded-xl border border-[#DCE5EC] p-4 space-y-3">
                  <div className="text-xs font-bold text-[#11222B]">Call Log / Internal Note</div>
                  {canCallLog && (
                    <form onSubmit={handleAddCallLog} className="flex flex-wrap gap-2">
                      <select
                        value={callOutcome}
                        onChange={(e) =>
                          setCallOutcome(
                            e.target.value as
                              | 'confirmed'
                              | 'no_answer'
                              | 'wrong_number'
                              | 'hold'
                              | 'cancelled'
                          )
                        }
                        className="rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-1.5 text-xs text-[#11222B]"
                      >
                        <option value="confirmed">Confirmed</option>
                        <option value="no_answer">No Answer</option>
                        <option value="wrong_number">Wrong Number</option>
                        <option value="hold">On Hold</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <input
                        value={callNote}
                        onChange={(e) => setCallNote(e.target.value)}
                        placeholder="Add call or delivery note..."
                        className="flex-1 min-w-[160px] rounded-lg border border-[#D5DFE6] px-3 py-1.5 text-xs text-[#11222B]"
                      />
                      <button
                        type="submit"
                        disabled={savingCall}
                        className="px-3 py-1.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                      >
                        {savingCall ? 'Saving...' : 'Log Call'}
                      </button>
                    </form>
                  )}

                  {selectedOrder.callLogs && selectedOrder.callLogs.length > 0 && (
                    <div className="divide-y divide-[#EEF3F6] text-xs pt-1">
                      {selectedOrder.callLogs.map((log) => (
                        <div key={log.id} className="py-2 flex items-start justify-between gap-2">
                          <div>
                            <span className="font-semibold text-[#11222B] capitalize">
                              {log.outcome.replace(/_/g, ' ')}
                            </span>
                            {log.note && <span className="text-[#425560]"> — {log.note}</span>}
                            <div className="text-[11px] text-[#5A6D78]">by {log.actor}</div>
                          </div>
                          <span className="text-[11px] text-[#5A6D78] whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Manual Order Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <div>
                <h3 className="text-base font-bold text-[#11222B]">Create Manual Order</h3>
                <p className="text-xs text-[#5A6D78]">
                  Phone, WhatsApp, or showroom walk-in order (supports barcode scan)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateManualOrder} className="p-5 space-y-4 overflow-y-auto">
              {/* Barcode Scan + Product Search */}
              <div className="grid md:grid-cols-2 gap-3">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <ScanLine className="w-4 h-4 text-[#06718B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={manualBarcode}
                      onChange={(e) => setManualBarcode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleManualBarcodeLookup();
                        }
                      }}
                      placeholder="Scan barcode or SKU..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#D5DFE6] text-xs font-mono text-[#11222B]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleManualBarcodeLookup()}
                    className="px-3 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
                  >
                    Add
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-[#5A6D78] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={manualProdQuery}
                    onChange={(e) => setManualProdQuery(e.target.value)}
                    placeholder="Search products to add..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#D5DFE6] text-xs text-[#11222B]"
                  />
                </div>
              </div>

              {/* Quick Product Picker */}
              {manualSearchProducts.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-xl border border-[#E6EDF2] divide-y divide-[#EEF3F6]">
                  {manualSearchProducts.map((p) => (
                    <div
                      key={p.id}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-[#11222B]">{p.titleEn}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {p.variants.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            disabled={v.stockQty <= 0}
                            onClick={() =>
                              addLineToManualCart({
                                productId: p.id,
                                variantId: v.id,
                                titleEn: p.titleEn,
                                variantLabel: v.label,
                                sku: v.sku,
                                priceBdt: v.priceBdt,
                                maxStock: v.stockQty,
                              })
                            }
                            className="px-2 py-1 rounded-md border border-[#D5DFE6] bg-[#F8FAFC] hover:border-[#06718B] disabled:opacity-40"
                          >
                            + {v.label} ({formatBdt(v.priceBdt)} · {v.stockQty})
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Selected Items */}
              <div className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#11222B]">
                  <span>Selected Items ({manualLines.length})</span>
                  <span className="tabular-nums text-[#06718B]">
                    Subtotal: {formatBdt(manualSubtotal)}
                  </span>
                </div>
                {manualLines.length === 0 ? (
                  <div className="text-xs text-[#5A6D78] py-2">
                    Scan a barcode or pick a product variant above.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {manualLines.map((line) => (
                      <div
                        key={line.variantId}
                        className="flex items-center justify-between gap-2 bg-white rounded-lg border border-[#E6EDF2] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#11222B] truncate">
                            {line.titleEn} ({line.variantLabel})
                          </div>
                          <div className="text-[11px] font-mono text-[#5A6D78]">
                            {line.sku} · {formatBdt(line.priceBdt)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, line.maxStock)}
                            value={line.qty}
                            onChange={(e) => {
                              const nextQty = Math.max(
                                1,
                                Math.min(line.maxStock || 50, Number(e.target.value) || 1)
                              );
                              setManualLines((prev) =>
                                prev.map((it) =>
                                  it.variantId === line.variantId ? { ...it, qty: nextQty } : it
                                )
                              );
                            }}
                            className="w-14 rounded-md border border-[#D5DFE6] px-2 py-1 text-center font-semibold tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setManualLines((prev) =>
                                prev.filter((it) => it.variantId !== line.variantId)
                              )
                            }
                            className="p-1 text-[#CF2345] hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer & Payment Fields */}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  Customer Name *
                  <input
                    required
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    placeholder="Customer full name"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  BD Phone Number *
                  <input
                    required
                    value={mPhone}
                    onChange={(e) => setMPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B] font-mono"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  District
                  <select
                    value={mDistrict}
                    onChange={(e) => setMDistrict(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                  >
                    {sortedDistrictNames.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Upazila / Thana
                  <input
                    value={mUpazila}
                    onChange={(e) => setMUpazila(e.target.value)}
                    placeholder="e.g. Dhanmondi / Sadar"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560] sm:col-span-2">
                  Delivery Address
                  <input
                    value={mAddress}
                    onChange={(e) => setMAddress(e.target.value)}
                    placeholder="House, Road, Area (leave blank for Showroom Counter Pickup)"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Payment Method
                  <select
                    value={mPayment}
                    onChange={(e) => {
                      const val = e.target.value as 'cod' | 'bkash' | 'nagad' | 'pos_cash';
                      setMPayment(val);
                      if (val === 'pos_cash') {
                        setMZeroDelivery(true);
                        setMIsShipping(false);
                      } else {
                        setMZeroDelivery(false);
                        setMIsShipping(true);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                  >
                    <option value="cod">Cash on Delivery (COD)</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="pos_cash">Showroom Cash (Paid Immediately)</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Order / Payment Note (optional)
                  <input
                    value={mNote}
                    onChange={(e) => setMNote(e.target.value)}
                    placeholder="TrxID or delivery note"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-[#425560]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mZeroDelivery || mPayment === 'pos_cash'}
                    disabled={mPayment === 'pos_cash'}
                    onChange={(e) => setMZeroDelivery(e.target.checked)}
                    className="h-4 w-4 accent-[#06718B]"
                  />
                  Zero Delivery Fee (Showroom pickup / free shipping)
                </label>
                {mPayment === 'pos_cash' && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mIsShipping}
                      onChange={(e) => setMIsShipping(e.target.checked)}
                      className="h-4 w-4 accent-[#06718B]"
                    />
                    Requires courier shipping (sets status to Confirmed instead of Delivered)
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EDF2]">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingManual || manualLines.length === 0}
                  className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
                >
                  {creatingManual ? 'Creating...' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print Modal */}
      {printState && (
        <AdminPrintModal
          order={printState.order}
          mode={printState.mode}
          settings={settings}
          onChangeMode={(mode) => setPrintState((prev) => (prev ? { ...prev, mode } : null))}
          onClose={() => setPrintState(null)}
        />
      )}

      {/* Block Phone Confirmation */}
      <ConfirmModal
        open={Boolean(blockTarget)}
        title="Block Customer Phone?"
        message={
          blockTarget
            ? `Block ${blockTarget.phone} (${blockTarget.customerName}) from placing future COD orders? You can unblock them later in Settings.`
            : ''
        }
        confirmLabel="Block Phone"
        danger
        busy={blocking}
        onConfirm={() => void handleConfirmBlockPhone()}
        onCancel={() => setBlockTarget(null)}
      />
    </div>
  );
}
