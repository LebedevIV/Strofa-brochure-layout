import {
  PAPER_FORMATS,
  type ChapbookPage,
  type ChapbookProject,
} from '../types/chapbook';

export interface SnapshotDiffSummary {
  isIdentical: boolean;
  titleChanged: boolean;
  authorChanged: boolean;
  formatChanged: boolean;
  formatTransition?: string;
  pageDelta: number;
  changedSettings: string[];
  changedPageNumbers: number[];
  summaryLine: string;
  details: string[];
}

function getFormatShortLabel(formatId: ChapbookProject['settings']['formatId']): string {
  return PAPER_FORMATS.find((f) => f.id === formatId)?.shortLabel || 'Свой';
}

function pagesEqual(a: ChapbookPage | undefined, b: ChapbookPage | undefined): boolean {
  if (!a || !b) return false;
  if (
    a.kind !== b.kind ||
    a.title !== b.title ||
    a.epigraph !== b.epigraph ||
    a.body !== b.body ||
    a.footerNote !== b.footerNote
  ) {
    return false;
  }
  return (
    JSON.stringify(a.style ?? null) === JSON.stringify(b.style ?? null) &&
    JSON.stringify(a.illustration ?? null) === JSON.stringify(b.illustration ?? null)
  );
}

function formatPageListPreview(pages: number[], maxShown = 6): string {
  if (pages.length === 0) return '';
  if (pages.length <= maxShown) return pages.join(', ');
  return `${pages.slice(0, maxShown).join(', ')} и ещё ${pages.length - maxShown}`;
}

/**
 * Computes a concise human-readable diff describing what will change
 * when restoring `snapshot` over `current`.
 * Note: direction is current -> snapshot ("upon restore").
 */
export function computeSnapshotDiff(
  current: ChapbookProject,
  snapshot: ChapbookProject
): SnapshotDiffSummary {
  const details: string[] = [];
  const titleChanged = (current.title || '').trim() !== (snapshot.title || '').trim();
  const authorChanged = (current.author || '').trim() !== (snapshot.author || '').trim();
  const formatChanged = current.settings.formatId !== snapshot.settings.formatId;
  const pageDelta = snapshot.pages.length - current.pages.length;

  if (titleChanged) {
    details.push(`Название: «${snapshot.title || 'Без названия'}»`);
  }
  if (authorChanged) {
    details.push(`Автор: ${snapshot.author || 'не указан'}`);
  }

  let formatTransition: string | undefined;
  if (formatChanged) {
    formatTransition = `${getFormatShortLabel(current.settings.formatId)} → ${getFormatShortLabel(snapshot.settings.formatId)}`;
    details.push(`Формат: ${formatTransition}`);
  }

  if (pageDelta !== 0) {
    const sign = pageDelta > 0 ? '+' : '';
    details.push(`Объём: ${sign}${pageDelta} стр. (${current.pages.length} → ${snapshot.pages.length})`);
  }

  const changedSettings: string[] = [];
  const cs = current.settings;
  const ss = snapshot.settings;

  if (cs.defaultFont !== ss.defaultFont) changedSettings.push('шрифт');
  if (cs.defaultFontSizePt !== ss.defaultFontSizePt) changedSettings.push('кегль');
  if (cs.defaultLineHeight !== ss.defaultLineHeight) changedSettings.push('интерлиньяж');
  if (cs.paperTint !== ss.paperTint) changedSettings.push('фон бумаги');
  if (cs.defaultTextColor !== ss.defaultTextColor) changedSettings.push('цвет текста');
  if (
    cs.marginTopMm !== ss.marginTopMm ||
    cs.marginBottomMm !== ss.marginBottomMm ||
    cs.marginInnerMm !== ss.marginInnerMm ||
    cs.marginOuterMm !== ss.marginOuterMm
  ) {
    changedSettings.push('поля');
  }
  if (cs.bleedMm !== ss.bleedMm) changedSettings.push('вылет');
  if (cs.creepMode !== ss.creepMode || cs.creepPerSheetMm !== ss.creepPerSheetMm) {
    changedSettings.push('сползание');
  }
  if (
    cs.nupCutMode !== ss.nupCutMode ||
    cs.cutLineStyle !== ss.cutLineStyle ||
    cs.nupLayoutMode !== ss.nupLayoutMode ||
    cs.nupCopies !== ss.nupCopies ||
    cs.nupUsePrinterMarginsAsPageMargins !== ss.nupUsePrinterMarginsAsPageMargins
  ) {
    changedSettings.push('раскладка A4 / рез');
  }

  if (changedSettings.length > 0) {
    details.push(`Оформление: ${changedSettings.join(', ')}`);
  }

  const commonCount = Math.min(current.pages.length, snapshot.pages.length);
  const changedPageNumbers: number[] = [];
  for (let i = 0; i < commonCount; i += 1) {
    if (!pagesEqual(current.pages[i], snapshot.pages[i])) {
      changedPageNumbers.push(current.pages[i]?.pageNumber ?? i + 1);
    }
  }
  if (changedPageNumbers.length > 0) {
    details.push(`Правки на стр.: ${formatPageListPreview(changedPageNumbers)}`);
  }

  const isIdentical =
    !titleChanged &&
    !authorChanged &&
    !formatChanged &&
    pageDelta === 0 &&
    changedSettings.length === 0 &&
    changedPageNumbers.length === 0;

  let summaryLine: string;
  if (isIdentical) {
    summaryLine = 'Совпадает с текущим макетом';
  } else {
    const parts: string[] = [];
    if (formatTransition) parts.push(`формат ${formatTransition}`);
    if (pageDelta !== 0) parts.push(`${pageDelta > 0 ? '+' : ''}${pageDelta} стр.`);
    if (changedPageNumbers.length > 0) {
      parts.push(`стр. ${formatPageListPreview(changedPageNumbers, 3)}`);
    }
    if (changedSettings.length > 0) {
      parts.push(changedSettings.slice(0, 2).join(', ') + (changedSettings.length > 2 ? '…' : ''));
    }
    if (parts.length === 0 && (titleChanged || authorChanged)) {
      parts.push('метаданные книги');
    }
    summaryLine = parts.join(' · ');
  }

  return {
    isIdentical,
    titleChanged,
    authorChanged,
    formatChanged,
    formatTransition,
    pageDelta,
    changedSettings,
    changedPageNumbers,
    summaryLine,
    details,
  };
}
