import type { WorkspaceTab } from '../types/chapbook';

export type HelpSectionId =
  | 'walkthrough'
  | 'overview'
  | 'bulk-import'
  | 'editor'
  | 'imposition'
  | 'prepress-3d'
  | 'pdf-print'
  | 'voice-ai'
  | 'cloud-snapshots'
  | 'standalone-mobile'
  | 'shortcuts'
  | 'agent-api'
  | 'colophon';

export const HELP_SECTION_IDS: readonly HelpSectionId[] = [
  'walkthrough',
  'overview',
  'bulk-import',
  'editor',
  'imposition',
  'prepress-3d',
  'pdf-print',
  'voice-ai',
  'cloud-snapshots',
  'standalone-mobile',
  'shortcuts',
  'agent-api',
  'colophon',
];

const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  'manuscript',
  'editor',
  'imposition',
  'preview3d',
  'projects',
  'help',
];

const HELP_SECTION_SET = new Set<string>(HELP_SECTION_IDS);
const WORKSPACE_TAB_SET = new Set<string>(WORKSPACE_TABS);

const SAFE_PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isSafeProjectId(raw: string | undefined | null): raw is string {
  return typeof raw === 'string' && SAFE_PROJECT_ID_RE.test(raw);
}

export function isProjectScopedTab(tab: WorkspaceTab): boolean {
  return tab === 'manuscript' || tab === 'editor' || tab === 'imposition' || tab === 'preview3d';
}

export interface ParsedAppHash {
  kind: 'none' | 'start' | 'tab';
  tab?: WorkspaceTab;
  helpSectionId?: HelpSectionId;
  projectId?: string;
  canonicalHash?: string;
}

export function formatTabHash(tab: WorkspaceTab, projectId?: string | null): string {
  if (isProjectScopedTab(tab) && isSafeProjectId(projectId)) {
    return `#${tab}?project=${encodeURIComponent(projectId)}`;
  }
  return `#${tab}`;
}

export function formatHelpSectionHash(sectionId: HelpSectionId): string {
  return `#help-${sectionId}`;
}

export function getHelpSectionDomId(sectionId: HelpSectionId): string {
  return `help-${sectionId}`;
}

/**
 * Parses URL hashes for top-level studio tabs, optional project IDs
 * (`#manuscript?project=<id>`), and deep Help sub-sections.
 * Accepts canonical forms (`#help`, `#help-walkthrough`, `#editor`, `#start`)
 * as well as legacy DOM IDs (`#help-section-walkthrough`).
 * Strictly ignores unknown parameters (e.g. user/email/uid) and preserves
 * project ID case sensitivity.
 */
