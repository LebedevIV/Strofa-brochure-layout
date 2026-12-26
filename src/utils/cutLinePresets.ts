import type { CutLineStyle } from '../types/chapbook';

export interface CutLinePreset {
  id: string;
  name: string;
  style: CutLineStyle;
  widthPt: number;
  gapPt: number;
  isDefault?: boolean;
}

export const CUT_LINE_PRESETS_STORAGE_KEY = 'strofa_cut_line_presets_v1';
export const CURRENT_CUT_LINE_STYLE_VERSION = 2;

export const DEFAULT_DOTTED_LINE: Pick<CutLinePreset, 'style' | 'widthPt' | 'gapPt'> = {
  style: 'dotted',
  widthPt: 0.45,
  gapPt: 0.9,
};

export function getDefaultCutLineWidthPt(style: CutLineStyle): number {
  return style === 'dotted' ? 0.45 : 0.3;
}

export function getDefaultCutLineGapPt(style: CutLineStyle): number {
  switch (style) {
    case 'dotted':
      return 0.9;
    case 'dashed':
      return 2.0;
    case 'dash-dot':
      return 1.8;
    default:
      return 1.5;
  }
}

export interface CutLineDashSpec {
  dashArray?: number[];
  lineCap: 'round' | 'butt';
}

/**
 * Single source of truth for cut-line dash patterns across PDF (pdf-lib / jsPDF) and SVG preview.
 * For 'dotted', uses round caps with a tiny on-segment so every dot is a crisp circle spaced by gapPt.
 */
export function buildCutLineDashPattern(
  style: CutLineStyle,
  widthPt: number,
  gapPt: number,
  options?: { thinSeam?: boolean }
): CutLineDashSpec {
  const safeGap = Math.max(0.4, Math.min(8, Number.isFinite(gapPt) ? gapPt : getDefaultCutLineGapPt(style)));
  const safeW = Math.max(0.1, Math.min(1.2, Number.isFinite(widthPt) ? widthPt : getDefaultCutLineWidthPt(style)));
  if (style === 'dotted') {
    // With round line cap, a 0.05 pt dash draws a circle of diameter = widthPt.
    // Center-to-center pitch = widthPt + gapPt; keeps dots dense and almost continuous at default 0.9 pt.
    const dotStep = Math.max(0.35, (options?.thinSeam ? safeGap * 1.15 : safeGap) + safeW);
    return {
      dashArray: [0.05, Number(dotStep.toFixed(2))],
      lineCap: 'round',
    };
  }
  if (style === 'dashed') {
    const dashLen = options?.thinSeam ? 2.0 : 2.5;
    return {
      dashArray: [dashLen, Number(safeGap.toFixed(2))],
      lineCap: 'butt',
    };
  }
  if (style === 'dash-dot') {
    const longDash = options?.thinSeam ? 3.2 : 4.0;
    const dot = options?.thinSeam ? 0.5 : 0.6;
    return {
      dashArray: [longDash, Number(safeGap.toFixed(2)), dot, Number(safeGap.toFixed(2))],
      lineCap: 'round',
    };
  }
  return { dashArray: undefined, lineCap: 'butt' };
}

function generatePresetId(): string {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    cryptoObj.getRandomValues(bytes);
    return `cl_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  return `cl_${Date.now().toString(36)}`;
}

function isValidStyleValue(v: unknown): v is CutLineStyle {
  return (
    v === 'dotted' ||
    v === 'dashed' ||
    v === 'dash-dot' ||
    v === 'solid' ||
    v === 'corner-ticks' ||
    v === 'none'
  );
}

function sanitizePreset(raw: unknown): CutLinePreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (!isValidStyleValue(r.style)) return null;
  const widthPt = Number(
    Math.max(0.1, Math.min(1.2, typeof r.widthPt === 'number' && Number.isFinite(r.widthPt) ? r.widthPt : getDefaultCutLineWidthPt(r.style))).toFixed(2)
  );
  const gapPt = Number(
    Math.max(0.4, Math.min(8, typeof r.gapPt === 'number' && Number.isFinite(r.gapPt) ? r.gapPt : getDefaultCutLineGapPt(r.style))).toFixed(2)
  );
  return {
    id: r.id.slice(0, 48),
    name: r.name.trim().slice(0, 60),
    style: r.style,
    widthPt,
    gapPt,
    ...(r.isDefault === true ? { isDefault: true } : {}),
  };
}

function writePresets(presets: CutLinePreset[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUT_LINE_PRESETS_STORAGE_KEY, JSON.stringify(presets));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadCutLinePresets(): CutLinePreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUT_LINE_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizePreset)
      .filter((p): p is CutLinePreset => p !== null)
      .slice(0, 24);
  } catch {
    return [];
  }
}

export function saveCutLinePreset(input: {
  name: string;
  style: CutLineStyle;
  widthPt: number;
  gapPt: number;
  setAsDefault?: boolean;
}): CutLinePreset[] {
  const name = input.name.trim().slice(0, 60);
  if (!name) return loadCutLinePresets();
  const existing = loadCutLinePresets();
  const newPreset: CutLinePreset = {
    id: generatePresetId(),
    name,
    style: input.style,
    widthPt: Number(Math.max(0.1, Math.min(1.2, input.widthPt)).toFixed(2)),
    gapPt: Number(Math.max(0.4, Math.min(8, input.gapPt)).toFixed(2)),
    ...(input.setAsDefault ? { isDefault: true } : {}),
  };
  const base = input.setAsDefault
    ? existing.map((p) => ({ ...p, isDefault: undefined }))
    : existing;
  const next = [newPreset, ...base].slice(0, 24);
  writePresets(next);
  return next;
}

export function setDefaultCutLinePreset(presetId: string | null): CutLinePreset[] {
  const existing = loadCutLinePresets();
  const next = existing.map((p) =>
    presetId && p.id === presetId
      ? { ...p, isDefault: true }
      : { ...p, isDefault: undefined }
  );
  writePresets(next);
  return next;
}

export function deleteCutLinePreset(presetId: string): CutLinePreset[] {
  const next = loadCutLinePresets().filter((p) => p.id !== presetId);
  writePresets(next);
  return next;
}

export function getActiveDefaultCutLinePreset(): CutLinePreset | null {
  const presets = loadCutLinePresets();
  return presets.find((p) => p.isDefault) ?? null;
}
