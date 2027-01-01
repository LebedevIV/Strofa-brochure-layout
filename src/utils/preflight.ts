import {
  CHAPBOOK_FONTS,
  type BookletSettings,
  type ChapbookPage,
  type ChapbookProject,
  type PageIllustration,
  type PdfExportOptions,
} from '../types/chapbook';
import { computePrintGeometry, resolvePageMargins, resolvePageStyle } from './imposition';

export type PreflightSeverity = 'error' | 'warning' | 'info';

export interface PreflightIssue {
  id: string;
  severity: PreflightSeverity;
  code:
    | 'text-overflow'
    | 'small-font'
    | 'low-contrast'
    | 'missing-bleed'
    | 'low-dpi'
    | 'cramped-margins'
    | 'vector-script-font'
    | 'stanza-break';
  pageNumber?: number;
  title: string;
  detail: string;
}

export interface PreflightReport {
  issues: PreflightIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  isPrintReady: boolean;
}

export interface IllustrationDpiInfo {
  effectiveDpi: number;
  targetWidthMm: number;
  targetHeightMm: number;
  quality: 'excellent' | 'acceptable' | 'low';
}

function parseHexColor(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Computes WCAG 2.1 contrast ratio (1.0 .. 21.0) between two hex colors.
 */
export function computeContrastRatio(hexA: string, hexB: string): number {
  const rgbA = parseHexColor(hexA);
  const rgbB = parseHexColor(hexB);
  if (!rgbA || !rgbB) return 21;
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Computes exact physical print DPI of a page illustration based on its pixel dimensions
 * and placement size in millimeters.
 */
export function computeIllustrationDpi(
  illustration: PageIllustration,
  settings: BookletSettings,
  page?: Pick<ChapbookPage, 'style'>
): IllustrationDpiInfo {
  const geom = computePrintGeometry(settings, { includeBleed: true });
  const margins = page ? resolvePageMargins(page, settings) : resolvePageMargins({ style: {} }, settings);
  const contentW = Math.max(15, geom.pageWidthMm - margins.innerMm - margins.outerMm);
  const contentH = Math.max(20, geom.pageHeightMm - margins.topMm - margins.bottomMm);
  const aspect =
    illustration.naturalHeight > 0 && illustration.naturalWidth > 0
      ? illustration.naturalHeight / illustration.naturalWidth
      : 1;

  let targetWidthMm = contentW;
  let targetHeightMm = contentW * aspect;

  if (illustration.placement === 'full-bleed') {
    targetWidthMm = geom.pageWidthMm + settings.bleedMm * 2;
    targetHeightMm = geom.pageHeightMm + settings.bleedMm * 2;
  } else if (illustration.placement === 'background') {
    targetWidthMm = geom.pageWidthMm;
    targetHeightMm = geom.pageHeightMm;
  } else {
    const scale = Math.max(0.2, Math.min(1, illustration.scalePercent / 100));
    targetWidthMm = contentW * scale;
    targetHeightMm = Math.min(contentH * 0.44, targetWidthMm * aspect);
    targetWidthMm = aspect > 0 ? targetHeightMm / aspect : targetWidthMm;
  }

  const dpiX = targetWidthMm > 0 ? illustration.naturalWidth / (targetWidthMm / 25.4) : 300;
  const dpiY = targetHeightMm > 0 ? illustration.naturalHeight / (targetHeightMm / 25.4) : 300;
  // For cover-fit background/full-bleed, the limiting axis is the smaller DPI
  const effectiveDpi = Math.round(Math.min(dpiX, dpiY));
  const quality: IllustrationDpiInfo['quality'] =
    effectiveDpi >= 290 ? 'excellent' : effectiveDpi >= 190 ? 'acceptable' : 'low';

  return {
    effectiveDpi,
    targetWidthMm: Number(targetWidthMm.toFixed(1)),
    targetHeightMm: Number(targetHeightMm.toFixed(1)),
    quality,
  };
}

function estimateWrappedLineCount(text: string, fontSizePt: number, maxWidthMm: number): number {
  if (!text.trim()) return 0;
  // Average Russian serif glyph advance ~ 0.49em in mm (1pt = 0.3528mm)
  const avgCharWidthMm = Math.max(0.6, fontSizePt * 0.352778 * 0.5);
  const charsPerLine = Math.max(6, Math.floor(maxWidthMm / avgCharWidthMm));
  const paragraphs = text.split('\n');
  let lines = 0;
  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines += 0.68;
      continue;
    }
    const words = para.split(/\s+/);
    let currentLen = 0;
    let paraLines = 1;
    for (const w of words) {
      if (currentLen === 0) {
        currentLen = w.length;
      } else if (currentLen + 1 + w.length <= charsPerLine) {
        currentLen += 1 + w.length;
      } else {
        paraLines += 1;
        currentLen = w.length;
      }
    }
    lines += paraLines;
  }
  return lines;
}

