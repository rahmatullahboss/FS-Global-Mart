import { useEffect, useMemo, useState } from 'react';
import { Barcode, Download, Printer, Sparkles, X } from 'lucide-react';
import { adminFetch } from '../../lib/clientStore';
import {
  generateProductLabelsPdfBytes,
  printProductLabelsPdf,
} from '../../lib/productLabelPdf';
import { formatBdt } from '../../shared/bd';
import {
  THERMAL_LABEL_SPECS,
  computeProductLabelGeometry,
  type ProductLabelItemInput,
  type ThermalLabelSize,
} from '../../shared/productLabel';
import { BarcodeSvg } from '../BarcodeSvg';
import { extractErrorMessage, parseJsonSafe, type NotifyFn } from './AdminShared';

export interface BarcodeLabelCandidate {
  variantId: string;
  productTitle: string;
  variantLabel?: string;
  sku: string;
  barcode?: string;
  priceBdt: number;
  defaultCopies?: number;
}

interface AdminBarcodeModalProps {
  items: BarcodeLabelCandidate[];
  storeName: string;
  onClose: () => void;
  onBarcodeAssigned?: (variantId: string, barcode: string) => void;
  onNotify: NotifyFn;
}

export function AdminBarcodeModal({
  items: initialItems,
  storeName,
  onClose,
  onBarcodeAssigned,
  onNotify,
}: AdminBarcodeModalProps) {
  const [items, setItems] = useState<BarcodeLabelCandidate[]>(initialItems);
  const [labelSize, setLabelSize] = useState<ThermalLabelSize>('50x25');
  const [showPrice, setShowPrice] = useState(true);
  const [copiesMap, setCopiesMap] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const item of initialItems) {
      map[item.variantId] = Math.max(1, item.defaultCopies ?? 1);
    }
    return map;
  });
  const [manualCode, setManualCode] = useState('');
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [bulkAssigning, setBulkAssigning] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const previewItem = items[previewIdx] ?? items[0];
  const previewScanCode = previewItem?.barcode?.trim() || previewItem?.sku || '';
  const missingBarcodeItems = useMemo(() => items.filter((it) => !it.barcode?.trim()), [items]);

  const previewGeometry = useMemo(() => {
    if (!previewScanCode) return { ok: false as const, error: 'No barcode or SKU available.' };
    try {
      const geo = computeProductLabelGeometry(previewScanCode, labelSize);
      return { ok: true as const, geo };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Barcode is too wide for this label size.',
      };
    }
  }, [previewScanCode, labelSize]);

  const batchValidationError = useMemo(() => {
    for (const it of items) {
      const code = it.barcode?.trim() || it.sku;
      try {
        computeProductLabelGeometry(code, labelSize);
      } catch (err) {
        return `${it.variantLabel || it.sku}: ${err instanceof Error ? err.message : 'Barcode too dense for selected roll.'}`;
      }
    }
    return null;
  }, [items, labelSize]);

  const handleAssignBarcode = async (variantId: string, customBarcode?: string) => {
    setAssigningId(variantId);
    try {
      const res = await adminFetch(`/api/v1/admin/variants/${encodeURIComponent(variantId)}/barcode`, {
        method: 'POST',
        body: JSON.stringify(customBarcode ? { barcode: customBarcode } : {}),
      });
      const json = await parseJsonSafe<{ barcode?: string; error?: { message?: string } }>(res);
      if (!res.ok || !json?.barcode) {
        onNotify(extractErrorMessage(json, 'Could not assign barcode.'), 'error');
        return;
      }
      const nextCode = json.barcode;
      setItems((prev) =>
        prev.map((it) => (it.variantId === variantId ? { ...it, barcode: nextCode } : it))
      );
      setManualCode('');
      onBarcodeAssigned?.(variantId, nextCode);
      onNotify(`Barcode ${nextCode} assigned.`, 'success');
    } catch {
      onNotify('Network error while assigning barcode.', 'error');
    } finally {
      setAssigningId(null);
    }
  };

  const handleAssignAllMissing = async () => {
    if (missingBarcodeItems.length === 0) return;
    setBulkAssigning(true);
    let assignedCount = 0;
    try {
      for (const it of missingBarcodeItems) {
        const res = await adminFetch(
          `/api/v1/admin/variants/${encodeURIComponent(it.variantId)}/barcode`,
          {
            method: 'POST',
            body: JSON.stringify({}),
          }
        );
        const json = await parseJsonSafe<{ barcode?: string; error?: { message?: string } }>(res);
        if (res.ok && json?.barcode) {
          const nextCode = json.barcode;
          assignedCount += 1;
          setItems((prev) =>
            prev.map((row) =>
              row.variantId === it.variantId ? { ...row, barcode: nextCode } : row
            )
          );
          onBarcodeAssigned?.(it.variantId, nextCode);
        }
      }
      if (assignedCount > 0) {
        onNotify(`Generated unique 12-digit barcodes for ${assignedCount} sizes.`, 'success');
      }
    } catch {
      onNotify('Network error while generating barcodes.', 'error');
    } finally {
      setBulkAssigning(false);
    }
  };

  const buildPrintItems = (): ProductLabelItemInput[] =>
    items.map((it) => ({
      storeName,
      productTitle: it.productTitle,
      variantLabel: it.variantLabel ?? '',
      sku: it.sku,
      scanCode: it.barcode?.trim() || it.sku,
      priceBdt: it.priceBdt,
      showPrice,
      copies: Math.max(1, Math.min(200, copiesMap[it.variantId] ?? 1)),
    }));

  const handlePrint = async () => {
    setPrinting(true);
    try {
      await printProductLabelsPdf(buildPrintItems(), labelSize);
      onNotify('Thermal barcode PDF ready for printing.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not generate thermal barcode PDF.',
        'error'
      );
    } finally {
      setPrinting(false);
    }
  };

  const handleDownload = async () => {
    setPrinting(true);
    try {
      const bytes = await generateProductLabelsPdfBytes(buildPrintItems(), labelSize);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `barcode-labels-${labelSize}-${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      onNotify('Downloaded thermal label PDF.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not generate thermal barcode PDF.',
        'error'
      );
    } finally {
      setPrinting(false);
    }
  };

  const totalLabels = items.reduce(
    (sum, it) => sum + Math.max(1, copiesMap[it.variantId] ?? 1),
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11222B]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Print thermal barcode labels"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white rounded-2xl border border-[#DCE5EC] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6EDF2]">
          <div className="flex items-center gap-2">
            <Barcode className="w-5 h-5 text-[#06718B]" />
            <div>
              <h3 className="text-base font-bold text-[#11222B]">Print Thermal Barcode Labels</h3>
              <p className="text-xs text-[#5A6D78]">
                Code128 vector PDF · exact millimeter thermal output (100% scale)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode modal"
            className="p-1.5 rounded-lg text-[#5A6D78] hover:bg-[#F4F6F8] hover:text-[#11222B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Missing barcode prompt for single or multi-size items */}
          {items.length > 1 && missingBarcodeItems.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-amber-900">
                <strong>
                  {missingBarcodeItems.length} of {items.length} sizes have no barcode yet.
                </strong>{' '}
                Generate a unique 12-digit Code128-C barcode for each size so every size scans
                separately.
              </div>
              <button
                type="button"
                onClick={() => void handleAssignAllMissing()}
                disabled={bulkAssigning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {bulkAssigning
                  ? 'Generating...'
                  : `Auto-Generate All (${missingBarcodeItems.length})`}
              </button>
            </div>
          )}

          {items.length === 1 && previewItem && !previewItem.barcode && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-amber-900">
                  <strong>No compact barcode assigned yet.</strong> Generate a 12-digit Code128-C
                  code for crisp 38×25 / 50×25 thermal printing, or enter a factory barcode.
                </div>
                <button
                  type="button"
                  onClick={() => void handleAssignBarcode(previewItem.variantId)}
                  disabled={assigningId === previewItem.variantId}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#06718B] text-white text-xs font-semibold hover:bg-[#055A70] disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {assigningId === previewItem.variantId ? 'Generating...' : 'Auto-Generate 12-Digit'}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Or scan / enter factory barcode..."
                  className="flex-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-[#11222B]"
                />
                <button
                  type="button"
                  disabled={!manualCode.trim() || assigningId === previewItem.variantId}
                  onClick={() => void handleAssignBarcode(previewItem.variantId, manualCode.trim())}
                  className="px-3 py-1.5 rounded-lg border border-amber-400 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  Save Code
                </button>
              </div>
            </div>
          )}

          {/* Label Settings */}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#425560]">
              Thermal Label Size
              <select
                value={labelSize}
                onChange={(e) => setLabelSize(e.target.value as ThermalLabelSize)}
                className="mt-1 w-full rounded-lg border border-[#D5DFE6] bg-white px-3 py-2 text-sm text-[#11222B]"
              >
                {(Object.keys(THERMAL_LABEL_SPECS) as ThermalLabelSize[]).map((sizeKey) => (
                  <option key={sizeKey} value={sizeKey}>
                    {THERMAL_LABEL_SPECS[sizeKey].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end">
              <label className="w-full flex items-center justify-between rounded-lg border border-[#D5DFE6] bg-[#F4F6F8] px-3 py-2 cursor-pointer">
                <span className="text-xs font-semibold text-[#11222B]">Show Price (৳) on Label</span>
                <input
                  type="checkbox"
                  checked={showPrice}
                  onChange={(e) => setShowPrice(e.target.checked)}
                  className="h-4 w-4 accent-[#06718B]"
                />
              </label>
            </div>
          </div>

          {/* Live Thermal Label Preview */}
          {previewItem && (
            <div className="rounded-xl border border-[#DCE5EC] bg-[#F4F6F8] p-4 flex flex-col items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5A6D78]">
                Live Label Preview ({THERMAL_LABEL_SPECS[labelSize].widthMm} ×{' '}
                {THERMAL_LABEL_SPECS[labelSize].heightMm} mm)
              </span>
              <div
                className="bg-white border border-[#11222B]/30 rounded-md shadow-sm px-3 py-2 flex flex-col items-center justify-between text-center"
                style={{
                  width: Math.min(310, Math.round(THERMAL_LABEL_SPECS[labelSize].widthMm * 5.2)),
                  minHeight: Math.round(THERMAL_LABEL_SPECS[labelSize].heightMm * 5),
                }}
              >
                <div className="w-full space-y-0.5">
                  <div className="text-[10px] font-bold text-[#11222B] truncate">{storeName}</div>
                  <div className="text-[10px] font-semibold text-[#11222B] truncate">
                    {previewItem.productTitle}
                    {previewItem.variantLabel ? ` (${previewItem.variantLabel})` : ''}
                  </div>
                  {showPrice && (
                    <div className="text-[11px] font-bold text-[#11222B] tabular-nums">
                      {formatBdt(previewItem.priceBdt)}
                    </div>
                  )}
                </div>
                <div className="w-full mt-1">
                  {previewGeometry.ok ? (
                    <BarcodeSvg value={previewScanCode} height={36} showLabel />
                  ) : (
                    <div className="text-[11px] text-[#CF2345] font-medium py-2">
                      {previewGeometry.error}
                    </div>
                  )}
                </div>
              </div>
              {previewGeometry.ok && (
                <div className="text-[11px] text-[#5A6D78]">
                  Encoding: <strong>{previewGeometry.geo.encoding.toUpperCase()}</strong> · Module:{' '}
                  <strong>{previewGeometry.geo.moduleMm.toFixed(2)} mm</strong> · Width:{' '}
                  <strong>{previewGeometry.geo.barcodeWidthMm.toFixed(1)} mm</strong>
                </div>
              )}
            </div>
          )}

          {/* Items & Copies List */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#425560]">
              Items & Label Copies ({totalLabels} total)
            </div>
            <div className="divide-y divide-[#E6EDF2] rounded-xl border border-[#DCE5EC] bg-white">
              {items.map((it, idx) => {
                const scanCode = it.barcode?.trim() || it.sku;
                const isPreviewed = idx === previewIdx;
                return (
                  <div
                    key={it.variantId}
                    onClick={() => setPreviewIdx(idx)}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                      isPreviewed ? 'bg-[#06718B]/5' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#11222B] truncate">
                        {it.productTitle}{' '}
                        {it.variantLabel && (
                          <span className="text-[#06718B] font-semibold">({it.variantLabel})</span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[#5A6D78] flex items-center gap-2">
                        <span>{scanCode}</span>
                        {!it.barcode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAssignBarcode(it.variantId);
                            }}
                            disabled={assigningId === it.variantId}
                            className="text-[#06718B] font-sans font-semibold hover:underline"
                          >
                            Generate 12-digit
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[#5A6D78]">Copies:</span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={copiesMap[it.variantId] ?? 1}
                        onChange={(e) =>
                          setCopiesMap((prev) => ({
                            ...prev,
                            [it.variantId]: Math.max(1, Math.min(200, Number(e.target.value) || 1)),
                          }))
                        }
                        className="w-16 rounded-lg border border-[#D5DFE6] px-2 py-1 text-center font-semibold text-[#11222B] tabular-nums"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            {batchValidationError && (
              <div className="text-xs text-[#CF2345] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {batchValidationError}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E6EDF2] bg-[#F8FAFC]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#D5DFE6] bg-white text-[#425560] hover:bg-[#F4F6F8]"
          >
            Close
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={printing || Boolean(batchValidationError)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#06718B] text-[#06718B] bg-white hover:bg-[#06718B]/5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => void handlePrint()}
              disabled={printing || Boolean(batchValidationError)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#06718B] text-white hover:bg-[#055A70] disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              {printing ? 'Preparing...' : `Print ${totalLabels} Label${totalLabels > 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
