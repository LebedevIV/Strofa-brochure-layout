import type { BookletSettings, ChapbookPage } from '../types/chapbook';
import { computePrintGeometry, resolvePageMargins, resolvePageStyle } from './imposition';

export interface PageRenderOptions {
  /** Pixels per millimeter (e.g. 300 DPI = 11.811 px/mm; 3D preview ~ 6 px/mm) */
  pxPerMm: number;
  /** Which side of the folded spread this page sits on (determines inner gutter vs outer edge) */
  side: 'left' | 'right';
  /** Bleed in mm around the page (outer, top, bottom; inner edge meets spine unless bleedAllSides is true) */
  bleedMm?: number;
  /** Apply bleed to all 4 edges (used for single-page print PDF mode) */
  bleedAllSides?: boolean;
  /** Inward shift toward spine in mm to compensate for saddle-stitch creep */
  creepShiftMm?: number;
  /** Optional physical trimmed page width override (used by Model 2 trim-width creep). */
  overridePageWidthMm?: number;
  /** Optional physical trimmed page height override. */
  overridePageHeightMm?: number;
  /** Subtle paper fiber texture for 3D realism (off for crisp vector-like PDF) */
  addPaperGrain?: boolean;
  /** Subtle inner spine shadow gradient for 3D booklet realism */
  addSpineShading?: boolean;
  /** Preloaded HTMLImageElement for page.illustration so Canvas rendering stays synchronous */
  loadedIllustration?: HTMLImageElement | null;
}

const illustrationImageCache = new Map<string, HTMLImageElement>();

