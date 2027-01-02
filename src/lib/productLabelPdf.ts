import { PDFDocument, PrintScaling, StandardFonts, rgb } from 'pdf-lib';
import {
  buildProductLabelLines,
  computeProductLabelGeometry,
  type ProductLabelItemInput,
  type ThermalLabelSize,
} from '../shared/productLabel';

const MM_TO_PT = 72 / 25.4;
const TEXT_RASTER_DPI = 600;
const HEAT_BLEED_COMP_MM = 0.02; // +0.02mm start, -0.02mm end => 0.04mm total thermal bleed compensation

function mmToPt(mm: number): number {
  return mm * MM_TO_PT;
}

/**
 * Rasterizes ONLY the 4-line text header block at 600 DPI onto an offscreen canvas
 * so Bengali (Unicode shaping) and English render crisply on 203 DPI thermal printers.
 */
async function rasterizeTextBlockPng(
  lines: [string, string, string, string],
  widthMm: number,
  heightMm: number,
  compact: boolean
): Promise<Uint8Array> {
  const pxWidth = Math.max(1, Math.round((widthMm * TEXT_RASTER_DPI) / 25.4));
  const pxHeight = Math.max(1, Math.round((heightMm * TEXT_RASTER_DPI) / 25.4));

  const canvas = document.createElement('canvas');
  canvas.width = pxWidth;
  canvas.height = pxHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for thermal label text.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pxWidth, pxHeight);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const padX = Math.round(pxWidth * 0.03);
  const maxTextW = pxWidth - padX * 2;
  const fontFamily = '"Noto Sans Bengali", "Hind Siliguri", system-ui, -apple-system, sans-serif';

  const activeLines = lines.map((l) => l.trim());
  const hasLine4 = Boolean(activeLines[3]);

  const specs = compact
    ? [
        { text: activeLines[0], weight: '700', sizePt: 5.5 },
        { text: activeLines[1], weight: '600', sizePt: 5.4 },
        { text: activeLines[2], weight: '500', sizePt: 4.8 },
        ...(hasLine4 ? [{ text: activeLines[3], weight: '400', sizePt: 4.4 }] : []),
      ]
    : [
        { text: activeLines[0], weight: '700', sizePt: 6.8 },
        { text: activeLines[1], weight: '600', sizePt: 6.4 },
        { text: activeLines[2], weight: '500', sizePt: 5.6 },
        ...(hasLine4 ? [{ text: activeLines[3], weight: '400', sizePt: 5.0 }] : []),
      ];

  const rowStep = pxHeight / Math.max(specs.length, 3);
  let y = Math.round(pxHeight * 0.02);

  for (const row of specs) {
    if (!row.text) {
      y += rowStep;
      continue;
    }
    let fontPx = Math.round((row.sizePt / 72) * TEXT_RASTER_DPI);
    ctx.font = `${row.weight} ${fontPx}px ${fontFamily}`;

    // Shrink-to-fit width cleanly without clipping
    let measured = ctx.measureText(row.text).width;
    while (measured > maxTextW && fontPx > 14) {
      fontPx -= 2;
      ctx.font = `${row.weight} ${fontPx}px ${fontFamily}`;
      measured = ctx.measureText(row.text).width;
    }

    ctx.fillText(row.text, pxWidth / 2, y, maxTextW);
    y += rowStep;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('Failed to encode thermal label text canvas as PNG.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Generates a multi-page thermal barcode sticker PDF using pdf-lib.
 * - Text block: 600 DPI PNG (full Bengali + English support)
 * - Code 128 bars: exact vector rectangles in physical mm with 0.04mm heat-bleed compensation
 * - Human-readable code: Courier 5pt centered at bottom
 * - PrintScaling.None + auto-print JS trigger
 */
export async function generateProductLabelsPdfBytes(
  items: ProductLabelItemInput[],
  size: ThermalLabelSize = '50x25'
): Promise<Uint8Array> {
  if (items.length === 0) {
    throw new Error('At least one product label item is required.');
  }

  const pdf = await PDFDocument.create();
  const courierFont = await pdf.embedFont(StandardFonts.Courier);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.addJavaScript('print', 'this.print({bUI:true,bSilent:false,bShrinkToFit:false});');

  const compact = size === '38x25';

  for (const item of items) {
    const copies = Math.max(1, Math.min(200, Math.floor(item.copies ?? 1)));
    const geom = computeProductLabelGeometry(item.scanCode, size);
    const lines = buildProductLabelLines(item);
    const textPngBytes = await rasterizeTextBlockPng(
      lines,
      geom.spec.printableWidthMm,
      geom.spec.textHeightMm,
      compact
    );
    const embeddedTextPng = await pdf.embedPng(textPngBytes);

    const pageWidthPt = mmToPt(geom.spec.widthMm);
    const pageHeightPt = mmToPt(geom.spec.heightMm);
    const textXPt = mmToPt((geom.spec.widthMm - geom.spec.printableWidthMm) / 2);
    const textWidthPt = mmToPt(geom.spec.printableWidthMm);
    const textHeightPt = mmToPt(geom.spec.textHeightMm);
    const textYPt = pageHeightPt - mmToPt(geom.textTopMm + geom.spec.textHeightMm);

    // Compute vector bar runs from binary pattern
    const barRuns: Array<{ startIdx: number; widthModules: number }> = [];
    let i = 0;
    while (i < geom.pattern.length) {
      if (geom.pattern[i] === '1') {
        const start = i;
        while (i < geom.pattern.length && geom.pattern[i] === '1') i++;
        barRuns.push({ startIdx: start, widthModules: i - start });
      } else {
        i++;
      }
    }

    // Ensure bars leave room for the 5pt Courier human-readable code at the bottom
    const humanFontSize = 5;
    const humanBaselinePt = mmToPt(geom.spec.bottomTextMarginMm) + 1.2;
    const barcodeBottomPt = humanBaselinePt + humanFontSize + 1.2;
    const maxAvailBarHeightPt = Math.max(
      mmToPt(6),
      textYPt - mmToPt(geom.spec.barGapMm) - barcodeBottomPt
    );
    const barHeightPt = Math.min(mmToPt(geom.spec.barHeightMm), maxAvailBarHeightPt);
    const barYPt = barcodeBottomPt;

    const humanWidthPt = courierFont.widthOfTextAtSize(geom.scanCode, humanFontSize);
    const humanXPt = (pageWidthPt - humanWidthPt) / 2;

    for (let copy = 0; copy < copies; copy++) {
      const page = pdf.addPage([pageWidthPt, pageHeightPt]);

      // 1. Rasterized 600 DPI Bengali/English header text block
      page.drawImage(embeddedTextPng, {
        x: textXPt,
        y: textYPt,
        width: textWidthPt,
        height: textHeightPt,
      });

      // 2. Vector Code 128 bars with 0.04mm heat-bleed compensation (+0.02mm start, -0.02mm end)
      for (const run of barRuns) {
        const rawStartMm = geom.barcodeStartXMm + run.startIdx * geom.moduleMm;
        const rawEndMm = rawStartMm + run.widthModules * geom.moduleMm;
        const compStartMm = rawStartMm + HEAT_BLEED_COMP_MM;
        const compEndMm = rawEndMm - HEAT_BLEED_COMP_MM;
        const compWidthMm = Math.max(0.08, compEndMm - compStartMm);

        page.drawRectangle({
          x: mmToPt(compStartMm),
          y: barYPt,
          width: mmToPt(compWidthMm),
          height: barHeightPt,
          color: rgb(0, 0, 0),
        });
      }

      // 3. Human-readable scan code in Courier 5pt centered at bottom
      page.drawText(geom.scanCode, {
        x: humanXPt,
        y: humanBaselinePt,
        size: humanFontSize,
        font: courierFont,
        color: rgb(0, 0, 0),
      });
    }
  }

  return pdf.save();
}

/**
 * Generates and opens the browser's native print dialog directly via a hidden iframe
 * without triggering a file download (the Download PDF button handles saving files).
 */
export async function printProductLabelsPdf(
  items: ProductLabelItemInput[],
  size: ThermalLabelSize = '50x25'
): Promise<{ printedInline: boolean }> {
  const bytes = await generateProductLabelsPdfBytes(items, size);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  return new Promise<{ printedInline: boolean }>((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0';
    iframe.style.border = '0';
    iframe.style.pointerEvents = 'none';
    iframe.setAttribute('aria-hidden', 'true');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };

    iframe.onload = () => {
      window.setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          window.setTimeout(cleanup, 120_000);
          resolve({ printedInline: true });
        } catch {
          // Fallback: open PDF preview tab without triggering a file download
          window.open(url, '_blank');
          window.setTimeout(cleanup, 120_000);
          resolve({ printedInline: false });
        }
      }, 250);
    };

    iframe.onerror = () => {
      window.open(url, '_blank');
      window.setTimeout(cleanup, 120_000);
      resolve({ printedInline: false });
    };

    iframe.src = url;
    document.body.appendChild(iframe);
  });
}
