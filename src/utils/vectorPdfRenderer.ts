import type { jsPDF } from 'jspdf';
import type { BookletSettings, ChapbookPage } from '../types/chapbook';
import { computePrintGeometry, resolvePageMargins, resolvePageStyle } from './imposition';
import { resolveVectorPdfFontName } from './vectorPdfFonts';

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#1D1B18').trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [29, 27, 24];
}

/**
 * Blends foreground color with background color by alpha (0..1) so vector PDF
 * avoids heavy PDF transparency groups (PDF/X-1a print-shop friendly!).
 */
function blendRgb(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number
): [number, number, number] {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(fg[0] * a + bg[0] * (1 - a)),
    Math.round(fg[1] * a + bg[1] * (1 - a)),
    Math.round(fg[2] * a + bg[2] * (1 - a)),
  ];
}

function detectImageFormat(dataUrl: string): 'JPEG' | 'PNG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/png')) return 'PNG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

function splitParagraphsVector(
  doc: jsPDF,
  text: string,
  maxWidthMm: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines.push('');
      continue;
    }
    const wrapped = doc.splitTextToSize(para, Math.max(8, maxWidthMm)) as string[];
    lines.push(...wrapped);
  }
  return lines;
}

function drawVectorOrnament(
  doc: jsPDF,
  ornament: string,
  centerX: number,
  y: number,
  contentW: number,
  accentRgb: [number, number, number],
  bgRgb: [number, number, number],
  fontMm: number
) {
  if (ornament === 'asterism') {
    doc.setFillColor(...accentRgb);
    const r = Math.max(0.32, fontMm * 0.1);
    doc.circle(centerX, y - r * 2.1, r, 'F');
    doc.circle(centerX - r * 2.4, y + r * 1.3, r, 'F');
    doc.circle(centerX + r * 2.4, y + r * 1.3, r, 'F');
  } else if (ornament === 'fleuron') {
    const soft = blendRgb(accentRgb, bgRgb, 0.72);
    doc.setDrawColor(...soft);
    doc.setFillColor(...accentRgb);
    doc.setLineWidth(0.2);
    doc.line(centerX - contentW * 0.16, y, centerX - 1.8, y);
    doc.line(centerX + 1.8, y, centerX + contentW * 0.16, y);
    doc.circle(centerX, y, Math.max(0.45, fontMm * 0.13), 'F');
  } else if (ornament === 'diamond') {
    const r = Math.max(0.65, fontMm * 0.22);
    const soft = blendRgb(accentRgb, bgRgb, 0.55);
    doc.setDrawColor(...soft);
    doc.setLineWidth(0.18);
    doc.line(centerX - contentW * 0.2, y, centerX - r * 2.2, y);
    doc.line(centerX + r * 2.2, y, centerX + contentW * 0.2, y);
    doc.setFillColor(...accentRgb);
    doc.triangle(centerX, y - r, centerX + r, y, centerX, y + r, 'F');
    doc.triangle(centerX, y - r, centerX - r, y, centerX, y + r, 'F');
  } else if (ornament === 'rule') {
    const soft = blendRgb(accentRgb, bgRgb, 0.62);
    doc.setDrawColor(...soft);
    doc.setLineWidth(0.22);
    doc.line(centerX - contentW * 0.22, y, centerX + contentW * 0.22, y);
  }
}

export interface VectorPagePlacement {
  /** Top-left X of the TRIMMED page box on the PDF sheet (in mm) */
  trimX: number;
  /** Top-left Y of the TRIMMED page box on the PDF sheet (in mm) */
  trimY: number;
  side: 'left' | 'right';
  bleedMm: number;
  bleedAllSides?: boolean;
  creepShiftMm?: number;
  /** Optional physical trimmed page width override (used by Model 2 trim-width creep). */
  overridePageWidthMm?: number;
  /** Optional physical trimmed page height override. */
  overridePageHeightMm?: number;
}

/**
 * Renders one chapbook page directly as true PDF vector paths & embedded Cyrillic TTF typography.
 */
