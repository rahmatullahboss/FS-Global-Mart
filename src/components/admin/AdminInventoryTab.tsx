import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Barcode,
  ChevronDown,
  ChevronUp,
  History,
  Layers,
  Printer,
  ScanLine,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import { formatBdt } from '../../shared/bd';
import { hasPermission, type AdminPermission } from '../../shared/permissions';
import type { InventoryVariantRow, Product, StockMovementRecord } from '../../shared/types';
import { AdminBarcodeModal, type BarcodeLabelCandidate } from './AdminBarcodeModal';
import {
  PaginationBar,
  extractErrorMessage,
  parseJsonSafe,
  useDebouncedValue,
  type NotifyFn,
} from './AdminShared';

type InventoryFilter = 'all' | 'low_stock' | 'out_of_stock' | 'no_barcode';

interface InventorySummaryCounts {
  totalVariants: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  missingBarcodeCount: number;
}

interface AdminInventoryTabProps {
  storeName: string;
  permissions: AdminPermission[];
  initialFilter?: string;
  refreshTick: number;
  onCatalogChanged: () => void;
  onNotify: NotifyFn;
}

export function AdminInventoryTab({
  storeName,
  permissions,
  initialFilter,
  refreshTick,
  onCatalogChanged,
  onNotify,
}: AdminInventoryTabProps) {
  const canStockIn = hasPermission(permissions, 'inventory.stock_in');
  const canStockOut = hasPermission(permissions, 'inventory.stock_out');
  const canBarcodes = hasPermission(permissions, 'inventory.barcodes');
  const canViewCost = hasPermission(permissions, 'products.view_cost');
  const [filter, setFilter] = useState<InventoryFilter>(() =>
    initialFilter === 'low_stock' ||
    initialFilter === 'out_of_stock' ||
    initialFilter === 'no_barcode'
      ? initialFilter
      : 'all'
  );
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<InventoryVariantRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<InventorySummaryCounts>({
    totalVariants: 0,
    totalUnits: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    missingBarcodeCount: 0,
  });
  const [loading, setLoading] = useState(true);

  // Quick Barcode Scan bar
  const [scanInput, setScanInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scannedVariant, setScannedVariant] = useState<InventoryVariantRow | null>(null);

  // Modals
  const [stockInTarget, setStockInTarget] = useState<InventoryVariantRow | null>(null);
  const [stockInQty, setStockInQty] = useState('10');
  const [stockInCost, setStockInCost] = useState('');
  const [stockInNote, setStockInNote] = useState('');
  const [stockInAutoBarcode, setStockInAutoBarcode] = useState(true);
  const [stockInBusy, setStockInBusy] = useState(false);
  const [stockInResult, setStockInResult] = useState<{
    candidate: BarcodeLabelCandidate;
    qtyAdded: number;
  } | null>(null);

  const [stockOutTarget, setStockOutTarget] = useState<InventoryVariantRow | null>(null);
  const [stockOutQty, setStockOutQty] = useState('1');
  const [stockOutReason, setStockOutReason] = useState<'damage_writeoff' | 'pos_sale'>('damage_writeoff');
  const [stockOutNote, setStockOutNote] = useState('');
  const [stockOutBusy, setStockOutBusy] = useState(false);

  const [barcodeModalItems, setBarcodeModalItems] = useState<BarcodeLabelCandidate[] | null>(null);
  const [generatingBarcodeId, setGeneratingBarcodeId] = useState<string | null>(null);
  const [generatingAllBarcodes, setGeneratingAllBarcodes] = useState(false);

  // Bundle / Multi-Size Stock-In Modal
  const [bundleModalOpen, setBundleModalOpen] = useState(false);
  const [bundleProducts, setBundleProducts] = useState<Product[]>([]);
  const [bundleLoadingProducts, setBundleLoadingProducts] = useState(false);
  const [bundleProductQuery, setBundleProductQuery] = useState('');
  const debouncedBundleQuery = useDebouncedValue(bundleProductQuery, 300);
  const [bundleProductId, setBundleProductId] = useState('');
  const [selectedBundleCache, setSelectedBundleCache] = useState<Product | null>(null);
  const [bundleCount, setBundleCount] = useState('10');
  const [perBundleQtyMap, setPerBundleQtyMap] = useState<Record<string, number>>({});
  const [bundleCost, setBundleCost] = useState('');
  const [bundleNote, setBundleNote] = useState('');
  const [bundleAutoBarcode, setBundleAutoBarcode] = useState(true);
  const [bundleBusy, setBundleBusy] = useState(false);
  const [bundleResult, setBundleResult] = useState<{
    candidates: BarcodeLabelCandidate[];
    totalUnitsAdded: number;
  } | null>(null);

  // Collapsible Recent Stock Movements (lazy-loaded)
  const [movementsOpen, setMovementsOpen] = useState(false);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(false);

  useEffect(() => {
    if (
      initialFilter === 'all' ||
      initialFilter === 'low_stock' ||
      initialFilter === 'out_of_stock' ||
      initialFilter === 'no_barcode'
    ) {
      setFilter(initialFilter);
      setPage(1);
    }
  }, [initialFilter]);

  const loadInventory = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: '30',
          filter,
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
        });
        const res = await adminFetch(`/api/v1/admin/inventory/summary?${qs.toString()}`);
        const json = await parseJsonSafe<{
          items?: InventoryVariantRow[];
          total?: number;
          summary?: InventorySummaryCounts;
        }>(res);
        if (!res.ok || !json) {
          onNotify(extractErrorMessage(json, 'Could not load stock summary.'), 'error');
          return;
        }
        setRows(Array.isArray(json.items) ? json.items : []);
        setTotal(json.total ?? 0);
        if (json.summary) setSummary(json.summary);
      } catch {
        onNotify('Network error loading stock summary.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, filter, debouncedSearch, onNotify]
  );

  useEffect(() => {
    void loadInventory(rows.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadInventory, refreshTick]);

  const loadMovements = useCallback(async () => {
    setMovementsLoading(true);
    try {
      const res = await adminFetch('/api/v1/admin/movements?limit=30&page=1');
      const json = await parseJsonSafe<{ items?: StockMovementRecord[] }>(res);
      if (res.ok && Array.isArray(json?.items)) {
        setMovements(json.items);
      }
    } finally {
      setMovementsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (movementsOpen) {
      void loadMovements();
    }
  }, [movementsOpen, refreshTick, loadMovements]);

  const handleBarcodeScan = async (e: FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim();
    if (!code) return;
    setScanning(true);
    try {
      const res = await adminFetch(`/api/v1/admin/variants/by-barcode/${encodeURIComponent(code)}`);
      const json = await parseJsonSafe<{ item?: InventoryVariantRow }>(res);
      if (!res.ok || !json?.item) {
        setScannedVariant(null);
        onNotify(extractErrorMessage(json, `No variant found for "${code}".`), 'error');
        return;
      }
      setScannedVariant(json.item);
      setScanInput('');
      onNotify(`Matched ${json.item.productTitleEn} (${json.item.label}).`, 'info');
    } catch {
      onNotify('Network error during barcode lookup.', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleGenerateBarcode = async (row: InventoryVariantRow) => {
    setGeneratingBarcodeId(row.variantId);
    try {
      const res = await adminFetch(
        `/api/v1/admin/variants/${encodeURIComponent(row.variantId)}/barcode`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      const json = await parseJsonSafe<{ barcode?: string }>(res);
      if (!res.ok || !json?.barcode) {
        onNotify(extractErrorMessage(json, 'Could not generate barcode.'), 'error');
        return;
      }
      const nextCode = json.barcode;
      setRows((prev) =>
        prev.map((item) =>
          item.variantId === row.variantId ? { ...item, barcode: nextCode } : item
        )
      );
      if (!row.barcode) {
        setSummary((prev) => ({
          ...prev,
          missingBarcodeCount: Math.max(0, prev.missingBarcodeCount - 1),
        }));
      }
      if (scannedVariant?.variantId === row.variantId) {
        setScannedVariant((prev) => (prev ? { ...prev, barcode: nextCode } : null));
      }
      onNotify(`Assigned barcode ${nextCode} to ${row.sku}.`, 'success');
      if (filter === 'no_barcode') {
        void loadInventory(true);
      }
    } catch {
      onNotify('Network error generating barcode.', 'error');
    } finally {
      setGeneratingBarcodeId(null);
    }
  };

  const handleGenerateAllMissingBarcodes = async () => {
    setGeneratingAllBarcodes(true);
    try {
      const res = await adminFetch('/api/v1/admin/variants/barcodes/generate-missing', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const json = await parseJsonSafe<{
        updatedCount?: number;
        items?: Array<{ variantId: string; sku: string; barcode: string }>;
      }>(res);
      if (!res.ok || !json) {
        onNotify(extractErrorMessage(json, 'Could not generate missing barcodes.'), 'error');
        return;
      }
      const count = json.updatedCount ?? 0;
      if (count === 0) {
        onNotify('All active variants already have barcodes.', 'info');
      } else {
        onNotify(`Generated unique 12-digit barcodes for ${count} variants.`, 'success');
        void loadInventory(true);
      }
    } catch {
      onNotify('Network error generating missing barcodes.', 'error');
    } finally {
      setGeneratingAllBarcodes(false);
    }
  };

  const openStockIn = (row: InventoryVariantRow) => {
    setStockInTarget(row);
    setStockInQty('10');
    setStockInCost(row.costPriceBdt > 0 ? String(row.costPriceBdt) : '');
    setStockInNote('');
    setStockInAutoBarcode(!row.barcode);
    setStockInResult(null);
  };

  const submitStockIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!stockInTarget) return;
    const qty = Math.max(1, Math.floor(Number(stockInQty) || 0));
    if (qty <= 0) return;
    setStockInBusy(true);
    try {
      const payload: Record<string, unknown> = {
        variantId: stockInTarget.variantId,
        qty,
        note: stockInNote.trim() || undefined,
        autoGenerateBarcode: stockInAutoBarcode,
      };
      if (canViewCost && stockInCost.trim() !== '') {
        payload.costPriceBdt = Math.max(0, Math.floor(Number(stockInCost) || 0));
      }
      const res = await adminFetch('/api/v1/admin/inventory/stock-in', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = await parseJsonSafe<{
        variantId?: string;
        barcode?: string;
        stockQty?: number;
      }>(res);
      if (!res.ok || !json) {
        onNotify(extractErrorMessage(json, 'Could not receive stock.'), 'error');
        return;
      }
      const assignedBarcode = json.barcode || stockInTarget.barcode || undefined;
      onNotify(
        `Added +${qty} units to ${stockInTarget.sku} (New stock: ${json.stockQty}).`,
        'success'
      );
      setStockInResult({
        qtyAdded: qty,
        candidate: {
          variantId: stockInTarget.variantId,
          productTitle: stockInTarget.productTitleEn,
          variantLabel: stockInTarget.label,
          sku: stockInTarget.sku,
          barcode: assignedBarcode,
          priceBdt: stockInTarget.priceBdt,
          defaultCopies: qty,
        },
      });
      if (scannedVariant?.variantId === stockInTarget.variantId) {
        setScannedVariant((prev) =>
          prev
            ? {
                ...prev,
                stockQty: json.stockQty ?? prev.stockQty + qty,
                barcode: assignedBarcode ?? prev.barcode,
              }
            : null
        );
      }
      onCatalogChanged();
      void loadInventory(true);
      if (movementsOpen) void loadMovements();
    } catch {
      onNotify('Network error saving stock-in.', 'error');
    } finally {
      setStockInBusy(false);
    }
  };

  const openStockOut = (row: InventoryVariantRow) => {
    setStockOutTarget(row);
    setStockOutQty('1');
    setStockOutReason('damage_writeoff');
    setStockOutNote('');
  };

  const submitStockOut = async (e: FormEvent) => {
    e.preventDefault();
    if (!stockOutTarget) return;
    const qty = Math.max(1, Math.floor(Number(stockOutQty) || 0));
    setStockOutBusy(true);
    try {
      const res = await adminFetch('/api/v1/admin/inventory/stock-out', {
        method: 'POST',
        body: JSON.stringify({
          variantId: stockOutTarget.variantId,
          qty,
          reason: stockOutReason,
          note: stockOutNote.trim() || undefined,
        }),
      });
      const json = await parseJsonSafe<{ stockQty?: number }>(res);
      if (!res.ok || !json) {
        onNotify(extractErrorMessage(json, 'Could not deduct stock.'), 'error');
        return;
      }
      onNotify(
        `Deducted -${qty} units from ${stockOutTarget.sku} (New stock: ${json.stockQty}).`,
        'success'
      );
      if (scannedVariant?.variantId === stockOutTarget.variantId) {
        setScannedVariant((prev) =>
          prev ? { ...prev, stockQty: json.stockQty ?? Math.max(0, prev.stockQty - qty) } : null
        );
      }
      setStockOutTarget(null);
      onCatalogChanged();
      void loadInventory(true);
      if (movementsOpen) void loadMovements();
    } catch {
      onNotify('Network error saving stock-out.', 'error');
    } finally {
      setStockOutBusy(false);
    }
  };

  const quickAdjustScanned = async (delta: number) => {
    if (!scannedVariant) return;
    const endpoint =
      delta > 0 ? '/api/v1/admin/inventory/stock-in' : '/api/v1/admin/inventory/stock-out';
    const body =
      delta > 0
        ? { variantId: scannedVariant.variantId, qty: delta, autoGenerateBarcode: true }
        : { variantId: scannedVariant.variantId, qty: Math.abs(delta), reason: 'pos_sale' };
    try {
      const res = await adminFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      const json = await parseJsonSafe<{ stockQty?: number; barcode?: string }>(res);
      if (!res.ok || !json) {
        onNotify(extractErrorMessage(json, 'Stock adjustment failed.'), 'error');
        return;
      }
      setScannedVariant((prev) =>
        prev
          ? {
              ...prev,
              stockQty: json.stockQty ?? prev.stockQty + delta,
              barcode: json.barcode ?? prev.barcode,
            }
          : null
      );
      onNotify(
        `${delta > 0 ? '+' : ''}${delta} applied to ${scannedVariant.sku} (Now ${json.stockQty}).`,
        'success'
      );
      onCatalogChanged();
      void loadInventory(true);
    } catch {
      onNotify('Network error adjusting stock.', 'error');
    }
  };

  const toLabelCandidate = (row: InventoryVariantRow, copies = 1): BarcodeLabelCandidate => ({
    variantId: row.variantId,
    productTitle: row.productTitleEn,
    variantLabel: row.label,
    sku: row.sku,
    barcode: row.barcode ?? undefined,
    priceBdt: row.priceBdt,
    defaultCopies: copies,
  });

  const selectBundleProduct = useCallback(
    (product: Product) => {
      setBundleProductId(product.id);
      setSelectedBundleCache(product);
      const nextMap: Record<string, number> = {};
      for (const v of product.variants) {
        nextMap[v.id] = 1;
      }
      setPerBundleQtyMap(nextMap);
      const firstCost = canViewCost ? product.variants[0]?.costPriceBdt : undefined;
      setBundleCost(firstCost ? String(firstCost) : '');
    },
    [canViewCost]
  );

  const openBundleModal = () => {
    setBundleModalOpen(true);
    setBundleResult(null);
    setBundleCount('10');
    setBundleNote('');
    setBundleAutoBarcode(true);
    setBundleProductQuery('');
    setBundleProductId('');
    setSelectedBundleCache(null);
  };

  useEffect(() => {
    if (!bundleModalOpen) return;
    let active = true;
    const loadBundleProducts = async () => {
      setBundleLoadingProducts(true);
      try {
        const qs = new URLSearchParams({
          status: 'active',
          limit: '30',
          page: '1',
          ...(debouncedBundleQuery.trim() ? { q: debouncedBundleQuery.trim() } : {}),
        });
        const res = await adminFetch(`/api/v1/admin/products?${qs.toString()}`);
        const json = await parseJsonSafe<{ items?: Product[] }>(res);
        if (!active) return;
        const list = Array.isArray(json?.items) ? json.items : [];
        setBundleProducts(list);
        if (list.length > 0 && (!bundleProductId || !list.some((p) => p.id === bundleProductId))) {
          selectBundleProduct(list[0]!);
        }
      } catch {
        if (active) onNotify('Could not load products for bundle stock-in.', 'error');
      } finally {
        if (active) setBundleLoadingProducts(false);
      }
    };
    void loadBundleProducts();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleModalOpen, debouncedBundleQuery, selectBundleProduct, onNotify]);

  const filteredBundleProducts = bundleProducts;

  const selectedBundleProduct =
    bundleProducts.find((p) => p.id === bundleProductId) ??
    (selectedBundleCache && selectedBundleCache.id === bundleProductId
      ? selectedBundleCache
      : bundleProducts[0] ?? null);

  const parsedBundleCount = Math.max(1, Math.min(1000, Math.floor(Number(bundleCount) || 1)));

  const bundlePlannedItems = (selectedBundleProduct?.variants ?? [])
    .map((v) => {
      const perBundle = Math.max(0, Math.floor(perBundleQtyMap[v.id] ?? 0));
      return {
        variant: v,
        perBundle,
        totalQty: perBundle * parsedBundleCount,
      };
    })
    .filter((entry) => entry.totalQty > 0);

  const bundleTotalUnits = bundlePlannedItems.reduce((sum, entry) => sum + entry.totalQty, 0);

  const submitBundleStockIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBundleProduct || bundlePlannedItems.length === 0) {
      onNotify('Enter quantity for at least one size.', 'error');
      return;
    }
    const parsedCost =
      canViewCost && bundleCost.trim() ? Math.max(0, Math.floor(Number(bundleCost))) : undefined;
    setBundleBusy(true);
    try {
      const res = await adminFetch('/api/v1/admin/inventory/bulk-stock-in', {
        method: 'POST',
        body: JSON.stringify({
          items: bundlePlannedItems.map((entry) => ({
            variantId: entry.variant.id,
            qty: entry.totalQty,
            ...(parsedCost !== undefined ? { costPriceBdt: parsedCost } : {}),
          })),
          note:
            bundleNote.trim() ||
            `Bundle stock-in (${parsedBundleCount} set${parsedBundleCount > 1 ? 's' : ''})`,
          autoGenerateBarcode: bundleAutoBarcode,
        }),
      });
      const json = await parseJsonSafe<{
        items?: Array<{
          variantId: string;
          productTitleEn: string;
          label: string;
          sku: string;
          barcode: string | null;
          priceBdt: number;
          qtyAdded: number;
        }>;
        totalUnitsAdded?: number;
        error?: { message?: string };
      }>(res);
      if (!res.ok || !Array.isArray(json?.items)) {
        onNotify(extractErrorMessage(json, 'Bundle stock-in failed.'), 'error');
        return;
      }
      const candidates: BarcodeLabelCandidate[] = json.items.map((it) => ({
        variantId: it.variantId,
        productTitle: it.productTitleEn,
        variantLabel: it.label,
        sku: it.sku,
        barcode: it.barcode ?? undefined,
        priceBdt: it.priceBdt,
        defaultCopies: it.qtyAdded,
      }));
      const totalAdded = json.totalUnitsAdded ?? bundleTotalUnits;
      setBundleResult({ candidates, totalUnitsAdded: totalAdded });
      onNotify(
        `Received +${totalAdded} units across ${candidates.length} size${candidates.length > 1 ? 's' : ''}.`,
        'success'
      );
      onCatalogChanged();
      void loadInventory(true);
      if (movementsOpen) void loadMovements();
    } catch {
      onNotify('Network error during bundle stock-in.', 'error');
    } finally {
      setBundleBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl bg-white border border-[#DCE5EC] p-3.5">
          <div className="text-[11px] font-semibold text-[#5A6D78]">Active Variants</div>
          <div className="mt-1 text-xl font-bold text-[#11222B] tabular-nums">
            {summary.totalVariants}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#DCE5EC] p-3.5">
          <div className="text-[11px] font-semibold text-[#5A6D78]">Total Units On Hand</div>
          <div className="mt-1 text-xl font-bold text-[#06718B] tabular-nums">
            {summary.totalUnits}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setFilter('low_stock');
            setPage(1);
          }}
          className="text-left rounded-xl bg-white border border-[#DCE5EC] p-3.5 hover:border-amber-400"
        >
          <div className="text-[11px] font-semibold text-[#5A6D78]">Low Stock (1–5)</div>
          <div className="mt-1 text-xl font-bold text-amber-700 tabular-nums">
            {summary.lowStockCount}
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFilter('out_of_stock');
            setPage(1);
          }}
          className="text-left rounded-xl bg-white border border-[#DCE5EC] p-3.5 hover:border-[#CF2345]"
        >
          <div className="text-[11px] font-semibold text-[#5A6D78]">Out of Stock</div>
          <div className="mt-1 text-xl font-bold text-[#CF2345] tabular-nums">
            {summary.outOfStockCount}
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFilter('no_barcode');
            setPage(1);
          }}
          className="text-left rounded-xl bg-white border border-[#DCE5EC] p-3.5 hover:border-[#06718B]"
        >
          <div className="text-[11px] font-semibold text-[#5A6D78]">Missing Barcode</div>
          <div className="mt-1 text-xl font-bold text-[#11222B] tabular-nums">
            {summary.missingBarcodeCount}
          </div>
        </button>
      </div>

      {/* Quick Barcode Scan Bar */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-3">
        <form onSubmit={handleBarcodeScan} className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#06718B]">
            <ScanLine className="w-4 h-4" />
            Quick Barcode / SKU Scanner
          </div>
          <input
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Scan thermal barcode or type SKU and press Enter..."
            className="flex-1 min-w-[220px] rounded-lg border border-[#D5DFE6] bg-[#F8FAFC] px-3 py-2 text-sm text-[#11222B] font-mono focus:bg-white focus:border-[#06718B] outline-none"
          />
          <button
            type="submit"
            disabled={scanning || !scanInput.trim()}
            className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
          >
            {scanning ? 'Looking up...' : 'Lookup'}
          </button>
        </form>

        {scannedVariant && (
          <div className="rounded-xl border border-[#06718B]/30 bg-[#06718B]/5 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#11222B]">
                {scannedVariant.productTitleEn}{' '}
                <span className="font-normal text-[#5A6D78]">({scannedVariant.label})</span>
              </div>
              <div className="text-xs text-[#425560] font-mono mt-0.5">
                SKU: {scannedVariant.sku} · Barcode: {scannedVariant.barcode || 'Not assigned'} ·
                Price: {formatBdt(scannedVariant.priceBdt)} · Available:{' '}
                <strong className="text-[#06718B]">{scannedVariant.stockQty}</strong>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {canStockIn && (
                <>
                  <button
                    type="button"
                    onClick={() => void quickAdjustScanned(1)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    +1 In
                  </button>
                  <button
                    type="button"
                    onClick={() => void quickAdjustScanned(5)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                  >
                    +5 In
                  </button>
                  <button
                    type="button"
                    onClick={() => openStockIn(scannedVariant)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#06718B] text-[#06718B] bg-white text-xs font-semibold hover:bg-[#06718B]/10"
                  >
                    Stock In...
                  </button>
                </>
              )}
              {canStockOut && (
                <button
                  type="button"
                  onClick={() => openStockOut(scannedVariant)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#CF2345] text-[#CF2345] bg-white text-xs font-semibold hover:bg-rose-50"
                >
                  Stock Out...
                </button>
              )}
              {canBarcodes && (
                <button
                  type="button"
                  onClick={() => setBarcodeModalItems([toLabelCandidate(scannedVariant, 1)])}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#11222B] text-white text-xs font-semibold hover:bg-[#1E3542]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Label
                </button>
              )}
              <button
                type="button"
                onClick={() => setScannedVariant(null)}
                aria-label="Clear scanned item"
                className="p-1.5 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Filters & Stock Table */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All Variants'],
                ['low_stock', 'Low Stock (≤5)'],
                ['out_of_stock', 'Out of Stock'],
                ['no_barcode', 'No Barcode'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  filter === key
                    ? 'bg-[#06718B] text-white'
                    : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E8EFF4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-[#5A6D78] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search title, SKU, barcode..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D5DFE6] text-xs text-[#11222B] focus:border-[#06718B] outline-none"
              />
            </div>
            {canBarcodes && summary.missingBarcodeCount > 0 && (
              <button
                type="button"
                onClick={() => void handleGenerateAllMissingBarcodes()}
                disabled={generatingAllBarcodes}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {generatingAllBarcodes
                  ? 'Generating...'
                  : `Generate All Missing (${summary.missingBarcodeCount})`}
              </button>
            )}
            {canStockIn && (
              <button
                type="button"
                onClick={openBundleModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                Bundle / Multi-Size Stock-In
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                <th className="py-2.5 pr-3 font-semibold">Product & Variant</th>
                <th className="py-2.5 pr-3 font-semibold">SKU / Barcode</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Available</th>
                <th className="py-2.5 pr-3 font-semibold text-right">In Orders</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Delivered</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Price / Cost</th>
                <th className="py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#5A6D78]">
                    Loading stock inventory...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#5A6D78]">
                    No variants match the current filter.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.variantId} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        {row.imageUrl ? (
                          <img
                            src={row.imageUrl}
                            alt={row.productTitleEn}
                            className="w-9 h-9 rounded-lg object-cover border border-[#E6EDF2] shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-[#F4F6F8] border border-[#E6EDF2] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-[#11222B] truncate max-w-[220px]">
                            {row.productTitleEn}
                          </div>
                          <div className="text-[11px] text-[#5A6D78]">{row.label}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-mono text-[11px] text-[#11222B]">{row.sku}</div>
                      {row.barcode ? (
                        <div className="font-mono text-[11px] text-[#06718B] inline-flex items-center gap-1">
                          <Barcode className="w-3 h-3" />
                          {row.barcode}
                        </div>
                      ) : canBarcodes ? (
                        <button
                          type="button"
                          onClick={() => void handleGenerateBarcode(row)}
                          disabled={generatingBarcodeId === row.variantId}
                          className="text-[11px] font-semibold text-amber-700 hover:underline inline-flex items-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          {generatingBarcodeId === row.variantId
                            ? 'Generating...'
                            : 'Generate Barcode'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#5A6D78]">No barcode</span>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                          row.stockQty <= 0
                            ? 'bg-rose-50 text-[#CF2345]'
                            : row.stockQty <= 5
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {row.stockQty}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums font-semibold text-[#425560]">
                      {row.reservedQty}
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums text-[#5A6D78]">
                      {row.deliveredQty}
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums">
                      <div className="font-semibold text-[#11222B]">{formatBdt(row.priceBdt)}</div>
                      {canViewCost && row.costPriceBdt > 0 && (
                        <div className="text-[10px] text-[#5A6D78]">
                          Cost: {formatBdt(row.costPriceBdt)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canStockIn && (
                          <button
                            type="button"
                            onClick={() => openStockIn(row)}
                            title="Receive Stock (Stock-In)"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                          >
                            <ArrowUpCircle className="w-3.5 h-3.5" />
                            In
                          </button>
                        )}
                        {canStockOut && (
                          <button
                            type="button"
                            onClick={() => openStockOut(row)}
                            title="Deduct Stock (Stock-Out)"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 text-[#CF2345] font-semibold hover:bg-rose-100"
                          >
                            <ArrowDownCircle className="w-3.5 h-3.5" />
                            Out
                          </button>
                        )}
                        {canBarcodes && (
                          <button
                            type="button"
                            onClick={() => setBarcodeModalItems([toLabelCandidate(row, 1)])}
                            title="Print Thermal Barcode Label"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#F4F6F8] text-[#11222B] font-semibold hover:bg-[#E4EBF0]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Label
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar page={page} limit={30} total={total} onPageChange={setPage} />
      </div>

      {/* Collapsible Recent Stock Movements */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] overflow-hidden">
        <button
          type="button"
          onClick={() => setMovementsOpen((o) => !o)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-[#F8FAFC]"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#06718B]" />
            <span className="text-sm font-bold text-[#11222B]">Recent Stock Movements</span>
            <span className="text-xs text-[#5A6D78]">(Last 30 audit entries)</span>
          </div>
          {movementsOpen ? (
            <ChevronUp className="w-4 h-4 text-[#5A6D78]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#5A6D78]" />
          )}
        </button>

        {movementsOpen && (
          <div className="px-5 pb-4 border-t border-[#E6EDF2] overflow-x-auto">
            {movementsLoading ? (
              <div className="py-6 text-center text-xs text-[#5A6D78]">Loading movements...</div>
            ) : movements.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#5A6D78]">No stock movements yet.</div>
            ) : (
              <table className="w-full text-xs text-left mt-2">
                <thead>
                  <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                    <th className="py-2 pr-3 font-semibold">Time</th>
                    <th className="py-2 pr-3 font-semibold">Product / SKU</th>
                    <th className="py-2 pr-3 font-semibold text-right">Delta</th>
                    <th className="py-2 pr-3 font-semibold text-right">Balance</th>
                    <th className="py-2 pr-3 font-semibold">Reason</th>
                    <th className="py-2 font-semibold">Note / Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F6]">
                  {movements.map((mv) => (
                    <tr key={mv.id}>
                      <td className="py-2 pr-3 text-[#5A6D78] whitespace-nowrap">
                        {new Date(mv.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-[#11222B]">{mv.productTitle}</div>
                        <div className="font-mono text-[11px] text-[#5A6D78]">{mv.variantSku}</div>
                      </td>
                      <td className="py-2 pr-3 text-right font-bold tabular-nums">
                        <span className={mv.deltaQty >= 0 ? 'text-emerald-700' : 'text-[#CF2345]'}>
                          {mv.deltaQty >= 0 ? `+${mv.deltaQty}` : mv.deltaQty}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[#11222B]">
                        {mv.balanceAfter}
                      </td>
                      <td className="py-2 pr-3 text-[#425560]">
                        {mv.reason.replace(/_/g, ' ')}
                        {mv.refOrderNo ? ` (${mv.refOrderNo})` : ''}
                      </td>
                      <td className="py-2 text-[#5A6D78]">
                        {mv.note ? `${mv.note} · ` : ''}
                        {mv.actor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Receive New Stock (Stock-In) Modal */}
      {stockInTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <div>
                <h3 className="text-base font-bold text-[#11222B]">Receive New Stock (Stock-In)</h3>
                <p className="text-xs text-[#5A6D78]">
                  {stockInTarget.productTitleEn} ({stockInTarget.label})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockInTarget(null)}
                className="p-1 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {stockInResult ? (
              <div className="p-5 space-y-4">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 space-y-1">
                  <div className="font-bold text-sm">
                    +{stockInResult.qtyAdded} units received successfully!
                  </div>
                  <div>
                    SKU: <span className="font-mono">{stockInResult.candidate.sku}</span>
                    {stockInResult.candidate.barcode && (
                      <>
                        {' '}
                        · Barcode:{' '}
                        <span className="font-mono font-bold">
                          {stockInResult.candidate.barcode}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStockInTarget(null)}
                    className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cand = stockInResult.candidate;
                      setStockInTarget(null);
                      setBarcodeModalItems([cand]);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print {stockInResult.qtyAdded} Barcode Labels Now
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitStockIn} className="p-5 space-y-4">
                <div className={`grid ${canViewCost ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                  <label className="block text-xs font-semibold text-[#425560]">
                    Quantity Received *
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      required
                      value={stockInQty}
                      onChange={(e) => setStockInQty(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B] tabular-nums"
                    />
                  </label>
                  {canViewCost && (
                    <label className="block text-xs font-semibold text-[#425560]">
                      Unit Cost Price (৳, optional)
                      <input
                        type="number"
                        min={0}
                        value={stockInCost}
                        onChange={(e) => setStockInCost(e.target.value)}
                        placeholder="e.g. 650"
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B] tabular-nums"
                      />
                    </label>
                  )}
                </div>
                <label className="block text-xs font-semibold text-[#425560]">
                  Note / Supplier Batch (optional)
                  <input
                    value={stockInNote}
                    onChange={(e) => setStockInNote(e.target.value)}
                    placeholder="e.g. Chawkbazar batch #14"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B]"
                  />
                </label>
                {!stockInTarget.barcode && (
                  <label className="flex items-center gap-2 text-xs text-[#425560] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stockInAutoBarcode}
                      onChange={(e) => setStockInAutoBarcode(e.target.checked)}
                      className="h-4 w-4 accent-[#06718B]"
                    />
                    Auto-generate 12-digit compact thermal barcode if missing
                  </label>
                )}
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setStockInTarget(null)}
                    className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={stockInBusy}
                    className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                  >
                    {stockInBusy ? 'Saving...' : 'Confirm Stock-In'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Stock-Out Modal */}
      {stockOutTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <div>
                <h3 className="text-base font-bold text-[#11222B]">Stock-Out / Write-Off</h3>
                <p className="text-xs text-[#5A6D78]">
                  {stockOutTarget.productTitleEn} ({stockOutTarget.label}) · Available:{' '}
                  <strong>{stockOutTarget.stockQty}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockOutTarget(null)}
                className="p-1 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitStockOut} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  Quantity to Deduct *
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, stockOutTarget.stockQty)}
                    required
                    value={stockOutQty}
                    onChange={(e) => setStockOutQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B] tabular-nums"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Reason
                  <select
                    value={stockOutReason}
                    onChange={(e) =>
                      setStockOutReason(e.target.value as 'damage_writeoff' | 'pos_sale')
                    }
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B] bg-white"
                  >
                    <option value="damage_writeoff">Damage / Lost / Audit</option>
                    <option value="pos_sale">Counter / Walk-in Sale</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs font-semibold text-[#425560]">
                Note (optional)
                <input
                  value={stockOutNote}
                  onChange={(e) => setStockOutNote(e.target.value)}
                  placeholder="Reason details..."
                  className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B]"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockOutTarget(null)}
                  className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={stockOutBusy}
                  className="px-4 py-2 rounded-lg bg-[#CF2345] text-white text-xs font-semibold hover:bg-[#B21C3A] disabled:opacity-60"
                >
                  {stockOutBusy ? 'Deducting...' : 'Confirm Stock-Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bundle / Multi-Size Stock-In Modal */}
      {bundleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-xl bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#06718B]" />
                <div>
                  <h3 className="text-base font-bold text-[#11222B]">
                    Bundle / Multi-Size Stock-In
                  </h3>
                  <p className="text-xs text-[#5A6D78]">
                    Receive full size-set bundles (e.g. 10 bundles × S/M/L) and print all size
                    barcodes together
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBundleModalOpen(false)}
                className="p-1 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bundleResult ? (
              <div className="p-5 space-y-4 overflow-y-auto">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 space-y-2">
                  <div className="font-bold text-sm">
                    +{bundleResult.totalUnitsAdded} units received across{' '}
                    {bundleResult.candidates.length} size
                    {bundleResult.candidates.length > 1 ? 's' : ''}!
                  </div>
                  <div className="divide-y divide-emerald-200/70 bg-white/80 rounded-lg border border-emerald-200/70">
                    {bundleResult.candidates.map((cand) => (
                      <div
                        key={cand.variantId}
                        className="px-3 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="font-semibold text-[#11222B]">
                          {cand.variantLabel || cand.sku}
                        </div>
                        <div className="font-mono text-[11px] text-[#425560]">
                          {cand.barcode || cand.sku} ·{' '}
                          <strong className="text-emerald-700">+{cand.defaultCopies} pcs</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBundleModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cands = bundleResult.candidates;
                      setBundleModalOpen(false);
                      setBarcodeModalItems(cands);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print All {bundleResult.totalUnitsAdded} Bundle Labels Now
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submitBundleStockIn} className="p-5 space-y-4 overflow-y-auto">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[#425560]">
                    1. Select Product
                    <input
                      value={bundleProductQuery}
                      onChange={(e) => setBundleProductQuery(e.target.value)}
                      placeholder="Filter product by name or SKU..."
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-1.5 text-xs text-[#11222B]"
                    />
                  </label>
                  <select
                    value={selectedBundleProduct?.id ?? ''}
                    onChange={(e) => {
                      const found = bundleProducts.find((p) => p.id === e.target.value);
                      if (found) selectBundleProduct(found);
                    }}
                    disabled={bundleLoadingProducts}
                    className="w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs font-semibold text-[#11222B]"
                  >
                    {bundleLoadingProducts ? (
                      <option value="">Loading products...</option>
                    ) : filteredBundleProducts.length === 0 ? (
                      <option value="">No active products found</option>
                    ) : (
                      filteredBundleProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.titleEn} ({p.variants.length} size{p.variants.length > 1 ? 's' : ''})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className={`grid ${canViewCost ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                  <label className="block text-xs font-semibold text-[#425560]">
                    2. Number of Bundles / Sets *
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      required
                      value={bundleCount}
                      onChange={(e) => setBundleCount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm font-bold text-[#11222B] tabular-nums"
                    />
                  </label>
                  {canViewCost && (
                    <label className="block text-xs font-semibold text-[#425560]">
                      Unit Cost Price (৳, optional)
                      <input
                        type="number"
                        min={0}
                        value={bundleCost}
                        onChange={(e) => setBundleCost(e.target.value)}
                        placeholder="e.g. 650"
                        className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-sm text-[#11222B] tabular-nums"
                      />
                    </label>
                  )}
                </div>

                {selectedBundleProduct && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#425560]">
                      <span>3. Qty Per Bundle (each size gets its own barcode)</span>
                      <span className="text-[#06718B] font-bold">
                        Total: +{bundleTotalUnits} pcs
                      </span>
                    </div>
                    <div className="divide-y divide-[#E6EDF2] rounded-xl border border-[#DCE5EC] bg-[#F8FAFC]">
                      {selectedBundleProduct.variants.map((v) => {
                        const perBundle = perBundleQtyMap[v.id] ?? 0;
                        const totalForSize = perBundle * parsedBundleCount;
                        return (
                          <div
                            key={v.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#11222B] truncate">
                                {v.label}
                              </div>
                              <div className="text-[11px] font-mono text-[#5A6D78]">
                                SKU: {v.sku} · Stock: {v.stockQty} ·{' '}
                                {v.barcode ? (
                                  <span className="text-emerald-700">{v.barcode}</span>
                                ) : (
                                  <span className="text-amber-700">Auto 12-digit</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={perBundle}
                                onChange={(e) =>
                                  setPerBundleQtyMap((prev) => ({
                                    ...prev,
                                    [v.id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  }))
                                }
                                className="w-16 rounded-lg border border-[#D5DFE6] bg-white px-2 py-1 text-center font-semibold text-[#11222B] tabular-nums"
                              />
                              <span className="w-16 text-right font-bold text-[#06718B] tabular-nums">
                                = +{totalForSize}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <label className="block text-xs font-semibold text-[#425560]">
                  Batch / Supplier Note (optional)
                  <input
                    value={bundleNote}
                    onChange={(e) => setBundleNote(e.target.value)}
                    placeholder="e.g. 10 bundles S/M/L from Islampur"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-[#425560] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bundleAutoBarcode}
                    onChange={(e) => setBundleAutoBarcode(e.target.checked)}
                    className="h-4 w-4 accent-[#06718B]"
                  />
                  Auto-generate a unique 12-digit thermal barcode for each size if missing
                </label>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6EDF2]">
                  <button
                    type="button"
                    onClick={() => setBundleModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={bundleBusy || bundleTotalUnits <= 0}
                    className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-50"
                  >
                    {bundleBusy
                      ? 'Saving Bundle...'
                      : `Confirm +${bundleTotalUnits} Units (${bundlePlannedItems.length} Sizes)`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Barcode Print Modal */}
      {barcodeModalItems && (
        <AdminBarcodeModal
          items={barcodeModalItems}
          storeName={storeName}
          onClose={() => setBarcodeModalItems(null)}
          onBarcodeAssigned={(variantId, barcode) => {
            setRows((prev) =>
              prev.map((item) =>
                item.variantId === variantId ? { ...item, barcode } : item
              )
            );
            setSummary((prev) => ({
              ...prev,
              missingBarcodeCount: Math.max(0, prev.missingBarcodeCount - 1),
            }));
            void loadInventory(true);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
