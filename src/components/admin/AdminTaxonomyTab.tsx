import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  ImagePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { adminFetch, uploadAdminMedia } from '../../lib/clientStore';
import type { CategoryItem, HeroSlide } from '../../shared/types';
import {
  ConfirmModal,
  StatusBadge,
  extractErrorMessage,
  parseJsonSafe,
  slugifyText,
  type NotifyFn,
} from './AdminShared';

const ICON_OPTIONS: CategoryItem['iconKey'][] = [
  'bags',
  'jewelry',
  'shoes',
  'beauty',
  'mens',
  'women',
  'eyewear',
  'baby',
  'watches',
  'gadgets',
];

interface AdminTaxonomyTabProps {
  refreshTick: number;
  onCatalogChanged: () => void;
  onNotify: NotifyFn;
}

export function AdminTaxonomyTab({
  refreshTick,
  onCatalogChanged,
  onNotify,
}: AdminTaxonomyTabProps) {
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [slides, setSlides] = useState<HeroSlide[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Category form
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameBn, setCatNameBn] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catIcon, setCatIcon] = useState<CategoryItem['iconKey']>('bags');
  const [catSort, setCatSort] = useState('0');
  const [savingCat, setSavingCat] = useState(false);

  // Inline Edit Category
  const [editCatId, setEditCatId] = useState<string | null>(null);
  const [editCatEn, setEditCatEn] = useState('');
  const [editCatBn, setEditCatBn] = useState('');
  const [editCatIcon, setEditCatIcon] = useState<CategoryItem['iconKey']>('bags');
  const [editCatSort, setEditCatSort] = useState('0');

  // Add / Edit Hero Slide form
  const [slideModalOpen, setSlideModalOpen] = useState(false);
  const [editSlideId, setEditSlideId] = useState<string | null>(null);
  const [sEyebrowEn, setSEyebrowEn] = useState('');
  const [sEyebrowBn, setSEyebrowBn] = useState('');
  const [sTitleEn, setSTitleEn] = useState('');
  const [sTitleBn, setSTitleBn] = useState('');
  const [sSubEn, setSSubEn] = useState('');
  const [sSubBn, setSSubBn] = useState('');
  const [sCtaLabelEn, setSCtaLabelEn] = useState('Shop Now');
  const [sCtaLabelBn, setSCtaLabelBn] = useState('এখনই কিনুন');
  const [sCtaPreset, setSCtaPreset] = useState<string>('/products');
  const [sCtaCustom, setSCtaCustom] = useState('/products');
  const [sImageUrl, setSImageUrl] = useState('');
  const [sSortOrder, setSSortOrder] = useState('0');
  const [sActive, setSActive] = useState(true);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [savingSlide, setSavingSlide] = useState(false);

  // Confirm delete
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'category'; id: string; label: string } | { kind: 'slide'; id: string; label: string } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [catRes, slideRes] = await Promise.all([
          adminFetch('/api/v1/admin/categories'),
          adminFetch('/api/v1/admin/hero-slides'),
        ]);
        const [catJson, slideJson] = await Promise.all([
          parseJsonSafe<{ items?: CategoryItem[] }>(catRes),
          parseJsonSafe<{ items?: HeroSlide[] }>(slideRes),
        ]);
        if (catRes.ok && Array.isArray(catJson?.items)) setCategories(catJson.items);
        if (slideRes.ok && Array.isArray(slideJson?.items)) setSlides(slideJson.items);
      } catch {
        onNotify('Network error loading categories & hero slides.', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadData(categories.length > 0 || slides.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadData, refreshTick]);

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    try {
      const res = await adminFetch('/api/v1/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          nameEn: catNameEn.trim(),
          nameBn: catNameBn.trim() || catNameEn.trim(),
          slug: catSlug.trim() || slugifyText(catNameEn),
          iconKey: catIcon,
          sortOrder: Number(catSort) || 0,
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not create category.'), 'error');
        return;
      }
      setCatNameEn('');
      setCatNameBn('');
      setCatSlug('');
      setCatSort('0');
      onNotify('Category created.', 'success');
      onCatalogChanged();
      void loadData(true);
    } catch {
      onNotify('Network error creating category.', 'error');
    } finally {
      setSavingCat(false);
    }
  };

  const startEditCategory = (cat: CategoryItem) => {
    if (!cat.id) return;
    setEditCatId(cat.id);
    setEditCatEn(cat.nameEn);
    setEditCatBn(cat.nameBn);
    setEditCatIcon(cat.iconKey);
    setEditCatSort(String(cat.sortOrder ?? 0));
  };

  const handleSaveCategoryEdit = async (id: string) => {
    try {
      const res = await adminFetch(`/api/v1/admin/categories/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nameEn: editCatEn.trim(),
          nameBn: editCatBn.trim() || editCatEn.trim(),
          iconKey: editCatIcon,
          sortOrder: Number(editCatSort) || 0,
        }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not update category.'), 'error');
        return;
      }
      setEditCatId(null);
      onNotify('Category updated.', 'success');
      onCatalogChanged();
      void loadData(true);
    } catch {
      onNotify('Network error updating category.', 'error');
    }
  };

  const openCreateSlide = () => {
    setEditSlideId(null);
    setSEyebrowEn('');
    setSEyebrowBn('');
    setSTitleEn('');
    setSTitleBn('');
    setSSubEn('');
    setSSubBn('');
    setSCtaLabelEn('Shop Now');
    setSCtaLabelBn('এখনই কিনুন');
    setSCtaPreset('/products');
    setSCtaCustom('/products');
    setSImageUrl('');
    setSSortOrder(String(slides.length));
    setSActive(true);
    setSlideModalOpen(true);
  };

  const openEditSlide = (sl: HeroSlide) => {
    setEditSlideId(sl.id);
    setSEyebrowEn(sl.eyebrowEn || '');
    setSEyebrowBn(sl.eyebrowBn || '');
    setSTitleEn(sl.titleEn || '');
    setSTitleBn(sl.titleBn || '');
    setSSubEn(sl.subtitleEn || '');
    setSSubBn(sl.subtitleBn || '');
    setSCtaLabelEn(sl.ctaLabelEn || 'Shop Now');
    setSCtaLabelBn(sl.ctaLabelBn || 'এখনই কিনুন');
    const path = sl.ctaPath === '/shop' ? '/products' : sl.ctaPath || '/products';
    const isKnown =
      path === '/products' || categories.some((c) => `/shop/${c.slug}` === path);
    setSCtaPreset(isKnown ? path : '__custom__');
    setSCtaCustom(path);
    setSImageUrl(sl.imageUrl || '');
    setSSortOrder(String(sl.sortOrder ?? 0));
    setSActive(sl.active !== false);
    setSlideModalOpen(true);
  };

  const handleUploadBanner = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const res = await uploadAdminMedia(file, 'banners');
      setSImageUrl(res.url);
      onNotify('Hero banner uploaded to R2.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Banner upload failed.', 'error');
    } finally {
      setUploadingBanner(false);
      e.target.value = '';
    }
  };

  const handleSaveSlide = async (e: FormEvent) => {
    e.preventDefault();
    const resolvedCtaPath =
      sCtaPreset === '__custom__' ? sCtaCustom.trim() || '/products' : sCtaPreset;
    const payload = {
      eyebrowEn: sEyebrowEn.trim(),
      eyebrowBn: sEyebrowBn.trim(),
      titleEn: sTitleEn.trim(),
      titleBn: sTitleBn.trim() || sTitleEn.trim(),
      subtitleEn: sSubEn.trim(),
      subtitleBn: sSubBn.trim(),
      ctaLabelEn: sCtaLabelEn.trim() || 'Shop Now',
      ctaLabelBn: sCtaLabelBn.trim() || 'এখনই কিনুন',
      ctaPath: resolvedCtaPath,
      imageUrl: sImageUrl.trim() || null,
      sortOrder: Number(sSortOrder) || 0,
      active: sActive,
    };
    setSavingSlide(true);
    try {
      const url = editSlideId
        ? `/api/v1/admin/hero-slides/${encodeURIComponent(editSlideId)}`
        : '/api/v1/admin/hero-slides';
      const res = await adminFetch(url, {
        method: editSlideId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not save hero slide.'), 'error');
        return;
      }
      setSlideModalOpen(false);
      onNotify(editSlideId ? 'Hero slide updated.' : 'Hero slide created.', 'success');
      onCatalogChanged();
      void loadData(true);
    } catch {
      onNotify('Network error saving hero slide.', 'error');
    } finally {
      setSavingSlide(false);
    }
  };

  const handleToggleSlideActive = async (sl: HeroSlide) => {
    try {
      const res = await adminFetch(`/api/v1/admin/hero-slides/${encodeURIComponent(sl.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: sl.active === false }),
      });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(extractErrorMessage(json, 'Could not update slide status.'), 'error');
        return;
      }
      onNotify(sl.active === false ? 'Slide activated.' : 'Slide hidden.', 'success');
      onCatalogChanged();
      void loadData(true);
    } catch {
      onNotify('Network error updating slide.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url =
        deleteTarget.kind === 'category'
          ? `/api/v1/admin/categories/${encodeURIComponent(deleteTarget.id)}`
          : `/api/v1/admin/hero-slides/${encodeURIComponent(deleteTarget.id)}`;
      const res = await adminFetch(url, { method: 'DELETE' });
      const json = await parseJsonSafe(res);
      if (!res.ok) {
        onNotify(
          extractErrorMessage(
            json,
            deleteTarget.kind === 'category'
              ? 'Could not delete category.'
              : 'Could not delete hero slide.'
          ),
          'error'
        );
        return;
      }
      onNotify(`Deleted "${deleteTarget.label}".`, 'success');
      setDeleteTarget(null);
      onCatalogChanged();
      void loadData(true);
    } catch {
      onNotify('Network error deleting item.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Categories Section */}
      <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold text-[#11222B]">Store Categories</h2>
          <p className="text-xs text-[#5A6D78]">
            Manage storefront navigation categories. Categories with assigned products cannot be
            deleted until products are reassigned.
          </p>
        </div>

        <form onSubmit={handleCreateCategory} className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Name (EN) *
            <input
              required
              value={catNameEn}
              onChange={(e) => {
                setCatNameEn(e.target.value);
                setCatSlug(slugifyText(e.target.value));
              }}
              placeholder="e.g. Men's Fashion"
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Name (BN)
            <input
              value={catNameBn}
              onChange={(e) => setCatNameBn(e.target.value)}
              placeholder="ছেলেদের ফ্যাশন"
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Slug *
            <input
              required
              value={catSlug}
              onChange={(e) => setCatSlug(slugifyText(e.target.value))}
              placeholder="mens-fashion"
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs font-mono text-[#11222B]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Icon
            <select
              value={catIcon}
              onChange={(e) => setCatIcon(e.target.value as CategoryItem['iconKey'])}
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-2.5 py-2 text-xs text-[#11222B]"
            >
              {ICON_OPTIONS.map((ic) => (
                <option key={ic} value={ic}>
                  {ic}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-[11px] font-semibold text-[#5A6D78]">
            Sort Order
            <input
              type="number"
              value={catSort}
              onChange={(e) => setCatSort(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-2.5 py-2 text-xs text-[#11222B] tabular-nums"
            />
          </label>
          <button
            type="submit"
            disabled={savingCat}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            {savingCat ? 'Adding...' : 'Add Category'}
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E6EDF2] text-[#5A6D78]">
                <th className="py-2 pr-3 font-semibold">Name (EN / BN)</th>
                <th className="py-2 pr-3 font-semibold">Slug</th>
                <th className="py-2 pr-3 font-semibold">Icon</th>
                <th className="py-2 pr-3 font-semibold text-right">Order</th>
                <th className="py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F6]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[#5A6D78]">
                    Loading categories...
                  </td>
                </tr>
              ) : categories.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[#5A6D78]">
                    No categories created yet.
                  </td>
                </tr>
              ) : (
                categories.map((cat) => {
                  const catId = cat.id;
                  const isEditing = Boolean(catId) && editCatId === catId;
                  return (
                    <tr key={catId ?? cat.slug}>
                      <td className="py-2.5 pr-3">
                        {isEditing ? (
                          <div className="flex gap-1.5">
                            <input
                              value={editCatEn}
                              onChange={(e) => setEditCatEn(e.target.value)}
                              className="w-36 rounded-md border border-[#D5DFE6] px-2 py-1 text-xs"
                            />
                            <input
                              value={editCatBn}
                              onChange={(e) => setEditCatBn(e.target.value)}
                              className="w-36 rounded-md border border-[#D5DFE6] px-2 py-1 text-xs"
                            />
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold text-[#11222B]">{cat.nameEn}</span>
                            <span className="text-[#5A6D78]"> · {cat.nameBn}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-[#425560]">
                        /shop/{cat.slug}
                      </td>
                      <td className="py-2.5 pr-3">
                        {isEditing ? (
                          <select
                            value={editCatIcon}
                            onChange={(e) =>
                              setEditCatIcon(e.target.value as CategoryItem['iconKey'])
                            }
                            className="rounded-md border border-[#D5DFE6] bg-white px-2 py-1 text-xs"
                          >
                            {ICON_OPTIONS.map((ic) => (
                              <option key={ic} value={ic}>
                                {ic}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[#425560]">{cat.iconKey}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            value={editCatSort}
                            onChange={(e) => setEditCatSort(e.target.value)}
                            className="w-14 rounded-md border border-[#D5DFE6] px-2 py-1 text-right text-xs"
                          />
                        ) : (
                          cat.sortOrder ?? 0
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => catId && void handleSaveCategoryEdit(catId)}
                              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              title="Save"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditCatId(null)}
                              className="p-1.5 rounded-lg bg-[#F4F6F8] text-[#5A6D78]"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => startEditCategory(cat)}
                              className="p-1.5 rounded-lg bg-[#F4F6F8] text-[#11222B] hover:bg-[#E4EBF0]"
                              title="Edit Category"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                catId &&
                                setDeleteTarget({
                                  kind: 'category',
                                  id: catId,
                                  label: cat.nameEn,
                                })
                              }
                              className="p-1.5 rounded-lg bg-rose-50 text-[#CF2345] hover:bg-rose-100"
                              title="Delete Category"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Hero Slides Section */}
      <section className="rounded-2xl bg-white border border-[#DCE5EC] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#11222B]">Homepage Hero Slides</h2>
            <p className="text-xs text-[#5A6D78]">
              Banners displayed on the storefront home slider (CTA defaults to All Products
              /products)
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateSlide}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70]"
          >
            <Plus className="w-4 h-4" />
            Add Hero Slide
          </button>
        </div>

        {slides.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#5A6D78] bg-[#F8FAFC] rounded-xl border border-dashed border-[#DCE5EC]">
            No hero slides configured yet.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-3.5">
            {slides.map((sl) => (
              <div
                key={sl.id}
                className="rounded-xl border border-[#DCE5EC] p-3.5 flex gap-3 items-start bg-[#F8FAFC]"
              >
                {sl.imageUrl ? (
                  <img
                    src={sl.imageUrl}
                    alt={sl.titleEn}
                    className="w-24 h-16 rounded-lg object-cover border border-[#E6EDF2] shrink-0"
                  />
                ) : (
                  <div className="w-24 h-16 rounded-lg bg-[#06718B]/10 border border-[#DCE5EC] flex items-center justify-center text-[10px] font-semibold text-[#06718B] shrink-0">
                    Gradient
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-xs text-[#11222B] truncate">{sl.titleEn}</div>
                    <StatusBadge
                      label={sl.active === false ? 'Hidden' : 'Active'}
                      className={
                        sl.active === false
                          ? 'bg-slate-100 text-slate-600 border-slate-300'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }
                    />
                  </div>
                  <div className="text-[11px] text-[#5A6D78] truncate">
                    CTA: <strong>{sl.ctaLabelEn}</strong> →{' '}
                    <span className="font-mono">{sl.ctaPath}</span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditSlide(sl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#D5DFE6] text-[11px] font-semibold text-[#11222B] hover:border-[#06718B]"
                    >
                      <Edit3 className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSlideActive(sl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#D5DFE6] text-[11px] font-semibold text-[#425560]"
                    >
                      {sl.active === false ? (
                        <>
                          <Eye className="w-3 h-3" /> Show
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3 h-3" /> Hide
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({ kind: 'slide', id: sl.id, label: sl.titleEn })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 text-[11px] font-semibold text-[#CF2345] hover:bg-rose-100"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Add / Edit Hero Slide Modal */}
      {slideModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
              <h3 className="text-base font-bold text-[#11222B]">
                {editSlideId ? 'Edit Hero Slide' : 'Add Hero Slide'}
              </h3>
              <button
                type="button"
                onClick={() => setSlideModalOpen(false)}
                className="p-1 text-[#5A6D78] hover:text-[#11222B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSlide} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  Headline (EN) *
                  <input
                    required
                    value={sTitleEn}
                    onChange={(e) => setSTitleEn(e.target.value)}
                    placeholder="Eid Collection 2027"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Headline (BN)
                  <input
                    value={sTitleBn}
                    onChange={(e) => setSTitleBn(e.target.value)}
                    placeholder="ঈদ কালেকশন ২০২৭"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Eyebrow Tag (EN)
                  <input
                    value={sEyebrowEn}
                    onChange={(e) => setSEyebrowEn(e.target.value)}
                    placeholder="NEW ARRIVAL"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Eyebrow Tag (BN)
                  <input
                    value={sEyebrowBn}
                    onChange={(e) => setSEyebrowBn(e.target.value)}
                    placeholder="নতুন কালেকশন"
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Subtitle (EN)
                  <input
                    value={sSubEn}
                    onChange={(e) => setSSubEn(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  Subtitle (BN)
                  <input
                    value={sSubBn}
                    onChange={(e) => setSSubBn(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  CTA Button Label (EN)
                  <input
                    value={sCtaLabelEn}
                    onChange={(e) => setSCtaLabelEn(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
                <label className="block text-xs font-semibold text-[#425560]">
                  CTA Button Label (BN)
                  <input
                    value={sCtaLabelBn}
                    onChange={(e) => setSCtaLabelBn(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                  />
                </label>
              </div>

              {/* CTA Target Selector */}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-[#425560]">
                  CTA Target Destination
                  <select
                    value={sCtaPreset}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSCtaPreset(val);
                      if (val !== '__custom__') setSCtaCustom(val);
                    }}
                    className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-xs text-[#11222B]"
                  >
                    <option value="/products">All Products (/products)</option>
                    {categories.map((c) => (
                      <option key={c.id ?? c.slug} value={`/shop/${c.slug}`}>
                        Category: {c.nameEn} (/shop/{c.slug})
                      </option>
                    ))}
                    <option value="__custom__">Custom Path...</option>
                  </select>
                </label>

                {sCtaPreset === '__custom__' ? (
                  <label className="block text-xs font-semibold text-[#425560]">
                    Custom Path
                    <input
                      value={sCtaCustom}
                      onChange={(e) => setSCtaCustom(e.target.value)}
                      placeholder="/products or /shop/bags"
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs font-mono text-[#11222B]"
                    />
                  </label>
                ) : (
                  <label className="block text-xs font-semibold text-[#425560]">
                    Sort Order
                    <input
                      type="number"
                      value={sSortOrder}
                      onChange={(e) => setSSortOrder(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs tabular-nums text-[#11222B]"
                    />
                  </label>
                )}
              </div>

              {/* Banner Image R2 Upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#425560]">
                    Banner Image (Optional — R2 Upload)
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#06718B] text-[#06718B] text-xs font-semibold hover:bg-[#06718B]/5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingBanner ? 'Uploading...' : 'Upload Banner'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingBanner}
                      onChange={handleUploadBanner}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  value={sImageUrl}
                  onChange={(e) => setSImageUrl(e.target.value)}
                  placeholder="https://... or upload above"
                  className="w-full rounded-lg border border-[#D5DFE6] px-3 py-2 text-xs text-[#11222B]"
                />
                {sImageUrl && (
                  <img
                    src={sImageUrl}
                    alt="Hero preview"
                    className="w-full h-32 object-cover rounded-xl border border-[#DCE5EC]"
                  />
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#425560] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sActive}
                  onChange={(e) => setSActive(e.target.checked)}
                  className="h-4 w-4 accent-[#06718B]"
                />
                Active (visible on storefront)
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EDF2]">
                <button
                  type="button"
                  onClick={() => setSlideModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#D5DFE6] text-xs font-semibold text-[#425560]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSlide}
                  className="px-4 py-2 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                >
                  {savingSlide ? 'Saving...' : editSlideId ? 'Save Slide' : 'Create Slide'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={deleteTarget?.kind === 'category' ? 'Delete Category?' : 'Delete Hero Slide?'}
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.label}"? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