export async function loadIllustrationImage(dataUrl: string): Promise<HTMLImageElement | null> {
  if (!dataUrl || typeof Image === 'undefined') return null;
  const cached = illustrationImageCache.get(dataUrl);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      illustrationImageCache.set(dataUrl, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawCoverCroppedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  opacity: number
) {
  if (!img.naturalWidth || !img.naturalHeight || dw <= 0 || dh <= 0) return;
  const srcRatio = img.naturalWidth / img.naturalHeight;
  const dstRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (srcRatio > dstRatio) {
    sw = img.naturalHeight * dstRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / dstRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let currentLine = '';

    for (let i = 0; i < words.length; i += 1) {
      const word = words[i];
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }
  return lines;
}

function drawOrnament(
  ctx: CanvasRenderingContext2D,
  ornament: string,
  centerX: number,
  y: number,
  contentWidth: number,
  color: string,
  scalePx: number
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (ornament === 'asterism') {
    ctx.font = `${Math.round(scalePx * 1.1)}px Georgia, serif`;
    ctx.fillText('⁂', centerX, y);
  } else if (ornament === 'fleuron') {
    ctx.font = `${Math.round(scalePx * 1.25)}px Georgia, serif`;
    ctx.fillText('❦', centerX, y);
  } else if (ornament === 'diamond') {
    const r = scalePx * 0.28;
    ctx.beginPath();
    ctx.moveTo(centerX, y - r);
    ctx.lineTo(centerX + r, y);
    ctx.lineTo(centerX, y + r);
    ctx.lineTo(centerX - r, y);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = Math.max(1, scalePx * 0.05);
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(centerX - contentWidth * 0.2, y);
    ctx.lineTo(centerX - r * 2.2, y);
    ctx.moveTo(centerX + r * 2.2, y);
    ctx.lineTo(centerX + contentWidth * 0.2, y);
    ctx.stroke();
  } else if (ornament === 'rule') {
    ctx.lineWidth = Math.max(1, scalePx * 0.06);
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(centerX - contentWidth * 0.22, y);
    ctx.lineTo(centerX + contentWidth * 0.22, y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders a single chapbook page onto an HTMLCanvasElement at exact physical millimeter scale.
 * Used identically for 300/600 DPI Print PDF export and Three.js 3D interactive booklet textures.
 */
export function renderChapbookPageToCanvas(
  page: ChapbookPage,
  settings: BookletSettings,
  options: PageRenderOptions
): HTMLCanvasElement {
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const pxPerMm = options.pxPerMm;
  const bleedMm = options.bleedMm ?? 0;
  const creepMm = options.creepShiftMm ?? 0;

  const effPageW = options.overridePageWidthMm ?? geom.pageWidthMm;
  const effPageH = options.overridePageHeightMm ?? geom.pageHeightMm;

  // Bleed applies on top, bottom, and outer edge (or all 4 sides in single-page PDF mode)
  const leftBleedMm = options.bleedAllSides || options.side === 'left' ? bleedMm : 0;
  const rightBleedMm = options.bleedAllSides || options.side === 'right' ? bleedMm : 0;
  const totalWidthMm = effPageW + leftBleedMm + rightBleedMm;
  const totalHeightMm = effPageH + bleedMm * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(totalWidthMm * pxPerMm));
  canvas.height = Math.max(64, Math.round(totalHeightMm * pxPerMm));

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const resolved = resolvePageStyle(page, settings);
  const ptToPx = (pt: number) => pt * 0.352778 * pxPerMm;

  // 1. Paper background fill (extends fully into bleed area)
  ctx.fillStyle = resolved.backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Optional subtle organic paper fiber grain for 3D preview
  if (options.addPaperGrain) {
    ctx.save();
    ctx.globalAlpha = 0.032;
    const step = Math.max(2, Math.round(pxPerMm * 0.35));
    for (let y = 0; y < canvas.height; y += step * 2) {
      for (let x = 0; x < canvas.width; x += step * 3) {
        const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        ctx.fillStyle = hash > 128 ? '#ffffff' : '#2a2218';
        ctx.fillRect(x, y, step, step);
      }
    }
    ctx.restore();
  }

  // Trim origin inside canvas
  const trimX = leftBleedMm * pxPerMm;
  const trimY = bleedMm * pxPerMm;
  const trimW = effPageW * pxPerMm;
  const trimH = effPageH * pxPerMm;

  // Full-bleed or background illustration layer (rendered behind frame & typography)
  const illus = page.illustration;
  const illusImg =
    options.loadedIllustration ??
    (illus?.dataUrl ? illustrationImageCache.get(illus.dataUrl) || null : null);

  if (illus && illusImg && illusImg.naturalWidth > 0) {
    if (illus.placement === 'full-bleed') {
      drawCoverCroppedImage(ctx, illusImg, 0, 0, canvas.width, canvas.height, illus.opacity);
    } else if (illus.placement === 'background') {
      drawCoverCroppedImage(ctx, illusImg, trimX, trimY, trimW, trimH, illus.opacity);
    }
  }

  // Margins (mirror inner/outer depending on left/right side + creep shift toward spine)
  // For a left page (verso), spine is on the RIGHT; creep shifts content slightly RIGHT (toward spine).
  // For a right page (recto), spine is on the LEFT; creep shifts content slightly LEFT (toward spine).
  const margins = resolvePageMargins(page, settings);
  const marginLeftMm =
    options.side === 'left'
      ? Math.max(3, margins.outerMm + creepMm)
      : Math.max(3, margins.innerMm - creepMm);
  const marginRightMm =
    options.side === 'left'
      ? Math.max(3, margins.innerMm - creepMm)
      : Math.max(3, margins.outerMm + creepMm);

  const contentX = trimX + marginLeftMm * pxPerMm;
  const contentY = trimY + margins.topMm * pxPerMm;
  const contentW = Math.max(20, trimW - (marginLeftMm + marginRightMm) * pxPerMm);
  const contentH = Math.max(20, trimH - (margins.topMm + margins.bottomMm) * pxPerMm);

  // Decorative double hairline frame for 'frame' ornament (covers / special pages)
  if (resolved.ornament === 'frame') {
    ctx.save();
    ctx.strokeStyle = resolved.accentColor;
    ctx.globalAlpha = 0.52;
    const inset = Math.min(margins.outerMm, margins.topMm) * 0.65 * pxPerMm;
    const fx = trimX + inset;
    const fy = trimY + inset;
    const fw = trimW - inset * 2;
    const fh = trimH - inset * 2;
    ctx.lineWidth = Math.max(1, 0.25 * pxPerMm);
    ctx.strokeRect(fx, fy, fw, fh);
    const innerGap = 1.6 * pxPerMm;
    ctx.globalAlpha = 0.28;
    ctx.strokeRect(fx + innerGap, fy + innerGap, fw - innerGap * 2, fh - innerGap * 2);
    ctx.restore();
  }

  // Running header (колонтитул)
  const headerFontPx = ptToPx(7.5);
  if (resolved.showHeader && resolved.headerText.trim()) {
    ctx.save();
    ctx.fillStyle = resolved.textColor;
    ctx.globalAlpha = 0.55;
    ctx.font = `italic ${headerFontPx}px ${resolved.cssFontFamily}`;
    ctx.textBaseline = 'top';
    const headerY = trimY + Math.max(4, margins.topMm * 0.42) * pxPerMm;
    if (options.side === 'left') {
      ctx.textAlign = 'left';
      ctx.fillText(resolved.headerText.trim(), contentX, headerY, contentW);
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(resolved.headerText.trim(), contentX + contentW, headerY, contentW);
    }
    ctx.restore();
  }

  // Measure vertical layout of title + ornament + epigraph + body + footerNote
  const titleFontPx = ptToPx(resolved.titleFontSizePt);
  const bodyFontPx = ptToPx(resolved.fontSizePt);
  const epigraphFontPx = ptToPx(Math.max(7.5, resolved.fontSizePt * 0.88));
  const noteFontPx = ptToPx(Math.max(7.5, resolved.fontSizePt * 0.84));

  const titleLines: string[] = [];
  if (page.title.trim()) {
    ctx.font = `600 ${titleFontPx}px ${resolved.cssHeadingFontFamily}`;
    titleLines.push(...wrapTextLines(ctx, page.title.trim(), contentW));
  }

  const epigraphLines: string[] = [];
  if (page.epigraph.trim()) {
    ctx.font = `italic ${epigraphFontPx}px ${resolved.cssFontFamily}`;
    epigraphLines.push(...wrapTextLines(ctx, page.epigraph.trim(), contentW * 0.88));
  }

  const bodyLines: string[] = [];
  if (page.body.trim()) {
    ctx.font = `400 ${bodyFontPx}px ${resolved.cssFontFamily}`;
    bodyLines.push(...wrapTextLines(ctx, page.body, contentW));
  }

  const titleLineH = titleFontPx * 1.25;
  const epigraphLineH = epigraphFontPx * 1.38;
  const bodyLineH = bodyFontPx * resolved.lineHeight;
  const hasInlineOrnament =
    resolved.ornament !== 'none' && resolved.ornament !== 'frame' && (titleLines.length > 0 || bodyLines.length > 0);

  // Measure inline top/bottom vignette dimensions
  let inlineVignetteW = 0;
  let inlineVignetteH = 0;
  const hasTopVignette = Boolean(illus && illusImg && illusImg.naturalWidth > 0 && illus.placement === 'top');
  const hasBottomVignette = Boolean(illus && illusImg && illusImg.naturalWidth > 0 && illus.placement === 'bottom');
  if ((hasTopVignette || hasBottomVignette) && illus && illusImg) {
    const scale = Math.max(0.2, Math.min(1, illus.scalePercent / 100));
    const aspect = illusImg.naturalHeight / illusImg.naturalWidth;
    let w = contentW * scale;
    let h = w * aspect;
    const maxH = contentH * 0.42;
    if (h > maxH) {
      h = maxH;
      w = h / aspect;
    }
    inlineVignetteW = w;
    inlineVignetteH = h;
  }

  let blockHeight = 0;
  if (hasTopVignette) blockHeight += inlineVignetteH + bodyFontPx * 0.9;
  if (titleLines.length > 0) blockHeight += titleLines.length * titleLineH + bodyFontPx * 0.65;
  if (hasInlineOrnament && titleLines.length > 0) blockHeight += bodyFontPx * 1.1;
  if (epigraphLines.length > 0) blockHeight += epigraphLines.length * epigraphLineH + bodyFontPx * 0.8;
  if (bodyLines.length > 0) blockHeight += bodyLines.length * bodyLineH;
  if (hasInlineOrnament && titleLines.length === 0 && bodyLines.length > 0) blockHeight += bodyFontPx * 1.4;
  if (hasBottomVignette) blockHeight += inlineVignetteH + bodyFontPx * 0.9;
  if (page.footerNote.trim()) blockHeight += noteFontPx * 2.2;

  let cursorY = contentY;
  if (resolved.verticalAlign === 'center') {
    cursorY = contentY + Math.max(0, (contentH - blockHeight) * 0.46);
  } else if (resolved.verticalAlign === 'bottom') {
    cursorY = contentY + Math.max(0, contentH - blockHeight);
  } else {
    cursorY = contentY + bodyFontPx * 0.4;
  }

  const anchorX =
    resolved.align === 'center'
      ? contentX + contentW / 2
      : resolved.align === 'right'
        ? contentX + contentW
        : contentX;

  ctx.save();
  ctx.fillStyle = resolved.textColor;
  ctx.textBaseline = 'top';
  ctx.textAlign = resolved.align;

  // Draw Top Vignette Illustration
  if (hasTopVignette && illus && illusImg) {
    const vx =
      resolved.align === 'left'
        ? contentX
        : resolved.align === 'right'
          ? contentX + contentW - inlineVignetteW
          : contentX + (contentW - inlineVignetteW) / 2;
    ctx.save();
    ctx.globalAlpha = Math.max(0.08, Math.min(1, illus.opacity));
    ctx.drawImage(illusImg, vx, cursorY, inlineVignetteW, inlineVignetteH);
    ctx.restore();
    cursorY += inlineVignetteH + bodyFontPx * 0.9;
  }

  // Draw Title
  if (titleLines.length > 0) {
    ctx.font = `600 ${titleFontPx}px ${resolved.cssHeadingFontFamily}`;
    for (const line of titleLines) {
      ctx.fillText(line, anchorX, cursorY, contentW);
      cursorY += titleLineH;
    }
    cursorY += bodyFontPx * 0.4;
  }

  // Draw ornament under title (or above epigraph)
  if (hasInlineOrnament && titleLines.length > 0) {
    const ornamentCenterX =
      resolved.align === 'left'
        ? contentX + Math.min(contentW * 0.25, 16 * pxPerMm)
        : resolved.align === 'right'
          ? contentX + contentW - Math.min(contentW * 0.25, 16 * pxPerMm)
          : contentX + contentW / 2;
    drawOrnament(ctx, resolved.ornament, ornamentCenterX, cursorY + bodyFontPx * 0.35, contentW, resolved.accentColor, bodyFontPx);
    cursorY += bodyFontPx * 1.25;
  }

  // Draw Epigraph
  if (epigraphLines.length > 0) {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.font = `italic ${epigraphFontPx}px ${resolved.cssFontFamily}`;
    const epiAnchorX =
      page.kind === 'poem' && resolved.align === 'left' ? contentX + contentW : anchorX;
    ctx.textAlign = page.kind === 'poem' && resolved.align === 'left' ? 'right' : resolved.align;
    for (const line of epigraphLines) {
      ctx.fillText(line, epiAnchorX, cursorY, contentW * 0.9);
      cursorY += epigraphLineH;
    }
    ctx.restore();
    cursorY += bodyFontPx * 0.85;
  }

  // Draw Body (Poem verses)
  if (bodyLines.length > 0) {
    ctx.font = `400 ${bodyFontPx}px ${resolved.cssFontFamily}`;
    ctx.textAlign = resolved.align;
    let firstNonEmptyRendered = false;

    for (const line of bodyLines) {
      if (cursorY > contentY + contentH - bodyLineH * 0.3) {
        break; // Clip gracefully inside page safe box
      }
      if (line === '') {
        cursorY += bodyLineH * 0.68;
        continue;
      }

      if (resolved.dropCap && !firstNonEmptyRendered && resolved.align === 'left' && line.length > 1) {
        firstNonEmptyRendered = true;
        const firstChar = line[0];
        const rest = line.slice(1);
        ctx.save();
        ctx.fillStyle = resolved.accentColor;
        ctx.font = `600 ${bodyFontPx * 1.85}px ${resolved.cssFontFamily}`;
        const charW = ctx.measureText(firstChar).width;
        ctx.fillText(firstChar, anchorX, cursorY - bodyFontPx * 0.45);
        ctx.restore();
        ctx.font = `400 ${bodyFontPx}px ${resolved.cssFontFamily}`;
        ctx.fillText(rest, anchorX + charW + bodyFontPx * 0.14, cursorY, contentW - charW);
      } else {
        firstNonEmptyRendered = true;
        ctx.fillText(line, anchorX, cursorY, contentW);
      }
      cursorY += bodyLineH;
    }
  }

  // Ornament below body if there was no title
  if (hasInlineOrnament && titleLines.length === 0 && bodyLines.length > 0) {
    drawOrnament(ctx, resolved.ornament, contentX + contentW / 2, cursorY + bodyFontPx * 0.8, contentW, resolved.accentColor, bodyFontPx);
    cursorY += bodyFontPx * 1.5;
  }

  // Draw Bottom Vignette Illustration
  if (hasBottomVignette && illus && illusImg) {
    const availH = contentY + contentH - cursorY - (page.footerNote.trim() ? noteFontPx * 1.8 : 0);
    if (availH > 16) {
      const drawH = Math.min(inlineVignetteH, availH);
      const drawW = drawH * (illusImg.naturalWidth / illusImg.naturalHeight);
      const vx =
        resolved.align === 'left'
          ? contentX
          : resolved.align === 'right'
            ? contentX + contentW - drawW
            : contentX + (contentW - drawW) / 2;
      ctx.save();
      ctx.globalAlpha = Math.max(0.08, Math.min(1, illus.opacity));
      ctx.drawImage(illusImg, vx, cursorY + bodyFontPx * 0.4, drawW, drawH);
      ctx.restore();
      cursorY += drawH + bodyFontPx * 0.8;
    }
  }

  // Footer note (date / signature / edition line)
  if (page.footerNote.trim()) {
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.font = `italic ${noteFontPx}px ${resolved.cssFontFamily}`;
    ctx.textAlign = page.kind === 'poem' ? 'right' : resolved.align;
    const noteX =
      page.kind === 'poem'
        ? contentX + contentW
        : anchorX;
    const noteY = Math.min(contentY + contentH - noteFontPx * 1.4, cursorY + noteFontPx * 0.9);
    ctx.fillText(page.footerNote.trim(), noteX, noteY, contentW);
    ctx.restore();
  }

  ctx.restore();

  // Global Footer + Page Number (колонтитул нижний / колонцифра)
  const footerY = trimY + trimH - Math.max(4.5, margins.bottomMm * 0.46) * pxPerMm;
  if (resolved.showPageNumber) {
    ctx.save();
    ctx.fillStyle = resolved.textColor;
    ctx.globalAlpha = 0.65;
    ctx.font = `400 ${ptToPx(8.5)}px ${resolved.cssFontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(String(page.pageNumber), trimX + trimW / 2, footerY);
    ctx.restore();
  } else if (settings.footerText.trim() && page.kind !== 'cover' && page.kind !== 'blank') {
    ctx.save();
    ctx.fillStyle = resolved.textColor;
    ctx.globalAlpha = 0.5;
    ctx.font = `400 ${ptToPx(7.5)}px ${resolved.cssFontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(settings.footerText.trim(), trimX + trimW / 2, footerY, contentW);
    ctx.restore();
  }

  // Optional inner spine shadow shading for 3D booklet realism
  if (options.addSpineShading) {
    ctx.save();
    const gradWidth = trimW * 0.14;
    if (options.side === 'left') {
      const grad = ctx.createLinearGradient(canvas.width - gradWidth, 0, canvas.width, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.7, 'rgba(0,0,0,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0.16)');
      ctx.fillStyle = grad;
      ctx.fillRect(canvas.width - gradWidth, 0, gradWidth, canvas.height);
    } else {
      const grad = ctx.createLinearGradient(0, 0, gradWidth, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.16)');
      grad.addColorStop(0.3, 'rgba(0,0,0,0.06)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, gradWidth, canvas.height);
    }
    ctx.restore();
  }

  return canvas;
}

/**
 * Async wrapper that ensures any attached page illustration is decoded before drawing.
 */
export async function renderChapbookPageToCanvasAsync(
  page: ChapbookPage,
  settings: BookletSettings,
  options: PageRenderOptions
): Promise<HTMLCanvasElement> {
  const loadedIllustration = page.illustration?.dataUrl
    ? await loadIllustrationImage(page.illustration.dataUrl)
    : null;
  return renderChapbookPageToCanvas(page, settings, {
    ...options,
    loadedIllustration,
  });
}
