export type CloudCreationMode = 'allowlist' | 'open';

export interface AllowedCreatorEntry {
  email: string;
  enabled: boolean;
  note: string;
  addedBy: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type CloudAccessReason =
  | 'unconfigured'
  | 'signed-out'
  | 'guest'
  | 'loading'
  | 'admin'
  | 'open-mode'
  | 'allowlisted'
  | 'restricted';

export interface CloudAccessStatus {
  loaded: boolean;
  isAdmin: boolean;
  creationMode: CloudCreationMode;
  isAllowlisted: boolean;
  canCreateProjects: boolean;
  reason: CloudAccessReason;
  checkError?: boolean;
}

export const INITIAL_CLOUD_ACCESS_STATUS: CloudAccessStatus = {
  loaded: false,
  isAdmin: false,
  creationMode: 'allowlist',
  isAllowlisted: false,
  canCreateProjects: false,
  reason: 'loading',
};

export function normalizeCreatorEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidCreatorEmail(raw: string): boolean {
  const email = normalizeCreatorEmail(raw);
  if (email.length < 5 || email.length > 160) return false;
  return /^[^/\s@]+@[^/\s@]+\.[^/\s@]+$/.test(email);
}

const COMMON_EMAIL_DOMAIN_TYPOS: Readonly<Record<string, string>> = {
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmail.ru': 'gmail.com',
  'googlemail.co': 'googlemail.com',
  'yandex.r': 'yandex.ru',
  'yandex.con': 'yandex.ru',
  'mail.r': 'mail.ru',
  'bk.r': 'bk.ru',
  'inbox.r': 'inbox.ru',
  'list.r': 'list.ru',
  'outlook.co': 'outlook.com',
  'hotmail.co': 'hotmail.com',
  'icloud.co': 'icloud.com',
  'yahoo.co': 'yahoo.com',
};

/**
 * Returns a suggested corrected email if the domain matches a common typo (e.g. `@gmail.co` → `@gmail.com`).
 */
export function detectEmailDomainTypo(raw: string): string | null {
  const normalized = normalizeCreatorEmail(raw);
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === normalized.length - 1) return null;
  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);
  const suggestedDomain = COMMON_EMAIL_DOMAIN_TYPOS[domain];
  if (!suggestedDomain) return null;
  return `${local}@${suggestedDomain}`;
}

export function computeCloudAccessStatus(input: {
  isCloudConfigured: boolean;
  isSignedIn: boolean;
  isAnonymous: boolean;
  isEmailVerified: boolean;
  loaded: boolean;
  isAdmin: boolean;
  creationMode: CloudCreationMode;
  isAllowlisted: boolean;
  checkError?: boolean;
}): CloudAccessStatus {
  if (!input.isCloudConfigured) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'unconfigured',
    };
  }
  if (!input.isSignedIn) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'signed-out',
    };
  }
  if (input.isAnonymous || !input.isEmailVerified) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: input.creationMode,
      isAllowlisted: false,
      canCreateProjects: false,
      reason: 'guest',
    };
  }
  if (!input.loaded) {
    return { ...INITIAL_CLOUD_ACCESS_STATUS };
  }
  if (input.isAdmin) {
    return {
      loaded: true,
      isAdmin: true,
      creationMode: input.creationMode,
      isAllowlisted: input.isAllowlisted,
      canCreateProjects: true,
      reason: 'admin',
    };
  }
  if (input.creationMode === 'open') {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'open',
      isAllowlisted: input.isAllowlisted,
      canCreateProjects: true,
      reason: 'open-mode',
    };
  }
  if (input.isAllowlisted) {
    return {
      loaded: true,
      isAdmin: false,
      creationMode: 'allowlist',
      isAllowlisted: true,
      canCreateProjects: true,
      reason: 'allowlisted',
    };
  }
  return {
    loaded: true,
    isAdmin: false,
    creationMode: 'allowlist',
    isAllowlisted: false,
    canCreateProjects: false,
    reason: 'restricted',
    ...(input.checkError ? { checkError: true } : {}),
  };
}

/**
 * Formats Firestore errors thrown by handleFirestoreError() into honest, actionable Russian messages
 * without blaming the allowlist when the failure happened on pages/members validation or network.
 */
export function formatCloudSaveError(
  err: unknown,
  options?: { isAllowlisted?: boolean; isAdmin?: boolean }
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return 'Не удалось сохранить проект в облако.';

  let parsedError = raw;
  let parsedPath = '';
  let parsedOp = '';

  if (raw.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(raw) as {
        error?: unknown;
        path?: unknown;
        operationType?: unknown;
      };
      if (typeof obj.error === 'string') parsedError = obj.error;
      if (typeof obj.path === 'string') parsedPath = obj.path;
      if (typeof obj.operationType === 'string') parsedOp = obj.operationType;
    } catch {
      // Fall back to raw error message
    }
  }

  const lower = parsedError.toLowerCase();
  if (lower.includes('quota exceeded')) {
    return 'Превышен дневной лимит запросов к базе Firebase. Повторите позже (сброс в полночь по тихоокеанскому времени).';
  }
  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
    return 'Нет связи с облачной базой Firebase. Изменения сохранены локально — попробуйте снова при подключении.';
  }

  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    if (parsedPath.includes('/pages')) {
      return `Недостаточно прав или ошибка проверки данных страницы (${parsedPath}). Проверьте размер текста/иллюстраций и повторите.`;
    }
    if (parsedPath.includes('/members')) {
      return `Недостаточно прав при записи участника проекта (${parsedPath}). Попробуйте обновить страницу и повторить.`;
    }
    if (options?.isAdmin || options?.isAllowlisted) {
      return `Отказ правил безопасности Firestore при сохранении (${parsedOp || 'write'} ${parsedPath || 'projects'}). Убедитесь, что в базе активны свежие правила и email в белом списке указан с enabled: true.`;
    }
    return 'Недостаточно прав: создание новых проектов ограничено белым списком владельца базы.';
  }

  return parsedError.length > 220 ? `${parsedError.slice(0, 220)}…` : parsedError;
}
