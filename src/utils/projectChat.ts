import type { CollaboratorRole } from '../types/chapbook';
import { ROLE_LABELS_RU } from './collabRoles';

export type ChatAuthorRole = CollaboratorRole | 'admin';

export interface ProjectChatMessage {
  id: string;
  authorUid: string;
  authorName: string;
  authorRole: ChatAuthorRole;
  isAdminAuthor: boolean;
  authorColor: string;
  text: string;
  pageRef?: number;
  recipientUids?: string[];
  createdAtMs: number;
}

export const MAX_CHAT_MESSAGE_LENGTH = 2000;
export const MAX_CHAT_HISTORY = 60;
export const MAX_CHAT_AUTHOR_NAME_LENGTH = 80;
export const MAX_CHAT_RECIPIENTS = 20;

const SAFE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function sanitizeRecipientUids(raw: unknown, excludeUid?: string | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const uid = item.trim();
    if (!SAFE_UID_RE.test(uid)) continue;
    if (excludeUid && uid === excludeUid) continue;
    if (seen.has(uid)) continue;
    seen.add(uid);
    out.push(uid);
    if (out.length >= MAX_CHAT_RECIPIENTS) break;
  }
  return out;
}

export function isMessageAddressedToUser(
  msg: Pick<ProjectChatMessage, 'recipientUids'>,
  uid: string | null | undefined
): boolean {
  if (!uid || !msg.recipientUids || msg.recipientUids.length === 0) return false;
  return msg.recipientUids.includes(uid);
}

export function formatRecipientNames(
  recipientUids: string[] | undefined,
  participants: ReadonlyArray<{ uid: string; displayName: string }>,
  currentUid?: string | null
): string[] {
  if (!recipientUids || recipientUids.length === 0) return [];
  const map = new Map<string, string>();
  for (const p of participants) {
    map.set(p.uid, p.displayName.trim() || 'Участник');
  }
  return recipientUids.map((uid) => {
    if (currentUid && uid === currentUid) return 'Вы';
    return map.get(uid) || 'Участник';
  });
}

export function sanitizeChatMessageText(raw: string): string {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, MAX_CHAT_MESSAGE_LENGTH);
}

export function validateChatDraft(raw: string): { ok: true; text: string } | { ok: false; error: string } {
  const normalized = String(raw || '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { ok: false, error: 'Введите текст сообщения.' };
  }
  if (normalized.length > MAX_CHAT_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `Сообщение длиннее ${MAX_CHAT_MESSAGE_LENGTH} символов.`,
    };
  }
  return { ok: true, text: normalized };
}

export function normalizeChatPageRef(raw: unknown, maxPages = 100): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const rounded = Math.round(raw);
  if (rounded < 1 || rounded > Math.min(100, Math.max(1, maxPages))) return undefined;
  return rounded;
}

export function formatChatRoleLabel(role: ChatAuthorRole, isAdminAuthor?: boolean): string {
  if (isAdminAuthor || role === 'admin') return 'Администратор';
  return ROLE_LABELS_RU[role] || 'Участник';
}

export function sortChatMessagesChronological(
  messages: ProjectChatMessage[]
): ProjectChatMessage[] {
  return [...messages].sort((a, b) => {
    if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
    return a.id.localeCompare(b.id);
  });
}

export function generateChatMessageId(): string {
  const ts = Date.now().toString(36);
  const bytes = new Uint8Array(6);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Криптографический генератор случайных чисел недоступен.');
  }
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `msg_${ts}_${suffix}`;
}

export function canDeleteChatMessage(
  msg: Pick<ProjectChatMessage, 'authorUid'>,
  viewer: { uid: string | null; isOwner: boolean; isAdmin: boolean }
): boolean {
  if (!viewer.uid) return false;
  return msg.authorUid === viewer.uid || viewer.isOwner || viewer.isAdmin;
}

export function formatChatTimestamp(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
