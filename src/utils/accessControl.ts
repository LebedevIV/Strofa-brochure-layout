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

export function computeCloudAccessStatus(input: {
  isCloudConfigured: boolean;
  isSignedIn: boolean;
  isAnonymous: boolean;
  isEmailVerified: boolean;
  loaded: boolean;
  isAdmin: boolean;
  creationMode: CloudCreationMode;
  isAllowlisted: boolean;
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
  };
}