export function parseAppHash(rawHash: string | undefined | null): ParsedAppHash {
  if (!rawHash) return { kind: 'none' };
  const stripped = rawHash.trim().replace(/^#+\/?/, '');
  if (!stripped) return { kind: 'none' };

  const qIndex = stripped.indexOf('?');
  const rawRoute = qIndex >= 0 ? stripped.slice(0, qIndex) : stripped;
  const rawQuery = qIndex >= 0 ? stripped.slice(qIndex + 1) : '';

  let decodedRoute = rawRoute;
  try {
    decodedRoute = decodeURIComponent(rawRoute);
  } catch {
    decodedRoute = rawRoute;
  }
  const normalized = decodedRoute.trim().toLowerCase();
  if (!normalized) return { kind: 'none' };

  let validatedProjectId: string | undefined;
  if (rawQuery) {
    try {
      const candidate = new URLSearchParams(rawQuery).get('project')?.trim();
      if (isSafeProjectId(candidate)) {
        validatedProjectId = candidate;
      }
    } catch {
      validatedProjectId = undefined;
    }
  }

  if (normalized === 'start' || normalized === 'home') {
    return { kind: 'start', canonicalHash: '#start' };
  }

  if (WORKSPACE_TAB_SET.has(normalized)) {
    const tab = normalized as WorkspaceTab;
    if (isProjectScopedTab(tab) && validatedProjectId) {
      return {
        kind: 'tab',
        tab,
        projectId: validatedProjectId,
        canonicalHash: formatTabHash(tab, validatedProjectId),
      };
    }
    return { kind: 'tab', tab, canonicalHash: formatTabHash(tab) };
  }

  if (normalized.startsWith('help-section-')) {
    const candidate = normalized.slice('help-section-'.length);
    if (HELP_SECTION_SET.has(candidate)) {
      const sectionId = candidate as HelpSectionId;
      return {
        kind: 'tab',
        tab: 'help',
        helpSectionId: sectionId,
        canonicalHash: formatHelpSectionHash(sectionId),
      };
    }
  }

  if (normalized.startsWith('help-')) {
    const candidate = normalized.slice('help-'.length);
    if (HELP_SECTION_SET.has(candidate)) {
      const sectionId = candidate as HelpSectionId;
      return {
        kind: 'tab',
        tab: 'help',
        helpSectionId: sectionId,
        canonicalHash: formatHelpSectionHash(sectionId),
      };
    }
  }

  // Also allow bare known Help section aliases for resilience (e.g. #agent-api, #colophon)
  if (normalized === 'agent-api' || normalized === 'colophon' || normalized === 'shortcuts') {
    const sectionId = normalized as HelpSectionId;
    return {
      kind: 'tab',
      tab: 'help',
      helpSectionId: sectionId,
      canonicalHash: formatHelpSectionHash(sectionId),
    };
  }

  return { kind: 'none' };
}

/**
 * Builds a shareable full URL pointing to the given `#hash`, safely supporting
 * both `http(s)://` origins and local `file://` standalone HTML files.
 */
export function buildDeepLinkUrl(
  hash: string,
  loc?: { origin?: string; pathname?: string; search?: string; href?: string }
): string {
  const safeHash = hash.startsWith('#') ? hash : `#${hash}`;
  if (!loc) return safeHash;

  const href = loc.href || '';
  if (href && (!loc.origin || loc.origin === 'null' || href.startsWith('file:'))) {
    const base = href.split('#')[0];
    return `${base}${safeHash}`;
  }

  const origin = loc.origin && loc.origin !== 'null' ? loc.origin : '';
  const pathname = loc.pathname || '';
  const search = loc.search || '';
  if (!origin && !pathname) return safeHash;
  return `${origin}${pathname}${search}${safeHash}`;
}

export function setUrlHashSilently(hash: string): void {
  if (typeof window === 'undefined') return;
  const safeHash = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === safeHash) return;
  try {
    window.history.replaceState(null, '', safeHash);
  } catch {
    try {
      window.location.hash = safeHash;
    } catch {
      // Ignore in restricted sandboxed viewers
    }
  }
}

/**
 * Navigates to a `#hash` and pushes a browser history entry so Back/Forward
 * moves naturally between manually visited sections.
 * Falls back safely to `replaceState` or direct hash assignment in restricted contexts.
 */
export function pushUrlHash(hash: string): void {
  if (typeof window === 'undefined') return;
  const safeHash = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === safeHash) return;
  try {
    window.history.pushState(null, '', safeHash);
  } catch {
    setUrlHashSilently(safeHash);
  }
}

export async function copyDeepLinkToClipboard(hash: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const url = buildDeepLinkUrl(hash, window.location);

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(url);
      return url;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok ? url : null;
  } catch {
    return null;
  }
}

export function getWorkspaceTabLabel(tab: WorkspaceTab): string {
  switch (tab) {
    case 'manuscript':
      return 'Рукопись';
    case 'editor':
      return 'Редактор';
    case 'imposition':
      return 'Спуск полос';
    case 'preview3d':
      return '3D-буклет';
    case 'projects':
      return 'Проекты';
    case 'help':
      return 'Справка';
  }
}