export function renderChapbookPageToVectorPdf(
  doc: jsPDF,
  page: ChapbookPage,
  settings: BookletSettings,
  placement: VectorPagePlacement
): void {
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const resolved = resolvePageStyle(page, settings);
  const bleedMm = placement.bleedMm;
  const creepMm = placement.creepShiftMm ?? 0;

  const leftBleed = placement.bleedAllSides || placement.side === 'left' ? bleedMm : 0;
  const rightBleed = placement.bleedAllSides || placement.side === 'right' ? bleedMm : 0;
  const trimX = placement.trimX;
  const trimY = placement.trimY;
  const trimW = placement.overridePageWidthMm ?? geom.pageWidthMm;
  const trimH = placement.overridePageHeightMm ?? geom.pageHeightMm;

  const bgRgb = hexToRgb(resolved.backgroundColor);
  const inkRgb = hexToRgb(resolved.textColor);
  const accentRgb = hexToRgb(resolved.accentColor);
  const { pdfFont, preferItalicBody } = resolveVectorPdfFontName(resolved.fontFamily);
  const { pdfFont: headingPdfFont } = resolveVectorPdfFontName(resolved.headingFontFamily);
  const ptToMm = (pt: number) => pt * 0.352778;

  // 1. Paper background fill extending cleanly into bleed region
  doc.setFillColor(...bgRgb);
  doc.rect(
    trimX - leftBleed,
    trimY - bleedMm,
    trimW + leftBleed + rightBleed,
    trimH + bleedMm * 2,
    'F'
  );

  // 2. Full-bleed or background illustration (raster image embedded inside vector PDF)
  const illus = page.illustration;
  if (illus && illus.dataUrl && (illus.placement === 'full-bleed' || illus.placement === 'background')) {
    try {
      const fmt = detectImageFormat(illus.dataUrl);
      const bx = illus.placement === 'full-bleed' ? trimX - leftBleed : trimX;
      const by = illus.placement === 'full-bleed' ? trimY - bleedMm : trimY;
      const bw = illus.placement === 'full-bleed' ? trimW + leftBleed + rightBleed : trimW;
      const bh = illus.placement === 'full-bleed' ? trimH + bleedMm * 2 : trimH;

      // Preserve aspect ratio cleanly centered inside target box
      const imgAspect =
        illus.naturalHeight > 0 && illus.naturalWidth > 0
          ? illus.naturalWidth / illus.naturalHeight
          : bw / bh;
      const boxAspect = bw / bh;
      let drawW = bw;
      let drawH = bh;
      if (imgAspect > boxAspect) {
        drawW = bh * imgAspect;
      } else {
        drawH = bw / imgAspect;
      }
      const dx = bx - (drawW - bw) / 2;
      const dy = by - (drawH - bh) / 2;

      // Clip precisely to bleed/trim rect using native PDF clip path
      doc.saveGraphicsState();
      doc.rect(bx, by, bw, bh, null);
      doc.clip();
      doc.discardPath();
      doc.addImage(illus.dataUrl, fmt, dx, dy, drawW, drawH, undefined, 'FAST');
      // If opacity < 1, apply a translucent paper wash over the image for legible typography
      if (illus.opacity < 0.98) {
        const GStateCtor = (doc as unknown as { GState?: new (opts: { opacity: number }) => unknown }).GState;
        if (GStateCtor) {
          doc.setGState(new GStateCtor({ opacity: 1 - illus.opacity }));
          doc.setFillColor(...bgRgb);
          doc.rect(bx, by, bw, bh, 'F');
        }
      }
      doc.restoreGraphicsState();
    } catch {
      // Never abort entire PDF if an illustration dataUrl is unsupported
    }
  }

  // 3. Margins with per-page overrides and saddle-stitch creep compensation
  const margins = resolvePageMargins(page, settings);
  const marginLeftMm =
    placement.side === 'left'
      ? Math.max(3, margins.outerMm + creepMm)
      : Math.max(3, margins.innerMm - creepMm);
  const marginRightMm =
    placement.side === 'left'
      ? Math.max(3, margins.innerMm - creepMm)
      : Math.max(3, margins.outerMm + creepMm);

  const contentX = trimX + marginLeftMm;
  const contentY = trimY + margins.topMm;
  const contentW = Math.max(12, trimW - marginLeftMm - marginRightMm);
  const contentH = Math.max(14, trimH - margins.topMm - margins.bottomMm);

  // 4. Decorative vector double hairline frame
  if (resolved.ornament === 'frame') {
    const inset = Math.min(margins.outerMm, margins.topMm) * 0.65;
    const fx = trimX + inset;
    const fy = trimY + inset;
    const fw = trimW - inset * 2;
    const fh = trimH - inset * 2;
    doc.setDrawColor(...blendRgb(accentRgb, bgRgb, 0.55));
    doc.setLineWidth(0.24);
    doc.rect(fx, fy, fw, fh, 'S');
    const gap = 1.4;
    doc.setDrawColor(...blendRgb(accentRgb, bgRgb, 0.3));
    doc.setLineWidth(0.16);
    doc.rect(fx + gap, fy + gap, fw - gap * 2, fh - gap * 2, 'S');
  }

  // 5. Vector Running Header
  if (resolved.showHeader && resolved.headerText.trim()) {
    const headerPt = Math.min(7.5, Math.max(5.5, resolved.fontSizePt * 0.72));
    doc.setFont(pdfFont, 'italic');
    doc.setFontSize(headerPt);
    doc.setTextColor(...blendRgb(inkRgb, bgRgb, 0.58));
    const headerY = trimY + Math.max(3, margins.topMm * 0.48) + ptToMm(headerPt) * 0.75;
    if (placement.side === 'left') {
      doc.text(resolved.headerText.trim(), contentX, headerY, { align: 'left', maxWidth: contentW });
    } else {
      doc.text(resolved.headerText.trim(), contentX + contentW, headerY, {
        align: 'right',
        maxWidth: contentW,
      });
    }
  }

  // 6. Measure vertical composition block
  const titlePt = resolved.titleFontSizePt;
  const bodyPt = resolved.fontSizePt;
  const epigraphPt = Math.max(6, bodyPt * 0.88);
  const notePt = Math.max(6, bodyPt * 0.84);

  const titleMm = ptToMm(titlePt);
  const bodyMm = ptToMm(bodyPt);
  const epigraphMm = ptToMm(epigraphPt);
  const noteMm = ptToMm(notePt);

  let titleLines: string[] = [];
  if (page.title.trim()) {
    doc.setFont(headingPdfFont, 'bold');
    doc.setFontSize(titlePt);
    titleLines = splitParagraphsVector(doc, page.title.trim(), contentW);
  }

  let epigraphLines: string[] = [];
  if (page.epigraph.trim()) {
    doc.setFont(pdfFont, 'italic');
    doc.setFontSize(epigraphPt);
    epigraphLines = splitParagraphsVector(doc, page.epigraph.trim(), contentW * 0.88);
  }

  let bodyLines: string[] = [];
  if (page.body.trim()) {
    doc.setFont(pdfFont, preferItalicBody ? 'italic' : 'normal');
    doc.setFontSize(bodyPt);
    bodyLines = splitParagraphsVector(doc, page.body, contentW);
  }

  const titleLineH = titleMm * 1.25;
  const epigraphLineH = epigraphMm * 1.38;
  const bodyLineH = bodyMm * resolved.lineHeight;
  const hasInlineOrnament =
    resolved.ornament !== 'none' &&
    resolved.ornament !== 'frame' &&
    (titleLines.length > 0 || bodyLines.length > 0);

  let vignetteW = 0;
  let vignetteH = 0;
  const hasTopVignette = Boolean(illus && illus.dataUrl && illus.placement === 'top');
  const hasBottomVignette = Boolean(illus && illus.dataUrl && illus.placement === 'bottom');
  if ((hasTopVignette || hasBottomVignette) && illus) {
    const scale = Math.max(0.2, Math.min(1, illus.scalePercent / 100));
    const aspect =
      illus.naturalWidth > 0 && illus.naturalHeight > 0
        ? illus.naturalHeight / illus.naturalWidth
        : 0.7;
    let w = contentW * scale;
    let h = w * aspect;
    const maxH = contentH * 0.42;
    if (h > maxH) {
      h = maxH;
      w = h / aspect;
    }
    vignetteW = w;
    vignetteH = h;
  }

  let blockHeight = 0;
  if (hasTopVignette) blockHeight += vignetteH + bodyMm * 0.9;
  if (titleLines.length > 0) blockHeight += titleLines.length * titleLineH + bodyMm * 0.65;
  if (hasInlineOrnament && titleLines.length > 0) blockHeight += bodyMm * 1.1;
  if (epigraphLines.length > 0) blockHeight += epigraphLines.length * epigraphLineH + bodyMm * 0.8;
  if (bodyLines.length > 0) blockHeight += bodyLines.length * bodyLineH;
  if (hasInlineOrnament && titleLines.length === 0 && bodyLines.length > 0) blockHeight += bodyMm * 1.4;
  if (hasBottomVignette) blockHeight += vignetteH + bodyMm * 0.9;
  if (page.footerNote.trim()) blockHeight += noteMm * 2.2;

  let cursorY = contentY;
  if (resolved.verticalAlign === 'center') {
    cursorY = contentY + Math.max(0, (contentH - blockHeight) * 0.46);
  } else if (resolved.verticalAlign === 'bottom') {
    cursorY = contentY + Math.max(0, contentH - blockHeight);
  } else {
    cursorY = contentY + bodyMm * 0.35;
  }

  const anchorX =
    resolved.align === 'center'
      ? contentX + contentW / 2
      : resolved.align === 'right'
        ? contentX + contentW
        : contentX;

  // Draw Top Vignette
  if (hasTopVignette && illus) {
    try {
      const vx =
        resolved.align === 'left'
          ? contentX
          : resolved.align === 'right'
            ? contentX + contentW - vignetteW
            : contentX + (contentW - vignetteW) / 2;
      doc.addImage(
        illus.dataUrl,
        detectImageFormat(illus.dataUrl),
        vx,
        cursorY,
        vignetteW,
        vignetteH,
        undefined,
        'FAST'
      );
      cursorY += vignetteH + bodyMm * 0.9;
    } catch {
      // Skip invalid image
    }
  }

  // Draw Title
  if (titleLines.length > 0) {
    doc.setFont(headingPdfFont, 'bold');
    doc.setFontSize(titlePt);
    doc.setTextColor(...inkRgb);
    for (const line of titleLines) {
      doc.text(line, anchorX, cursorY + titleMm * 0.82, { align: resolved.align });
      cursorY += titleLineH;
    }
    cursorY += bodyMm * 0.4;
  }

  // Draw Inline Ornament under Title
  if (hasInlineOrnament && titleLines.length > 0) {
    const ornamentCenterX =
      resolved.align === 'left'
        ? contentX + Math.min(contentW * 0.25, 16)
        : resolved.align === 'right'
          ? contentX + contentW - Math.min(contentW * 0.25, 16)
          : contentX + contentW / 2;
    drawVectorOrnament(
      doc,
      resolved.ornament,
      ornamentCenterX,
      cursorY + bodyMm * 0.35,
      contentW,
      accentRgb,
      bgRgb,
      bodyMm
    );
    cursorY += bodyMm * 1.25;
  }

  // Draw Epigraph
  if (epigraphLines.length > 0) {
    doc.setFont(pdfFont, 'italic');
    doc.setFontSize(epigraphPt);
    doc.setTextColor(...blendRgb(inkRgb, bgRgb, 0.78));
    const epiAlign = page.kind === 'poem' && resolved.align === 'left' ? 'right' : resolved.align;
    const epiX = epiAlign === 'right' ? contentX + contentW : anchorX;
    for (const line of epigraphLines) {
      doc.text(line, epiX, cursorY + epigraphMm * 0.82, { align: epiAlign });
      cursorY += epigraphLineH;
    }
    cursorY += bodyMm * 0.85;
  }

  // Draw Body (Poem verses)
  if (bodyLines.length > 0) {
    doc.setFont(pdfFont, preferItalicBody ? 'italic' : 'normal');
    doc.setFontSize(bodyPt);
    doc.setTextColor(...inkRgb);
    let firstNonEmptyRendered = false;

    for (const line of bodyLines) {
      if (cursorY > contentY + contentH - bodyLineH * 0.25) {
        break;
      }
      if (line === '') {
        cursorY += bodyLineH * 0.68;
        continue;
      }

      if (resolved.dropCap && !firstNonEmptyRendered && resolved.align === 'left' && line.length > 1) {
        firstNonEmptyRendered = true;
        const firstChar = line[0];
        const rest = line.slice(1);
        const dropPt = bodyPt * 1.8;
        doc.setFont(pdfFont, 'bold');
        doc.setFontSize(dropPt);
        doc.setTextColor(...accentRgb);
        const charW = doc.getTextWidth(firstChar);
        doc.text(firstChar, anchorX, cursorY + bodyMm * 0.88, { align: 'left' });

        doc.setFont(pdfFont, preferItalicBody ? 'italic' : 'normal');
        doc.setFontSize(bodyPt);
        doc.setTextColor(...inkRgb);
        doc.text(rest, anchorX + charW + bodyMm * 0.16, cursorY + bodyMm * 0.82, {
          align: 'left',
          maxWidth: Math.max(8, contentW - charW),
        });
      } else {
        firstNonEmptyRendered = true;
        doc.text(line, anchorX, cursorY + bodyMm * 0.82, { align: resolved.align });
      }
      cursorY += bodyLineH;
    }
  }

  // Ornament below body if no title
  if (hasInlineOrnament && titleLines.length === 0 && bodyLines.length > 0) {
    drawVectorOrnament(
      doc,
      resolved.ornament,
      contentX + contentW / 2,
      cursorY + bodyMm * 0.75,
      contentW,
      accentRgb,
      bgRgb,
      bodyMm
    );
    cursorY += bodyMm * 1.5;
  }

  // Draw Bottom Vignette
  if (hasBottomVignette && illus) {
    const availH = contentY + contentH - cursorY - (page.footerNote.trim() ? noteMm * 1.8 : 0);
    if (availH > 6) {
      try {
        const aspect =
          illus.naturalWidth > 0 && illus.naturalHeight > 0
            ? illus.naturalWidth / illus.naturalHeight
            : 1.3;
        const drawH = Math.min(vignetteH, availH);
        const drawW = drawH * aspect;
        const vx =
          resolved.align === 'left'
            ? contentX
            : resolved.align === 'right'
              ? contentX + contentW - drawW
              : contentX + (contentW - drawW) / 2;
        doc.addImage(
          illus.dataUrl,
          detectImageFormat(illus.dataUrl),
          vx,
          cursorY + bodyMm * 0.4,
          drawW,
          drawH,
          undefined,
          'FAST'
        );
        cursorY += drawH + bodyMm * 0.8;
      } catch {
        // Skip invalid image
      }
    }
  }

  // Footer note
  if (page.footerNote.trim()) {
    doc.setFont(pdfFont, 'italic');
    doc.setFontSize(notePt);
    doc.setTextColor(...blendRgb(inkRgb, bgRgb, 0.7));
    const noteAlign = page.kind === 'poem' ? 'right' : resolved.align;
    const noteX = noteAlign === 'right' ? contentX + contentW : anchorX;
    const noteY = Math.min(contentY + contentH - noteMm * 0.4, cursorY + noteMm * 1.3);
    doc.text(page.footerNote.trim(), noteX, noteY, { align: noteAlign, maxWidth: contentW });
  }

  // 7. Page Number or Global Footer
  const footerY = trimY + trimH - Math.max(3.2, margins.bottomMm * 0.44);
  if (resolved.showPageNumber) {
    const numPt = Math.min(8.5, Math.max(6, bodyPt * 0.82));
    doc.setFont(pdfFont, 'normal');
    doc.setFontSize(numPt);
    doc.setTextColor(...blendRgb(inkRgb, bgRgb, 0.65));
    doc.text(String(page.pageNumber), trimX + trimW / 2, footerY, { align: 'center' });
  } else if (settings.footerText.trim() && page.kind !== 'cover' && page.kind !== 'blank') {
    const footPt = Math.min(7.5, Math.max(5.5, bodyPt * 0.72));
    doc.setFont(pdfFont, 'normal');
    doc.setFontSize(footPt);
    doc.setTextColor(...blendRgb(inkRgb, bgRgb, 0.55));
    doc.text(settings.footerText.trim(), trimX + trimW / 2, footerY, {
      align: 'center',
      maxWidth: contentW,
    });
  }
}
