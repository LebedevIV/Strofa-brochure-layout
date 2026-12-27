import type { PublishedSharedViewSummary } from './collabRoles';

export const GUIDED_HINTS_STORAGE_KEY = 'strofa_guided_hints_v1';

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Loads whether progressive guided hints are enabled (defaults to true). */
export function loadGuidedHintsEnabled(storage?: StorageLike | null): boolean {
  const s = storage === undefined ? getBrowserStorage() : storage;
  if (!s) return true;
  try {
    const raw = s.getItem(GUIDED_HINTS_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

/** Persists the guided hints preference to localStorage. */
export function saveGuidedHintsEnabled(enabled: boolean, storage?: StorageLike | null): boolean {
  const s = storage === undefined ? getBrowserStorage() : storage;
  if (s) {
    try {
      s.setItem(GUIDED_HINTS_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
  return enabled;
}

export type ManuscriptHintStage = 'none' | 'empty' | 'needs-split' | 'ready-to-apply' | 'applied';
export type ManuscriptHintTarget = 'textarea' | 'upload' | 'delimiter' | 'insert-break' | 'apply';

export interface ManuscriptHintResult {
  stage: ManuscriptHintStage;
  targets: ManuscriptHintTarget[];
  /** True when at least one highlighted target lives inside the collapsed mobile "Ещё" menu. */
  mobileMenuDot: boolean;
  /** Short Russian micro-hint shown subtly below the manuscript toolbar/footer when helpful. */
  hintText: string | null;
}

export interface ManuscriptHintInput {
  rawText: string;
  blocksCount: number;
  isDirty: boolean;
  enabled: boolean;
  aiAvailable?: boolean;
}

export function computeManuscriptHints(input: ManuscriptHintInput): ManuscriptHintResult {
  if (!input.enabled) {
    return { stage: 'none', targets: [], mobileMenuDot: false, hintText: null };
  }

  const trimmed = input.rawText.trim();
  if (!trimmed) {
    return {
      stage: 'empty',
      targets: ['textarea', 'upload'],
      mobileMenuDot: true,
      hintText: 'Следующий шаг: вставьте текст стихов или загрузите файл .docx / .md / .txt.',
    };
  }

  const nonEmptyLines = trimmed
    .split(/\r?\n/)
    .reduce((acc, line) => (line.trim().length > 0 ? acc + 1 : acc), 0);
  const looksMultiSection = nonEmptyLines >= 2 || trimmed.length >= 80;

  if (input.blocksCount === 1 && looksMultiSection) {
    return {
      stage: 'needs-split',
      targets: ['delimiter', 'insert-break'],
      mobileMenuDot: true,
      hintText: input.aiAvailable
        ? 'Текст пока одним блоком: укажите свой разделитель («Делить по:»), вставьте «Разрыв страницы» или нажмите «AI-разбивка».'
        : 'Текст пока одним блоком: укажите свой разделитель («Делить по:») или поставьте курсор и нажмите «Разрыв страницы».',
    };
  }

  if (input.isDirty && input.blocksCount >= 1) {
    return {
      stage: 'ready-to-apply',
      targets: ['apply'],
      mobileMenuDot: false,
      hintText:
        input.blocksCount >= 2
          ? `Готово страниц: ${input.blocksCount}. Нажмите «Применить» («В макет»), чтобы перенести текст в сборник.`
          : 'Нажмите «Применить» («В макет»), чтобы перенести текст в сборник.',
    };
  }

  return { stage: 'applied', targets: [], mobileMenuDot: false, hintText: null };
}

export type StartScreenHintTarget = 'new-project' | 'demo-project';

export function getStartScreenHintTargets(
  recentProjectsCount: number,
  enabled: boolean
): StartScreenHintTarget[] {
  if (!enabled || recentProjectsCount > 0) return [];
  return ['new-project', 'demo-project'];
}

export type EdgeAsCutHintTarget = 'apply-recommended-margins' | null;

export function getEdgeAsCutHintTarget(
  edgeAsCutEnabled: boolean,
  hasIssues: boolean,
  enabled: boolean
): EdgeAsCutHintTarget {
  if (!enabled || !edgeAsCutEnabled || !hasIssues) return null;
  return 'apply-recommended-margins';
}

export type DuplexPrintHintTarget = 'test-sheet' | 'fronts' | 'backs';

export function getDuplexPrintHintTargets(input: {
  isManualDuplex: boolean;
  lastPrintedFronts: boolean;
  enabled: boolean;
}): DuplexPrintHintTarget[] {
  if (!input.enabled || !input.isManualDuplex) return [];
  return input.lastPrintedFronts ? ['backs'] : ['test-sheet', 'fronts'];
}

/** Tolerance in ms so a freshly updated snapshot is never flagged stale due to local clock drift. */
export const PUBLIC_SNAPSHOT_STALE_TOLERANCE_MS = 1500;

export function isPublicSnapshotStale(
  publishedView: Pick<PublishedSharedViewSummary, 'updatedAtMs'> | null | undefined,
  projectUpdatedAtMs: number
): boolean {
  if (!publishedView || !Number.isFinite(projectUpdatedAtMs)) return false;
  return projectUpdatedAtMs > publishedView.updatedAtMs + PUBLIC_SNAPSHOT_STALE_TOLERANCE_MS;
}

export function shouldHighlightPostApplyTab(
  suggestEditorTab: boolean,
  activeTab: string,
  enabled: boolean
): boolean {
  return enabled && suggestEditorTab && activeTab === 'manuscript';
}
