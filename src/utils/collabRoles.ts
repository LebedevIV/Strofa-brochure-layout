export type CollaboratorRole = 'owner' | 'typesetter' | 'editor' | 'viewer';
export type ShareableRole = 'typesetter' | 'editor' | 'viewer';
export type InviteKind = 'link' | 'code';

export interface ProjectInvite {
  key: string;
  kind: InviteKind;
  role: ShareableRole;
  label: string;
  enabled: boolean;
  allowAnonymous?: boolean; // true = guests may redeem via Firebase Anonymous Auth (no Google account)
  maxUses: number; // 0 = unlimited, 1..50 = bounded
  usedCount: number;
  expiresAtMs: number | null; // null = never expires
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface InvitePreview {
  projectId: string;
  key: string;
  kind: InviteKind;
  role: ShareableRole;
  label: string;
  enabled: boolean;
  allowAnonymous: boolean;
  maxUses: number;
  usedCount: number;
  expiresAtMs: number | null;
}

export interface PublishedSharedViewSummary {
  shareKey: string;
  projectId: string;
  ownerId: string;
  title: string;
  author: string;
  pageCount: number;
  publishedAtMs: number;
  updatedAtMs: number;
}

export const SHAREABLE_ROLES: readonly ShareableRole[] = ['viewer', 'editor', 'typesetter'];

export const ROLE_LABELS_RU: Record<CollaboratorRole, string> = {
  owner: 'Владелец',
  typesetter: 'Верстальщик',
  editor: 'Редактор',
  viewer: 'Читатель',
};

export const ROLE_SHORT_DESCRIPTIONS_RU: Record<ShareableRole, string> = {
  viewer: 'Только просмотр, 3D-предпросмотр, спуск полос и экспорт PDF/DOCX/HTML.',
  editor: 'Правка текстов страниц (заголовок, эпиграф, стихи, сноска) без смены формата и вёрстки.',
  typesetter: 'Полная работа с текстом, оформлением страниц, форматом, полями и линиями реза.',
};

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (unbiased & readable)

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  throw new Error('Криптографический генератор случайных чисел недоступен в этой среде.');
}

function randomBase32(length: number): string {
  const bytes = getRandomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += INVITE_ALPHABET[bytes[i] & 0x1f];
  }
  return out;
}

/** 26 chars × 5 bits = 130 bits of CSPRNG entropy for share links and QR codes. */
export function generateInviteLinkKey(): string {
  return randomBase32(26);
}

/** 10 chars × 5 bits = 50 bits of CSPRNG entropy for short one-time manual codes. */
export function generateManualOneTimeCode(): string {
  return randomBase32(10);
}

/** Removes spaces, hyphens, and uppercases manual keys/codes. */
export function normalizeInviteKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-_]+/g, '');
}

