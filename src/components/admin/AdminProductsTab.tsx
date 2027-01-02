import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  Barcode,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { adminFetch, uploadAdminMedia } from '../../lib/clientStore';
import { formatBdt } from '../../shared/bd';
import { hasPermission, type AdminPermission } from '../../shared/permissions';
import { generateCompactBarcodeCandidate } from '../../shared/productLabel';
import type { AvailabilityMode, CategoryItem, Product } from '../../shared/types';
import { AdminBarcodeModal, type BarcodeLabelCandidate } from './AdminBarcodeModal';
import {
  ConfirmModal,
  PRODUCT_STATUS_META,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  parseJsonSafe,
  slugifyText,
  useDebouncedValue,
  type NotifyFn,
} from './AdminShared';

interface VariantFormRow {
  id?: string;
  size: string;
  color: string;
  label: string;
  sku: string;
  barcode: string;
  priceBdt: number;
  compareAtPriceBdt: number;
  costPriceBdt: number;
  stockQty: number;
  weightGrams: number;
}

interface MediaFormRow {
  url: string;
  altText?: string;
  isPrimary: boolean;
}

interface AdminProductsTabProps {
  storeName: string;
  permissions: AdminPermission[];
  refreshTick: number;
  onCatalogChanged: () => void;
  onNotify: NotifyFn;
}

function makeBlankVariant(skuSeed: string, price = 990): VariantFormRow {
  return {
    size: '',
    color: '',
    label: 'Standard',
    sku: skuSeed,
    barcode: '',
    priceBdt: price,
    compareAtPriceBdt: price,
    costPriceBdt: 0,
    stockQty: 10,
    weightGrams: 500,
  };
}