const SCRIPT_OR_DECORATIVE_FONTS = new Set([
  ...CHAPBOOK_FONTS.filter((f) => f.category === 'Рукописный').map((f) => f.id),
  'Lobster',
  'Pacifico',
  'Poiret One',
  'Kelly Slab',
]);

/**
 * Pure prepress preflight validator run prior to PDF export.
 * Surfaces actionable page-level print issues (overflow, low contrast, low DPI, missing bleed, cramped margins).
 */
export function runPreflightChecks(
  project: ChapbookProject,
  pdfOptions?: Partial<PdfExportOptions>
): PreflightReport {
  const issues: PreflightIssue[] = [];
  const { settings, pages } = project;
  const geom = computePrintGeometry(settings, { includeBleed: pdfOptions?.includeBleed ?? true });
  const contentW = geom.pageWidthMm - settings.marginInnerMm - settings.marginOuterMm;
  const contentH = geom.pageHeightMm - settings.marginTopMm - settings.marginBottomMm;

  // 1. Cramped margins check (calibrated for A7 / A8 / A9 micro-formats)
  const minContentWidthMm = geom.pageWidthMm <= 42 ? 18 : geom.pageWidthMm <= 56 ? 24 : 28;
  if (
    contentW < geom.pageWidthMm * 0.45 ||
    contentH < geom.pageHeightMm * 0.48 ||
    contentW < minContentWidthMm
  ) {
    issues.push({
      id: 'cramped-margins',
      severity: 'error',
      code: 'cramped-margins',
      title: 'Слишком широкие поля для выбранного формата',
      detail: `Полезная область набора всего ${Math.max(0, contentW).toFixed(1)}×${Math.max(0, contentH).toFixed(1)} мм при полосе ${geom.pageWidthMm}×${geom.pageHeightMm} мм. Уменьшите поля во вкладке «Макет и печать» или «Спуск полос».`,
    });
  }

  const minRecommendedFontPt =
    geom.pageWidthMm <= 42 ? 3.5 : geom.pageWidthMm <= 55 ? 5.5 : geom.pageWidthMm <= 76 ? 6.0 : 8.0;
  let scriptFontPages: number[] = [];

  for (const page of pages) {
    if (page.kind === 'blank') continue;
    const resolved = resolvePageStyle(page, settings);
    const pageMargins = resolvePageMargins(page, settings);
    const pageContentW = geom.pageWidthMm - pageMargins.innerMm - pageMargins.outerMm;
    const pageContentH = geom.pageHeightMm - pageMargins.topMm - pageMargins.bottomMm;
    if (
      pageMargins.hasAnyOverride &&
      (pageContentW < geom.pageWidthMm * 0.45 ||
        pageContentH < geom.pageHeightMm * 0.48 ||
        pageContentW < minContentWidthMm)
    ) {
      issues.push({
        id: `cramped-margins-p${page.pageNumber}`,
        severity: 'error',
        code: 'cramped-margins',
        pageNumber: page.pageNumber,
        title: `Слишком широкие индивидуальные поля на стр. ${page.pageNumber}`,
        detail: `Полезная область набора всего ${Math.max(0, pageContentW).toFixed(1)}×${Math.max(0, pageContentH).toFixed(1)} мм. Уменьшите или сбросьте поля страницы.`,
      });
    }
    const hasContent =
      page.title.trim().length > 0 ||
      page.epigraph.trim().length > 0 ||
      page.body.trim().length > 0;

    // 2. Small font size warning
    if (hasContent && resolved.fontSizePt < minRecommendedFontPt) {
      issues.push({
        id: `small-font-${page.pageNumber}`,
        severity: 'warning',
        code: 'small-font',
        pageNumber: page.pageNumber,
        title: `Мелкий кегль на стр. ${page.pageNumber} (${resolved.fontSizePt} pt)`,
        detail: `Для комфортного чтения в печати рекомендуется не менее ${minRecommendedFontPt} pt.`,
      });
    }

    // 3. Low text-to-paper contrast warning
    if (hasContent) {
      const ratio = computeContrastRatio(resolved.textColor, resolved.backgroundColor);
      if (ratio < 4.5) {
        issues.push({
          id: `low-contrast-${page.pageNumber}`,
          severity: 'warning',
          code: 'low-contrast',
          pageNumber: page.pageNumber,
          title: `Низкий контраст текста на стр. ${page.pageNumber} (${ratio}:1)`,
          detail: 'Текст может плохо читаться на бумаге. Выберите более тёмный цвет шрифта или светлый фон.',
        });
      }
    }

    // 4. Missing bleed on colored/dark page or full-bleed illustration
    const isNonWhiteBg = resolved.backgroundColor.toLowerCase() !== '#ffffff';
    const hasFullBleedImg = page.illustration?.placement === 'full-bleed';
    const effectiveBleed = pdfOptions?.includeBleed === false ? 0 : settings.bleedMm;
    if (effectiveBleed === 0 && (hasFullBleedImg || (page.kind === 'cover' && isNonWhiteBg))) {
      issues.push({
        id: `missing-bleed-${page.pageNumber}`,
        severity: 'warning',
        code: 'missing-bleed',
        pageNumber: page.pageNumber,
        title: `Нет вылета под обрез на стр. ${page.pageNumber}`,
        detail: hasFullBleedImg
          ? 'На полосе есть иллюстрация навылет, но вылет равен 0 мм — возможна белая полоса после реза.'
          : 'Цветная обложка без вылета под обрез (рекомендуется 2–3 мм для типографии).',
      });
    }

    // 5. Illustration physical DPI check
    if (page.illustration) {
      const dpiInfo = computeIllustrationDpi(page.illustration, settings, page);
      if (dpiInfo.effectiveDpi < 190) {
        issues.push({
          id: `low-dpi-${page.pageNumber}`,
          severity: 'error',
          code: 'low-dpi',
          pageNumber: page.pageNumber,
          title: `Низкое разрешение иллюстрации на стр. ${page.pageNumber} (${dpiInfo.effectiveDpi} DPI)`,
          detail: `Для размера ${dpiInfo.targetWidthMm}×${dpiInfo.targetHeightMm} мм в типографии нужно 300 DPI. Изображение может выглядеть размытым.`,
        });
      } else if (dpiInfo.effectiveDpi < 290) {
        issues.push({
          id: `warn-dpi-${page.pageNumber}`,
          severity: 'warning',
          code: 'low-dpi',
          pageNumber: page.pageNumber,
          title: `Иллюстрация ниже 300 DPI на стр. ${page.pageNumber} (${dpiInfo.effectiveDpi} DPI)`,
          detail: 'Приемлемо для домашнего принтера, но для офсетной типографии лучше загрузить оригинал крупнее.',
        });
      }
    }

    // 6. Estimated vertical text overflow check
    if (hasContent && pageContentW > 10 && pageContentH > 10) {
      const ptToMm = 0.352778;
      let usedH = 0;
      if (page.illustration && (page.illustration.placement === 'top' || page.illustration.placement === 'bottom')) {
        const dpiInfo = computeIllustrationDpi(page.illustration, settings, page);
        usedH += dpiInfo.targetHeightMm + 3.5;
      }
      if (page.title.trim()) {
        const tLines = estimateWrappedLineCount(page.title.trim(), resolved.titleFontSizePt, pageContentW);
        usedH += tLines * resolved.titleFontSizePt * ptToMm * 1.25 + resolved.fontSizePt * ptToMm * 0.65;
      }
      if (page.epigraph.trim()) {
        const epiPt = Math.max(3.2, resolved.fontSizePt * 0.88);
        const eLines = estimateWrappedLineCount(page.epigraph.trim(), epiPt, pageContentW * 0.88);
        usedH += eLines * epiPt * ptToMm * 1.38 + resolved.fontSizePt * ptToMm * 0.8;
      }
      if (page.body.trim()) {
        const bLines = estimateWrappedLineCount(page.body, resolved.fontSizePt, pageContentW);
        usedH += bLines * resolved.fontSizePt * ptToMm * resolved.lineHeight;
      }
      if (page.footerNote.trim()) {
        usedH += Math.max(3.2, resolved.fontSizePt * 0.84) * ptToMm * 2.0;
      }
      if (usedH > pageContentH * 1.02) {
        issues.push({
          id: `overflow-${page.pageNumber}`,
          severity: 'error',
          code: 'text-overflow',
          pageNumber: page.pageNumber,
          title: `Текст не помещается в поля на стр. ${page.pageNumber}`,
          detail: `Оценочная высота набора (${usedH.toFixed(0)} мм) превышает безопасную область (${pageContentH.toFixed(0)} мм). Уменьшите кегль, интерлиньяж или перенесите часть строф.`,
        });
      }
    }

    if (hasContent && SCRIPT_OR_DECORATIVE_FONTS.has(resolved.fontFamily)) {
      scriptFontPages.push(page.pageNumber);
    }
  }

  // 7. Informative note if vector PDF mode is selected with Google script fonts
  if (pdfOptions?.renderEngine === 'vector' && scriptFontPages.length > 0) {
    issues.push({
      id: 'vector-script-font',
      severity: 'info',
      code: 'vector-script-font',
      pageNumber: scriptFontPages[0],
      title: `Рукописные шрифты на стр. ${scriptFontPages.slice(0, 4).join(', ')}${scriptFontPages.length > 4 ? '…' : ''}`,
      detail: 'В векторном PDF рукописные шрифты заменяются на курсивную антикву Liberation Serif. Чтобы сохранить точное начертание рукописного шрифта, переключите движок на растровый 300–600 DPI.',
    });
  }

  // 8. Soft stanza-break check across consecutive poem pages
  const stanzaBreaks = detectSplitStanzas(project.pages);
  for (const sb of stanzaBreaks) {
    issues.push({
      id: `stanza-break-${sb.fromPage}-${sb.toPage}`,
      severity: 'info',
      code: 'stanza-break',
      pageNumber: sb.fromPage,
      title: `Возможен разрыв строфы: стр. ${sb.fromPage} → ${sb.toPage}`,
      detail: `В конце стр. ${sb.fromPage} осталось ${sb.trailingLines} стр. без финального знака препинания, а на стр. ${sb.toPage} начинается ${sb.leadingLines} стр. Проверьте разделитель «---», чтобы не разрывать короткую строфу.`,
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const infoCount = issues.filter((i) => i.severity === 'info').length;

  return {
    issues,
    errorCount,
    warningCount,
    infoCount,
    isPrintReady: errorCount === 0,
  };
}

export interface StanzaBreakWarning {
  fromPage: number;
  toPage: number;
  trailingLines: number;
  leadingLines: number;
  excerpt: string;
}

const SENTENCE_END_RE = /[.!?…»)"'\]*]\s*$/;

function getStanzaBlocks(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, '\n');
  const rawBlocks = normalized.split(/\n\s*\n+/);
  return rawBlocks
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    )
    .filter((lines) => lines.length > 0);
}

/**
 * Flags probable accidental breaks inside a short 2–4 line stanza across consecutive poem pages.
 */
export function detectSplitStanzas(pages: ChapbookPage[]): StanzaBreakWarning[] {
  const warnings: StanzaBreakWarning[] = [];
  for (let i = 0; i < pages.length - 1; i += 1) {
    const cur = pages[i];
    const next = pages[i + 1];
    if (cur.kind !== 'poem' || next.kind !== 'poem') continue;
    // A titled next page clearly starts a new poem
    if (next.title.trim().length > 0) continue;
    const curBlocks = getStanzaBlocks(cur.body);
    const nextBlocks = getStanzaBlocks(next.body);
    if (curBlocks.length === 0 || nextBlocks.length === 0) continue;
    const lastBlock = curBlocks[curBlocks.length - 1];
    const firstBlock = nextBlocks[0];
    const lastLine = lastBlock[lastBlock.length - 1] || '';
    const firstLine = firstBlock[0] || '';
    const combined = lastBlock.length + firstBlock.length;
    if (
      lastBlock.length <= 3 &&
      firstBlock.length <= 3 &&
      combined <= 5 &&
      lastLine.length > 0 &&
      !SENTENCE_END_RE.test(lastLine) &&
      /^[a-zа-яё—–,]/u.test(firstLine)
    ) {
      warnings.push({
        fromPage: cur.pageNumber,
        toPage: next.pageNumber,
        trailingLines: lastBlock.length,
        leadingLines: firstBlock.length,
        excerpt: `${lastLine} / ${firstLine}`.slice(0, 120),
      });
    }
  }
  return warnings;
}

/**
 * Flags probable broken 2–4 line stanzas across manual `---` page breaks inside a manuscript draft.
 */
export function detectSplitStanzasInManuscript(
  text: string,
  delimiter = '---'
): StanzaBreakWarning[] {
  const cleanDelim = delimiter.trim() || '---';
  const escaped = cleanDelim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const segments = text
    .replace(/\r\n/g, '\n')
    .split(new RegExp(`^\\s*${escaped}\\s*$`, 'm'));
  const warnings: StanzaBreakWarning[] = [];
  for (let i = 0; i < segments.length - 1; i += 1) {
    const curBlocks = getStanzaBlocks(segments[i]);
    const nextBlocks = getStanzaBlocks(segments[i + 1]);
    if (curBlocks.length === 0 || nextBlocks.length === 0) continue;
    const lastBlock = curBlocks[curBlocks.length - 1];
    const firstBlock = nextBlocks[0];
    const lastLine = lastBlock[lastBlock.length - 1] || '';
    const firstLine = firstBlock[0] || '';
    const combined = lastBlock.length + firstBlock.length;
    if (
      lastBlock.length <= 3 &&
      firstBlock.length <= 3 &&
      combined <= 5 &&
      lastLine.length > 0 &&
      !SENTENCE_END_RE.test(lastLine) &&
      /^[a-zа-яё—–,]/u.test(firstLine)
    ) {
      warnings.push({
        fromPage: i + 1,
        toPage: i + 2,
        trailingLines: lastBlock.length,
        leadingLines: firstBlock.length,
        excerpt: `${lastLine} / ${firstLine}`.slice(0, 120),
      });
    }
  }
  return warnings;
}

