import type { ChapbookProject } from '../types/chapbook';

export function parseHexColorToRgb(hex: string): [number, number, number] | null {
  if (typeof hex !== 'string') return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16),
      parseInt(cleaned[1] + cleaned[1], 16),
      parseInt(cleaned[2] + cleaned[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return null;
}

export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexColorToRgb(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isNonWhitePaperColor(hex: string | undefined): boolean {
  if (!hex) return false;
  const rgb = parseHexColorToRgb(hex);
  if (!rgb) return false;
  return !(rgb[0] >= 253 && rgb[1] >= 253 && rgb[2] >= 253);
}

export function getContrastInkForBackground(bgHex: string): string {
  return getRelativeLuminance(bgHex) < 0.36 ? '#F2EFE8' : '#1D1B18';
}

export function projectHasNonWhiteBackground(project: ChapbookProject): boolean {
  if (isNonWhitePaperColor(project.settings.paperTint)) return true;
  return project.pages.some((p) => isNonWhitePaperColor(p.style?.backgroundColor));
}

/**
 * Returns a shallow derived copy of `project` prepared for printing on pure white paper
 * (avoids light gray halftone raster on B&W laser/inkjet printers).
 * Automatically flips very light ink colors to dark charcoal so text never disappears.
 */
export function applyWhitePrintBackground(project: ChapbookProject): ChapbookProject {
  const defaultInk =
    getRelativeLuminance(project.settings.defaultTextColor) > 0.55
      ? '#1D1B18'
      : project.settings.defaultTextColor;

  return {
    ...project,
    settings: {
      ...project.settings,
      paperTint: '#FFFFFF',
      defaultTextColor: defaultInk,
    },
    pages: project.pages.map((page) => {
      const st = page.style;
      if (!st) return page;
      const nextStyle = { ...st };
      delete nextStyle.backgroundColor;
      if (nextStyle.textColor && getRelativeLuminance(nextStyle.textColor) > 0.55) {
        nextStyle.textColor = '#1D1B18';
      }
      return {
        ...page,
        style: nextStyle,
      };
    }),
  };
}
