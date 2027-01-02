import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  MessageSquare,
  Package,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import { formatBdt } from '../../shared/bd';
import {
  hasAnyPermission,
  hasPermission,
  type AdminPermission,
} from '../../shared/permissions';
import type {
  InventoryVariantRow,
  OrderRecord,
  OverviewMetrics,
} from '../../shared/types';
import {
  ORDER_STATUS_META,
  StatusBadge,
  extractErrorMessage,
  parseJsonSafe,
  type AdminTabId,
  type NotifyFn,
} from './AdminShared';

interface AdminDashboardTabProps {
  permissions: AdminPermission[];
  refreshTick: number;
  onNavigateTab: (tab: AdminTabId, preset?: { orderStatus?: string; inventoryFilter?: string }) => void;
  onNotify: NotifyFn;
}

export function AdminDashboardTab({
  permissions,
  refreshTick,
  onNavigateTab,
  onNotify,
}: AdminDashboardTabProps) {
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [pendingOrders, setPendingOrders] = useState<OrderRecord[]>([]);
  const [lowStockItems, setLowStockItems] = useState<InventoryVariantRow[]>([]);
  const [loading, setLoading] = useState(true);

  const canFinancial = hasPermission(permissions, 'analytics.financial');
  const canOrders = hasPermission(permissions, 'orders.view');
  const canInventory = hasPermission(permissions, 'inventory.view');
  const canEngagement = hasAnyPermission(permissions, ['coupons.manage', 'support.manage']);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const [ovRes, ordRes, invRes] = await Promise.all([
          adminFetch('/api/v1/admin/overview'),
          canOrders
            ? adminFetch('/api/v1/admin/orders?status=pending&limit=5&page=1')
            : Promise.resolve(null),
          canInventory
            ? adminFetch('/api/v1/admin/inventory/summary?filter=low_stock&limit=8&page=1')
            : Promise.resolve(null),
        ]);
        const [ovJson, ordJson, invJson] = await Promise.all([
          parseJsonSafe<OverviewMetrics>(ovRes),
          ordRes ? parseJsonSafe<{ items?: OrderRecord[] }>(ordRes) : Promise.resolve(null),
          invRes ? parseJsonSafe<{ items?: InventoryVariantRow[] }>(invRes) : Promise.resolve(null),
        ]);
        if (!active) return;
        if (!ovRes.ok || !ovJson) {
          onNotify(extractErrorMessage(ovJson, 'Could not load dashboard metrics.'), 'error');
        } else {
          setOverview(ovJson);
        }
        setPendingOrders(Array.isArray(ordJson?.items) ? ordJson.items : []);
        setLowStockItems(Array.isArray(invJson?.items) ? invJson.items : []);
      } catch {
        if (active) onNotify('Network error loading dashboard.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [refreshTick, onNotify, canOrders, canInventory]);

  const showFinancials = canFinancial && !overview?.financialRestricted;
  const openSupportTotal =
    (overview?.openTickets ?? 0) + (overview?.unreadInquiries ?? 0);

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div
        className={`grid grid-cols-2 lg:grid-cols-3 ${
          showFinancials ? 'xl:grid-cols-6' : 'xl:grid-cols-5'
        } gap-3.5`}
      >
        <button
          type="button"
          disabled={!canOrders}
          onClick={() => canOrders && onNavigateTab('orders', { orderStatus: 'pending' })}
          className="text-left rounded-2xl bg-white border border-[#DCE5EC] p-4 hover:border-[#06718B] transition-colors group disabled:cursor-default disabled:hover:border-[#DCE5EC]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A6D78]">Pending Orders</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#11222B] tabular-nums">
            {loading ? '—' : (overview?.pendingConfirmation ?? 0)}
          </div>
          {canOrders ? (
            <div className="mt-1 text-[11px] font-semibold text-[#06718B] inline-flex items-center gap-1 group-hover:underline">
              Review queue <ArrowRight className="w-3 h-3" />
            </div>
          ) : (
            <div className="mt-1 text-[11px] text-[#5A6D78]">Awaiting confirmation</div>
          )}
        </button>

        <button
          type="button"
          disabled={!canOrders}
          onClick={() => canOrders && onNavigateTab('orders', { orderStatus: 'all' })}
          className="text-left rounded-2xl bg-white border border-[#DCE5EC] p-4 hover:border-[#06718B] transition-colors disabled:cursor-default disabled:hover:border-[#DCE5EC]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A6D78]">Total / Delivered</span>
            <ShoppingBag className="w-4 h-4 text-[#06718B]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#11222B] tabular-nums">
            {loading ? '—' : (overview?.totalOrders ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-emerald-700 font-semibold inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            {loading ? '—' : (overview?.deliveredOrders ?? 0)} delivered
          </div>
        </button>

        {showFinancials && (
          <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5A6D78]">Delivered Revenue</span>
              <Banknote className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[#11222B] tabular-nums">
              {loading ? '—' : formatBdt(overview?.grossRevenueBdt ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-[#5A6D78]">
              Delivered orders total
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={!canOrders}
          onClick={() => canOrders && onNavigateTab('orders', { orderStatus: 'returned' })}
          className="text-left rounded-2xl bg-white border border-[#DCE5EC] p-4 hover:border-[#CF2345] transition-colors disabled:cursor-default disabled:hover:border-[#DCE5EC]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A6D78]">Returned / RTO</span>
            <RotateCcw className="w-4 h-4 text-[#CF2345]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#CF2345] tabular-nums">
            {loading ? '—' : (overview?.returnedOrders ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#5A6D78]">
            {showFinancials
              ? `RTO Loss: ${loading ? '—' : formatBdt(overview?.rtoLossBdt ?? 0)}`
              : 'Returned parcels'}
          </div>
        </button>

        <button
          type="button"
          disabled={!canInventory}
          onClick={() => canInventory && onNavigateTab('inventory', { inventoryFilter: 'low_stock' })}
          className="text-left rounded-2xl bg-white border border-[#DCE5EC] p-4 hover:border-amber-500 transition-colors group disabled:cursor-default disabled:hover:border-[#DCE5EC]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A6D78]">Low Stock (1–5)</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#11222B] tabular-nums">
            {loading ? '—' : (overview?.lowStockCount ?? 0)}
          </div>
          <div className="mt-1 text-[11px] font-semibold text-[#06718B] inline-flex items-center gap-1 group-hover:underline">
            {loading
              ? 'Checking stock…'
              : `${overview?.outOfStockCount ?? 0} out of stock`}
            {canInventory && <ArrowRight className="w-3 h-3" />}
          </div>
        </button>

        <button
          type="button"
          disabled={!canEngagement}
          onClick={() => canEngagement && onNavigateTab('engagement')}
          className="text-left rounded-2xl bg-white border border-[#DCE5EC] p-4 hover:border-[#06718B] transition-colors group disabled:cursor-default disabled:hover:border-[#DCE5EC]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#5A6D78]">Support & Inquiries</span>
            <MessageSquare className="w-4 h-4 text-[#06718B]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#11222B] tabular-nums">
            {loading ? '—' : openSupportTotal}
          </div>
          <div className="mt-1 text-[11px] text-[#5A6D78]">
            {overview?.openTickets ?? 0} tickets · {overview?.unreadInquiries ?? 0} inquiries
          </div>
        </button>
      </div>

      {/* Conditional Est. Net Profit banner — ONLY when user has financial permission & delivered COGS exist */}
      {!loading && showFinancials && overview?.hasDeliveredCogs && (
        <div className="rounded-2xl bg-white border border-[#DCE5EC] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#5A6D78]">
                Estimated Net Profit (Delivered Orders with Cost Price)
              </div>
              <div className="text-lg font-bold text-[#11222B] tabular-nums">
                {formatBdt(overview.netProfitBdt)}
              </div>
            </div>
          </div>
          <span className="text-xs text-[#5A6D78]">
            Calculated from delivered revenue minus recorded variant cost price & RTO loss.
          </span>
        </div>
      )}

      {/* Two-Column Action Panels */}
      {(canOrders || canInventory) && (
        <div className={`grid ${canOrders && canInventory ? 'lg:grid-cols-2' : ''} gap-5`}>
          {/* Recent Pending Orders */}
          {canOrders && (
            <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#11222B]">Recent Pending Orders</h2>
              <p className="text-xs text-[#5A6D78]">Latest 5 orders awaiting call confirmation</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('orders', { orderStatus: 'pending' })}
              className="text-xs font-semibold text-[#06718B] hover:underline inline-flex items-center gap-1"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-[#5A6D78]">Loading pending orders...</div>
          ) : pendingOrders.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#5A6D78] bg-[#F8FAFC] rounded-xl border border-dashed border-[#DCE5EC]">
              No pending orders right now. You are all caught up!
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F6]">
              {pendingOrders.map((ord) => {
                const statusMeta = ORDER_STATUS_META[ord.status] ?? {
                  label: ord.status,
                  className: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                return (
                  <div
                    key={ord.id}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#11222B]">{ord.orderNo}</span>
                        <StatusBadge label={statusMeta.label} className={statusMeta.className} />
                      </div>
                      <div className="mt-0.5 text-[#425560] truncate">
                        {ord.customerName} · {ord.phone} · {ord.district}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[#11222B] tabular-nums">
                        {formatBdt(ord.totalBdt)}
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('orders', { orderStatus: 'pending' })}
                        className="text-[11px] font-semibold text-[#06718B] hover:underline"
                      >
                        Process
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </section>
          )}

          {/* Low Stock Variants */}
          {canInventory && (
            <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#11222B]">Low Stock Variants</h2>
              <p className="text-xs text-[#5A6D78]">Active variants with 5 or fewer units available</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('inventory', { inventoryFilter: 'low_stock' })}
              className="text-xs font-semibold text-[#06718B] hover:underline inline-flex items-center gap-1"
            >
              Manage stock <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="py-8 text-center text-xs text-[#5A6D78]">Loading inventory alerts...</div>
          ) : lowStockItems.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#5A6D78] bg-[#F8FAFC] rounded-xl border border-dashed border-[#DCE5EC]">
              All active variants have healthy stock levels (&gt; 5 units).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                    <th className="py-2 font-semibold">Product / Variant</th>
                    <th className="py-2 font-semibold">SKU</th>
                    <th className="py-2 font-semibold text-right">Avail</th>
                    <th className="py-2 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F6]">
                  {lowStockItems.map((row) => (
                    <tr key={row.variantId}>
                      <td className="py-2.5 pr-2">
                        <div className="font-semibold text-[#11222B] truncate max-w-[200px]">
                          {row.productTitleEn}
                        </div>
                        <div className="text-[11px] text-[#5A6D78]">{row.label}</div>
                      </td>
                      <td className="py-2.5 pr-2 font-mono text-[11px] text-[#425560]">
                        {row.sku}
                      </td>
                      <td className="py-2.5 pr-2 text-right">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                            row.stockQty <= 0
                              ? 'bg-rose-50 text-[#CF2345]'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {row.stockQty}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigateTab('inventory', { inventoryFilter: 'low_stock' })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#06718B]/10 text-[#06718B] font-semibold hover:bg-[#06718B]/20"
                        >
                          <Package className="w-3 h-3" />
                          Restock
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