/** Formats a 10-char manual code as XXXXX-XXXXX for human readability. */
export function formatManualCode(raw: string): string {
  const clean = normalizeInviteKey(raw);
  if (clean.length === 10) {
    return `${clean.slice(0, 5)}-${clean.slice(5)}`;
  }
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

export function isValidInviteKeyFormat(raw: string): boolean {
  const clean = normalizeInviteKey(raw);
  return /^[A-Z0-9]{8,40}$/.test(clean);
}

export function isValidShareableRole(role: unknown): role is ShareableRole {
  return role === 'viewer' || role === 'editor' || role === 'typesetter';
}

export function isValidCollaboratorRole(role: unknown): role is CollaboratorRole {
  return role === 'owner' || isValidShareableRole(role);
}

export function roleRank(role: CollaboratorRole): number {
  switch (role) {
    case 'viewer':
      return 0;
    case 'editor':
      return 1;
    case 'typesetter':
      return 2;
    case 'owner':
      return 3;
  }
}

export function canEditPageText(role: CollaboratorRole): boolean {
  return role === 'owner' || role === 'typesetter' || role === 'editor';
}

export function canEditPageDesign(role: CollaboratorRole): boolean {
  return role === 'owner' || role === 'typesetter';
}

export function canEditLayoutSettings(role: CollaboratorRole): boolean {
  return role === 'owner' || role === 'typesetter';
}

export function canManageProjectSharing(role: CollaboratorRole): boolean {
  return role === 'owner';
}

export function isInviteActive(
  invite: Pick<ProjectInvite, 'enabled' | 'maxUses' | 'usedCount' | 'expiresAtMs'>,
  nowMs: number = Date.now()
): { active: boolean; reason?: 'disabled' | 'expired' | 'exhausted' } {
  if (!invite.enabled) return { active: false, reason: 'disabled' };
  if (invite.expiresAtMs !== null && nowMs >= invite.expiresAtMs) {
    return { active: false, reason: 'expired' };
  }
  if (invite.maxUses > 0 && invite.usedCount >= invite.maxUses) {
    return { active: false, reason: 'exhausted' };
  }
  return { active: true };
}

/**
 * Builds a fragment-based invite hash (`#join?project=<id>&key=<secret>`).
 * Using `#fragment` ensures the secret key is NEVER sent in HTTP requests,
 * proxy logs, or `Referer` headers.
 */
export function buildInviteFragmentHash(projectId: string, inviteKey: string): string {
  const cleanId = encodeURIComponent(projectId.trim());
  const cleanKey = encodeURIComponent(normalizeInviteKey(inviteKey));
  return `#join?project=${cleanId}&key=${cleanKey}`;
}

export function buildInviteUrl(
  projectId: string,
  inviteKey: string,
  loc?: { origin?: string; pathname?: string }
): string {
  const hash = buildInviteFragmentHash(projectId, inviteKey);
  if (!loc || !loc.origin || loc.origin === 'null') return hash;
  return `${loc.origin}${loc.pathname || '/'}${hash}`;
}

/** 26 chars × 5 bits = 130 bits of CSPRNG entropy for unauthenticated read-only snapshot URLs. */
export function generatePublicViewKey(): string {
  return randomBase32(26);
}

/**
 * Builds a fragment-based public read-only snapshot hash (`#view?key=<secret>`).
 * Using `#fragment` keeps the snapshot key out of HTTP requests and Referer headers.
 */
export function buildPublicViewFragmentHash(shareKey: string): string {
  return `#view?key=${encodeURIComponent(normalizeInviteKey(shareKey))}`;
}

export function buildPublicViewUrl(
  shareKey: string,
  loc?: { origin?: string; pathname?: string }
): string {
  const hash = buildPublicViewFragmentHash(shareKey);
  if (!loc || !loc.origin || loc.origin === 'null') return hash;
  return `${loc.origin}${loc.pathname || '/'}${hash}`;
}

export function parsePublicViewFromHash(rawHash: string | null | undefined): string {
  if (!rawHash) return '';
  const match = rawHash.trim().match(/^#\/?view\?(.*)$/i);
  if (!match) return '';
  const sp = new URLSearchParams(match[1]);
  const key = normalizeInviteKey(sp.get('key') || '');
  return /^[A-Z0-9]{22,40}$/.test(key) ? key : '';
}

export interface ParsedInviteParams {
  projectId: string;
  key: string;
  source: 'hash' | 'search' | 'none';
}

/**
 * Parses an invite from either the preferred `#join?project=...&key=...` fragment
 * or a pasted full URL string or legacy `?project=...&code=...` search query.
 */
export function parseInviteFromHashOrSearch(
  rawHash: string | null | undefined,
  rawSearch?: string | null | undefined
): ParsedInviteParams {
  if (rawHash) {
    const trimmed = rawHash.trim();
    const match = trimmed.match(/^#\/?join\?(.*)$/i);
    if (match) {
      const sp = new URLSearchParams(match[1]);
      const projectId = (sp.get('project') || '').trim();
      const key = normalizeInviteKey(sp.get('key') || sp.get('code') || '');
      if (projectId && key) {
        return { projectId, key, source: 'hash' };
      }
    }
  }

  if (rawSearch) {
    const sp = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
    const projectId = (sp.get('project') || '').trim();
    const key = normalizeInviteKey(sp.get('key') || sp.get('code') || '');
    if (projectId) {
      return { projectId, key, source: 'search' };
    }
  }

  return { projectId: '', key: '', source: 'none' };
}

/** Allows users to paste either a full invite URL, a `#join?...` fragment, or raw ID. */
export function parseInviteFromUserInput(input: string): ParsedInviteParams | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const hashIdx = trimmed.indexOf('#');
  if (hashIdx >= 0) {
    const parsed = parseInviteFromHashOrSearch(trimmed.slice(hashIdx));
    if (parsed.projectId && parsed.key) return parsed;
  }

  const queryIdx = trimmed.indexOf('?');
  if (queryIdx >= 0) {
    const parsed = parseInviteFromHashOrSearch('', trimmed.slice(queryIdx));
    if (parsed.projectId && parsed.key) return parsed;
  }

  return null;
}

export function clearInviteSecretFromUrl(): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const hasHashInvite = /^#\/?join\?/i.test(hash);
  const sp = new URLSearchParams(search);
  const hasSearchInvite = sp.has('project') || sp.has('code') || sp.has('key');
  if (!hasHashInvite && !hasSearchInvite) return;

  sp.delete('project');
  sp.delete('code');
  sp.delete('key');
  const nextSearch = sp.toString() ? `?${sp.toString()}` : '';
  const nextHash = hasHashInvite ? '#projects' : hash;
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${nextSearch}${nextHash}`);
  } catch {
    // Ignore in restricted sandboxed viewers
  }
}

export type InviteTtlPreset = '1h' | '24h' | '7d' | '30d' | 'never';

export function computeExpiresAtMs(preset: InviteTtlPreset, nowMs: number = Date.now()): number | null {
  switch (preset) {
    case '1h':
      return nowMs + 60 * 60 * 1000;
    case '24h':
      return nowMs + 24 * 60 * 60 * 1000;
    case '7d':
      return nowMs + 7 * 24 * 60 * 60 * 1000;
    case '30d':
      return nowMs + 30 * 24 * 60 * 60 * 1000;
    case 'never':
      return null;
  }
}

export function getProjectCreatorName(
  ownerName?: string | null,
  ownerMemberName?: string | null
): string {
  const primary = String(ownerName || '').trim();
  if (primary) return primary;
  const fallback = String(ownerMemberName || '').trim();
  return fallback;
}

export function formatProjectTitleWithCreator(
  title: string,
  ownerName?: string | null
): string {
  const cleanTitle = String(title || '').trim();
  const cleanOwner = String(ownerName || '').trim();
  if (!cleanOwner) return cleanTitle;
  if (!cleanTitle) return `(${cleanOwner})`;
  return `${cleanTitle} (${cleanOwner})`;
}

const ROLE_SUMMARY_ORDER: readonly CollaboratorRole[] = ['owner', 'typesetter', 'editor', 'viewer'];

export function summarizeCollaboratorRoles(
  roles: CollaboratorRole[]
): Array<{ role: CollaboratorRole; label: string; count: number }> {
  const counts: Record<CollaboratorRole, number> = {
    owner: 0,
    typesetter: 0,
    editor: 0,
    viewer: 0,
  };
  for (const r of roles) {
    if (isValidCollaboratorRole(r)) {
      counts[r] += 1;
    }
  }
  return ROLE_SUMMARY_ORDER.filter((role) => counts[role] > 0).map((role) => ({
    role,
    label: ROLE_LABELS_RU[role],
    count: counts[role],
  }));
}