export function AdminProductsTab({
  storeName,
  permissions,
  refreshTick,
  onCatalogChanged,
  onNotify,
}: AdminProductsTabProps) {
  const canCreate = hasPermission(permissions, 'products.create');
  const canEdit = hasPermission(permissions, 'products.edit');
  const canArchive = hasPermission(permissions, 'products.archive');
  const canViewCost = hasPermission(permissions, 'products.view_cost');
  const canBarcodes = hasPermission(permissions, 'inventory.barcodes');

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'draft' | 'archived' | 'all'>('active');
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Add/Edit Product Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleEn, setTitleEn] = useState('');
  const [titleBn, setTitleBn] = useState('');
  const [slug, setSlug] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandName, setBrandName] = useState('FS Global');
  const [availability, setAvailability] = useState<AvailabilityMode>('ready_stock');
  const [status, setStatus] = useState<'active' | 'draft' | 'archived'>('active');
  const [featured, setFeatured] = useState(false);
  const [flashSale, setFlashSale] = useState(false);
  const [freeDelivery, setFreeDelivery] = useState(false);
  const [descriptionEn, setDescriptionEn] = useState('');
  const [descriptionBn, setDescriptionBn] = useState('');
  const [variants, setVariants] = useState<VariantFormRow[]>([]);
  const [media, setMedia] = useState<MediaFormRow[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  // Confirmation & Barcode Modals
  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [barcodeItems, setBarcodeItems] = useState<BarcodeLabelCandidate[] | null>(null);

  useEffect(() => {
    let active = true;
    adminFetch('/api/v1/admin/categories')
      .then((r) => parseJsonSafe<{ items?: CategoryItem[] }>(r))
      .then((json) => {
        if (active && Array.isArray(json?.items)) {
          setCategories(json.items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const loadProducts = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: '20',
          status: statusFilter,
          ...(categoryFilter ? { category: categoryFilter } : {}),
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
        });
        const res = await adminFetch(`/api/v1/admin/products?${qs.toString()}`);
        const json = await parseJsonSafe<{ items?: Product[]; total?: number }>(res);
        if (!res.ok || !json) {
          onNotify(extractErrorMessage(json, 'Could not load products.'), 'error');
          return;
        }
        setProducts(Array.isArray(json.items) ? json.items : []);
        setTotal(json.total ?? 0);
      } catch {
        onNotify('Network error loading products.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, statusFilter, categoryFilter, debouncedSearch, onNotify]
  );

  useEffect(() => {
    void loadProducts(products.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadProducts, refreshTick]);

  const openCreateModal = () => {
    setEditingId(null);
    setTitleEn('');
    setTitleBn('');
    setSlug('');
    setCategoryId(categories[0]?.id ?? '');
    setBrandName('FS Global');
    setAvailability('ready_stock');
    setStatus('active');
    setFeatured(false);
    setFlashSale(false);
    setFreeDelivery(false);
    setDescriptionEn('');
    setDescriptionBn('');
    setVariants([makeBlankVariant(`FSG-${Math.floor(1000 + Math.random() * 9000)}`)]);
    setMedia([]);
    setModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingId(p.id);
    setTitleEn(p.titleEn);
    setTitleBn(p.titleBn);
    setSlug(p.slug);
    const matchedCat = categories.find((c) => c.slug === p.categorySlug);
    setCategoryId(matchedCat?.id ?? categories[0]?.id ?? '');
    setBrandName(p.brand || 'FS Global');
    setAvailability(p.availability === 'pre_order' ? 'pre_order' : 'ready_stock');
    setStatus(
      p.status === 'draft' ? 'draft' : p.status === 'archived' ? 'archived' : 'active'
    );
    setFeatured(Boolean(p.isPremiumSeller));
    setFlashSale(Boolean(p.flashSale));
    setFreeDelivery(Boolean(p.freeDelivery));
    setDescriptionEn(p.descriptionEn || '');
    setDescriptionBn(p.descriptionBn || '');
    setVariants(
      p.variants.length > 0
        ? p.variants.map((v) => ({
            id: v.id,
            size: v.size ?? '',
            color: v.color ?? '',
            label: v.label,
            sku: v.sku,
            barcode: v.barcode ?? '',
            priceBdt: v.priceBdt,
            compareAtPriceBdt: v.compareAtBdt ?? v.priceBdt,
            costPriceBdt: v.costPriceBdt ?? 0,
            stockQty: v.stockQty,
            weightGrams: v.weightGrams ?? 500,
          }))
        : [makeBlankVariant(`FSG-${Math.floor(1000 + Math.random() * 9000)}`, p.priceBdt)]
    );
    const initialMedia: MediaFormRow[] =
      p.media && p.media.length > 0
        ? p.media.map((m, idx) => ({
            url: m.url,
            altText: m.altText,
            isPrimary: Boolean(m.isPrimary) || (p.imageUrl ? m.url === p.imageUrl : idx === 0),
          }))
        : p.imageUrl
          ? [{ url: p.imageUrl, isPrimary: true }]
          : [];
    if (initialMedia.length > 0 && !initialMedia.some((m) => m.isPrimary)) {
      initialMedia[0]!.isPrimary = true;
    }
    setMedia(initialMedia);
    setModalOpen(true);
  };

  const handleUploadPhotos = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploadingImg(true);
    try {
      const uploaded: MediaFormRow[] = [];
      for (const file of files) {
        const res = await uploadAdminMedia(file, 'products');
        uploaded.push({ url: res.url, altText: titleEn || file.name, isPrimary: false });
      }
      setMedia((prev) => {
        const merged = [...prev, ...uploaded];
        if (merged.length > 0 && !merged.some((m) => m.isPrimary)) {
          merged[0]!.isPrimary = true;
        }
        return merged;
      });
      onNotify(`Uploaded ${uploaded.length} image(s) to R2.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image upload failed.', 'error');
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!categoryId) {
      onNotify('Please select a category before saving.', 'error');
      return;
    }
    if (variants.length === 0) {
      onNotify('At least one variant is required.', 'error');
      return;
    }
    const cleanTitleEn = titleEn.trim();
    const cleanTitleBn = titleBn.trim() || cleanTitleEn;
    const cleanSlug = slug.trim() || slugifyText(cleanTitleEn);
    const basePrice = Math.min(...variants.map((v) => Math.max(1, v.priceBdt)));
    const baseMrp = Math.max(
      basePrice,
      ...variants.map((v) => Math.max(v.priceBdt, v.compareAtPriceBdt))
    );
    const baseCost = variants[0]?.costPriceBdt ?? 0;

    const payload = {
      slug: cleanSlug,
      titleEn: cleanTitleEn,
      titleBn: cleanTitleBn,
      descriptionEn: descriptionEn.trim() || cleanTitleEn,
      descriptionBn: descriptionBn.trim() || cleanTitleBn,
      categoryId,
      brandName: brandName.trim() || 'FS Global',
      priceBdt: basePrice,
      compareAtPriceBdt: baseMrp,
      ...(canViewCost ? { costPriceBdt: baseCost } : {}),
      availability,
      status,
      featured,
      flashSale,
      freeDelivery,
      variants: variants.map((v) => ({
        ...(v.id ? { id: v.id } : {}),
        sku: v.sku.trim(),
        barcode: v.barcode.trim() || null,
        label:
          v.label.trim() ||
          [v.size.trim(), v.color.trim()].filter(Boolean).join(' / ') ||
          'Standard',
        size: v.size.trim() || undefined,
        color: v.color.trim() || undefined,
        priceBdt: Math.max(1, Math.floor(v.priceBdt)),
        compareAtPriceBdt: Math.max(
          Math.max(1, Math.floor(v.priceBdt)),
          Math.floor(v.compareAtPriceBdt || v.priceBdt)
        ),
        ...(canViewCost ? { costPriceBdt: Math.max(0, Math.floor(v.costPriceBdt || 0)) } : {}),
        weightGrams: Math.max(0, Math.floor(v.weightGrams || 500)),
        stockQty: Math.max(0, Math.floor(v.stockQty || 0)),
      })),
      media: media.map((m, idx) => ({
        url: m.url,
        altText: m.altText || cleanTitleEn,
        sortOrder: idx,
        isPrimary: m.isPrimary,
      })),
    };

    setSaving(true);
    try {
      const url = editingId
        ? `/api/v1/admin/products/${encodeURIComponent(editingId)}`
        : '/api/v1/admin/products';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await adminFetch(url, { method, body: JSON.stringify(payload) });
      const json = await parseJsonSafe<{ product?: Product }>(res);
      if (!res.ok || !json?.product) {
        onNotify(extractErrorMessage(json, 'Could not save product.'), 'error');
        return;
      }
      onNotify(
        editingId ? `Updated "${json.product.titleEn}".` : `Created "${json.product.titleEn}".`,
        'success'
      );
      setModalOpen(false);
      onCatalogChanged();
      void loadProducts(true);
    } catch {
      onNotify('Network error saving product.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProductStatus = async (p: Product, nextStatus: 'active' | 'draft') => {
    try {
      const res = await adminFetch(`/api/v1/admin/products/${encodeURIComponent(p.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not update product status.'), 'error');
        return;
      }
      onNotify(
        nextStatus === 'active'
          ? `Published "${p.titleEn}".`
          : `Moved "${p.titleEn}" to Draft.`,
        'success'
      );
      onCatalogChanged();
      void loadProducts(true);
    } catch {
      onNotify('Network error updating product status.', 'error');
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      const res = await adminFetch(
        `/api/v1/admin/products/${encodeURIComponent(archiveTarget.id)}`,
        { method: 'DELETE' }
      );
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not archive product.'), 'error');
        return;
      }
      onNotify(`Archived "${archiveTarget.titleEn}".`, 'success');
      setArchiveTarget(null);
      onCatalogChanged();
      void loadProducts(true);
    } catch {
      onNotify('Network error archiving product.', 'error');
    } finally {
      setArchiving(false);
    }
  };

  const openPrintBarcodes = (p: Product) => {
    const candidates: BarcodeLabelCandidate[] = p.variants.map((v) => ({
      variantId: v.id,
      productTitle: p.titleEn,
      variantLabel: v.label,
      sku: v.sku,
      barcode: v.barcode ?? undefined,
      priceBdt: v.priceBdt,
      defaultCopies: 1,
    }));
    setBarcodeItems(candidates);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#5A6D78] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search title (EN/BN), SKU, barcode..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D5DFE6] text-xs text-[#11222B] focus:border-[#06718B] outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.slug}>
                  {cat.nameEn}
                </option>
              ))}
            </select>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
            >
              <Plus className="w-4 h-4" />
              Add Product
            </button>
          )}
        </div>

        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['active', 'Active'],
              ['draft', 'Draft'],
              ['archived', 'Archived'],
              ['all', 'All'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStatusFilter(key);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                statusFilter === key
                  ? 'bg-[#06718B] text-white'
                  : 'bg-[#F4F6F8] text-[#425560] hover:bg-[#E8EFF4]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Products Table */}
      <div className="rounded-2xl bg-white border border-[#DCE5EC] p-4 space-y-3">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                <th className="py-2.5 pr-3 font-semibold">Product</th>
                <th className="py-2.5 pr-3 font-semibold">Category</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Price / MRP</th>
                <th className="py-2.5 pr-3 font-semibold text-right">Total Stock</th>
                <th className="py-2.5 pr-3 font-semibold">Status</th>
                <th className="py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#5A6D78]">
                    Loading products...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#5A6D78]">
                    No products found for this filter.
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const totalStock = p.variants.reduce((sum, v) => sum + v.stockQty, 0);
                  const lowVariant = p.variants.some((v) => v.stockQty <= 5);
                  const st = p.status ?? 'active';
                  const stMeta = PRODUCT_STATUS_META[st] ?? PRODUCT_STATUS_META.active;
                  return (
                    <tr key={p.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.titleEn}
                              className="w-10 h-10 rounded-lg object-cover border border-[#E6EDF2] shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-[#F4F6F8] border border-[#E6EDF2] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#11222B] truncate max-w-[230px]">
                              {p.titleEn}
                            </div>
                            <div className="text-[11px] text-[#5A6D78] truncate max-w-[230px]">
                              {p.titleBn} · {p.variants.length} variant
                              {p.variants.length === 1 ? '' : 's'}
                              {p.availability === 'pre_order' ? ' · Pre-Order' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[#425560]">
                        {p.categoryName || p.categorySlug}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums">
                        <div className="font-bold text-[#11222B]">{formatBdt(p.priceBdt)}</div>
                        {(p.compareAtBdt ?? 0) > p.priceBdt && (
                          <div className="text-[11px] text-[#5A6D78] line-through">
                            {formatBdt(p.compareAtBdt ?? 0)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            totalStock <= 0
                              ? 'bg-rose-50 text-[#CF2345]'
                              : lowVariant
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {totalStock}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge label={stMeta.label} className={stMeta.className} />
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#06718B]/10 text-[#06718B] font-semibold hover:bg-[#06718B]/20"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </button>
                          )}
                          {canBarcodes && (
                            <button
                              type="button"
                              onClick={() => openPrintBarcodes(p)}
                              title="Print Barcode Labels"
                              className="p-1.5 rounded-lg bg-[#F4F6F8] text-[#11222B] hover:bg-[#E4EBF0]"
                            >
                              <Barcode className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {st === 'archived' ? (
                            canArchive && (
                              <button
                                type="button"
                                onClick={() => void handleToggleProductStatus(p, 'active')}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 font-semibold hover:bg-emerald-100"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                              </button>
                            )
                          ) : (
                            <>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleProductStatus(
                                      p,
                                      st === 'active' ? 'draft' : 'active'
                                    )
                                  }
                                  title={st === 'active' ? 'Move to Draft' : 'Publish Product'}
                                  className="p-1.5 rounded-lg bg-[#F4F6F8] text-[#425560] hover:bg-[#E4EBF0]"
                                >
                                  {st === 'active' ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              {canArchive && (
                                <button
                                  type="button"
                                  onClick={() => setArchiveTarget(p)}
                                  title="Archive Product"
                                  className="p-1.5 rounded-lg bg-rose-50 text-[#CF2345] hover:bg-rose-100"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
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

      {/* Full Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-4xl bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl max-h-[94vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <div>
                <h3 className="text-base font-bold text-[#11222B]">
                  {editingId ? 'Edit Product & Variants' : 'Add New Product'}
                </h3>
                <p className="text-xs text-[#5A6D78]">
                  Variant prices, barcodes, and R2 gallery images are saved atomically
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-5 space-y-5 overflow-y-auto">
              {/* Basic Info */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  Title (English) *
                  <input
                    required
                    value={titleEn}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTitleEn(val);
                      if (!editingId) setSlug(slugifyText(val));
                    }}
                    placeholder="e.g. Premium Cotton Panjabi"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Title (Bangla) *
                  <input
                    required
                    value={titleBn}
                    onChange={(e) => setTitleBn(e.target.value)}
                    placeholder="বাংলা শিরোনাম"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  URL Slug *
                  <input
                    required
                    value={slug}
                    onChange={(e) => setSlug(slugifyText(e.target.value))}
                    placeholder="premium-cotton-panjabi"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Category *
                  <select
                    required
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                  >
                    <option value="">Select category...</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.nameEn}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Brand
                  <input
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    placeholder="FS Global"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-semibold text-[#425560]">
                    Availability
                    <select
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value as AvailabilityMode)}
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-2 text-xs text-[#11222B]"
                    >
                      <option value="ready_stock">Ready Stock</option>
                      <option value="pre_order">Pre-Order</option>
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-[#425560]">
                    Status
                    <select
                      value={status}
                      onChange={(e) =>
                        setStatus(e.target.value as 'active' | 'draft' | 'archived')
                      }
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-2 text-xs text-[#11222B]"
                    >
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                      {(status === 'archived' || canArchive) && (
                        <option value="archived">Archived</option>
                      )}
                    </select>
                  </label>
                </div>
              </div>

              {/* Flags */}
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#425560]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="h-4 w-4 accent-[#06718B]"
                  />
                  Featured / Premium
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flashSale}
                    onChange={(e) => setFlashSale(e.target.checked)}
                    className="h-4 w-4 accent-[#CF2345]"
                  />
                  Flash Sale
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={freeDelivery}
                    onChange={(e) => setFreeDelivery(e.target.checked)}
                    className="h-4 w-4 accent-[#06718B]"
                  />
                  Free Delivery
                </label>
              </div>

              {/* Descriptions */}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  Description (English) *
                  <textarea
                    required
                    rows={3}
                    value={descriptionEn}
                    onChange={(e) => setDescriptionEn(e.target.value)}
                    placeholder="Product details, material, warranty..."
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Description (Bangla) *
                  <textarea
                    required
                    rows={3}
                    value={descriptionBn}
                    onChange={(e) => setDescriptionBn(e.target.value)}
                    placeholder="পণ্যের বিস্তারিত বিবরণ..."
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
              </div>

              {/* Multi-Variant Editor */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-[#11222B]">
                      Product Variants ({variants.length})
                    </h4>
                    <p className="text-[11px] text-[#5A6D78]">
                      Edit price, MRP, cost, stock, weight, and 12-digit barcode per variant
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        makeBlankVariant(
                          `FSG-${Math.floor(1000 + Math.random() * 9000)}`,
                          prev[0]?.priceBdt ?? 990
                        ),
                      ])
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#06718B]/10 text-[#06718B] text-xs font-semibold hover:bg-[#06718B]/20"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Variant
                  </button>
                </div>

                <div className="space-y-2.5">
                  {variants.map((v, idx) => (
                    <div
                      key={v.id ?? `new-${idx}`}
                      className="rounded-xl border border-[#DCE5EC] bg-[#F8FAFC] p-3 space-y-2.5"
                    >
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Label *
                          <input
                            required
                            value={v.label}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, label: e.target.value } : row
                                )
                              )
                            }
                            placeholder="e.g. M / Navy"
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Size
                          <input
                            value={v.size}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, size: e.target.value } : row
                                )
                              )
                            }
                            placeholder="M, L, 42..."
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Color
                          <input
                            value={v.color}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, color: e.target.value } : row
                                )
                              )
                            }
                            placeholder="Black, Teal..."
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          SKU *
                          <input
                            required
                            value={v.sku}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, sku: e.target.value } : row
                                )
                              )
                            }
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs font-mono text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Barcode
                          <div className="mt-0.5 flex gap-1">
                            <input
                              value={v.barcode}
                              onChange={(e) =>
                                setVariants((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, barcode: e.target.value } : row
                                  )
                                )
                              }
                              placeholder="12-digit"
                              className="w-full min-w-0 rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs font-mono text-[#11222B]"
                            />
                            <button
                              type="button"
                              title="Generate 12-digit Code128-C barcode"
                              onClick={() =>
                                setVariants((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, barcode: generateCompactBarcodeCandidate() }
                                      : row
                                  )
                                )
                              }
                              className="px-2 rounded-md bg-[#06718B]/10 text-[#06718B] hover:bg-[#06718B]/20 shrink-0"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Price (৳) *
                          <input
                            type="number"
                            min={1}
                            required
                            value={v.priceBdt}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, priceBdt: Number(e.target.value) || 0 } : row
                                )
                              )
                            }
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs tabular-nums text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          MRP (৳) *
                          <input
                            type="number"
                            min={1}
                            required
                            value={v.compareAtPriceBdt}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, compareAtPriceBdt: Number(e.target.value) || 0 }
                                    : row
                                )
                              )
                            }
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs tabular-nums text-[#11222B]"
                          />
                        </label>
                        {canViewCost && (
                          <label className="block text-[11px] font-semibold text-[#5A6D78]">
                            Cost (৳)
                            <input
                              type="number"
                              min={0}
                              value={v.costPriceBdt}
                              onChange={(e) =>
                                setVariants((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, costPriceBdt: Number(e.target.value) || 0 }
                                      : row
                                  )
                                )
                              }
                              className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs tabular-nums text-[#11222B]"
                            />
                          </label>
                        )}
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Stock Qty *
                          <input
                            type="number"
                            min={0}
                            required
                            value={v.stockQty}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, stockQty: Number(e.target.value) || 0 } : row
                                )
                              )
                            }
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs tabular-nums text-[#11222B]"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-[#5A6D78]">
                          Weight (g)
                          <input
                            type="number"
                            min={0}
                            value={v.weightGrams}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, weightGrams: Number(e.target.value) || 0 }
                                    : row
                                )
                              )
                            }
                            className="mt-0.5 w-full rounded-md border border-[#D5DFE6] bg-white px-2 py-1.5 text-xs tabular-nums text-[#11222B]"
                          />
                        </label>
                        <div className="flex justify-end">
                          {variants.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setVariants((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-50 text-[#CF2345] text-xs font-semibold hover:bg-rose-100"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Gallery Media Manager (R2 Upload) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-[#11222B]">Product Gallery (R2 Media)</h4>
                    <p className="text-[11px] text-[#5A6D78]">
                      Upload multiple photos and click the star icon to set the Primary thumbnail
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#06718B] text-[#06718B] text-xs font-semibold hover:bg-[#06718B]/5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingImg ? 'Uploading...' : 'Upload Photos'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingImg}
                      onChange={handleUploadPhotos}
                      className="hidden"
                    />
                  </label>
                </div>

                {media.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D5DFE6] bg-[#F8FAFC] py-6 text-center text-xs text-[#5A6D78]">
                    No product photos uploaded yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {media.map((m, idx) => (
                      <div
                        key={`${m.url}-${idx}`}
                        className={`relative group rounded-xl overflow-hidden border-2 ${
                          m.isPrimary ? 'border-[#06718B]' : 'border-[#E6EDF2]'
                        }`}
                      >
                        <img src={m.url} alt="" className="w-full h-24 object-cover" />
                        <div className="absolute top-1.5 right-1.5 flex gap-1">
                          <button
                            type="button"
                            title="Set as Primary Image"
                            onClick={() =>
                              setMedia((prev) =>
                                prev.map((item, i) => ({ ...item, isPrimary: i === idx }))
                              )
                            }
                            className={`p-1 rounded-md shadow ${
                              m.isPrimary
                                ? 'bg-[#06718B] text-white'
                                : 'bg-white/90 text-[#425560] hover:text-[#06718B]'
                            }`}
                          >
                            <Star className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Remove Image"
                            onClick={() =>
                              setMedia((prev) => {
                                const next = prev.filter((_, i) => i !== idx);
                                if (next.length > 0 && !next.some((item) => item.isPrimary)) {
                                  next[0]!.isPrimary = true;
                                }
                                return next;
                              })
                            }
                            className="p-1 rounded-md bg-white/90 text-[#CF2345] shadow hover:bg-rose-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        {m.isPrimary && (
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-[#06718B] text-white text-[10px] font-bold">
                            Primary
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EDF2]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Confirmation */}
      <ConfirmModal
        open={Boolean(archiveTarget)}
        title="Archive Product?"
        message={
          archiveTarget
            ? `Archive "${archiveTarget.titleEn}"? It will be hidden from the storefront immediately, and you can restore it later from the Archived filter.`
            : ''
        }
        confirmLabel="Archive Product"
        danger
        busy={archiving}
        onConfirm={() => void handleConfirmArchive()}
        onCancel={() => setArchiveTarget(null)}
      />

      {/* Print Barcode Modal */}
      {barcodeItems && (
        <AdminBarcodeModal
          items={barcodeItems}
          storeName={storeName}
          onClose={() => setBarcodeItems(null)}
          onBarcodeAssigned={(variantId, barcode) => {
            setProducts((prev) =>
              prev.map((prod) => ({
                ...prod,
                variants: prod.variants.map((v) =>
                  v.id === variantId ? { ...v, barcode } : v
                ),
              }))
            );
            void loadProducts(true);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
