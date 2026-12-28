export interface FirebaseEnvLike {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_MEASUREMENT_ID?: string;
  VITE_FIREBASE_FIRESTORE_DATABASE_ID?: string;
}

export interface FirebaseFileConfigLike {
  apiKey?: unknown;
  authDomain?: unknown;
  projectId?: unknown;
  storageBucket?: unknown;
  messagingSenderId?: unknown;
  appId?: unknown;
  measurementId?: unknown;
  firestoreDatabaseId?: unknown;
}

export interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
  source: 'env' | 'file';
}

export function isPlaceholderFirebaseValue(raw: unknown): boolean {
  if (typeof raw !== 'string') return true;
  const value = raw.trim();
  if (!value) return true;
  if (/^[-–—_.]+$/.test(value)) return true;
  if (/^(none|null|undefined|n\/a|na|tbd|нет)$/i.test(value)) return true;
  if (value.startsWith('<') && value.endsWith('>')) return true;
  if (/^(YOUR_|MY_|REPLACE_|TODO_|PLACEHOLDER_)/i.test(value)) return true;
  if (value.includes('your-project') || value.includes('YOUR_PROJECT')) return true;
  if (value.includes('example.com')) return true;
  return false;
}

function cleanOptionalString(raw: unknown): string | undefined {
  if (isPlaceholderFirebaseValue(raw)) return undefined;
  return String(raw).trim();
}

function buildConfig(
  raw: {
    apiKey?: unknown;
    authDomain?: unknown;
    projectId?: unknown;
    storageBucket?: unknown;
    messagingSenderId?: unknown;
    appId?: unknown;
    measurementId?: unknown;
    firestoreDatabaseId?: unknown;
  },
  source: 'env' | 'file'
): ResolvedFirebaseConfig | null {
  const apiKey = cleanOptionalString(raw.apiKey);
  const projectId = cleanOptionalString(raw.projectId);
  if (!apiKey || !projectId) return null;

  const authDomain = cleanOptionalString(raw.authDomain) ?? `${projectId}.firebaseapp.com`;
  const config: ResolvedFirebaseConfig = {
    apiKey,
    authDomain,
    projectId,
    source,
  };

  const storageBucket = cleanOptionalString(raw.storageBucket);
  if (storageBucket) config.storageBucket = storageBucket;

  const messagingSenderId = cleanOptionalString(raw.messagingSenderId);
  if (messagingSenderId) config.messagingSenderId = messagingSenderId;

  const appId = cleanOptionalString(raw.appId);
  if (appId) config.appId = appId;

  const measurementId = cleanOptionalString(raw.measurementId);
  if (measurementId && /^G-[A-Z0-9]+$/i.test(measurementId)) {
    config.measurementId = measurementId;
  }

  const firestoreDatabaseId = cleanOptionalString(raw.firestoreDatabaseId);
  if (firestoreDatabaseId && firestoreDatabaseId !== '(default)') {
    config.firestoreDatabaseId = firestoreDatabaseId;
  }

  return config;
}

/**
 * Resolves Firebase Web SDK config in priority order:
 * 1. Vite environment variables (`VITE_FIREBASE_*`) — for forks, GitHub Actions, Cloudflare, Vercel, local `.env`.
 * 2. Bundled `firebase-applet-config.json` — keeps the original AI Studio setup working untouched.
 * 3. `null` — clean local-only mode (IndexedDB + offline HTML/PDF/DOCX exports, zero network errors).
 */
export function resolveFirebaseConfig(
  env: FirebaseEnvLike | null | undefined,
  fallbackFile: FirebaseFileConfigLike | null | undefined
): ResolvedFirebaseConfig | null {
  if (env && typeof env === 'object') {
    const fromEnv = buildConfig(
      {
        apiKey: env.VITE_FIREBASE_API_KEY,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
        appId: env.VITE_FIREBASE_APP_ID,
        measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
        firestoreDatabaseId: env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
      },
      'env'
    );
    if (fromEnv) return fromEnv;
  }

  if (fallbackFile && typeof fallbackFile === 'object') {
    const fromFile = buildConfig(fallbackFile, 'file');
    if (fromFile) return fromFile;
  }

  return null;
}

/**
 * Extracts standard Firebase Web App options (excluding Strofa metadata fields).
 */
export function toFirebaseAppOptions(config: ResolvedFirebaseConfig): {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
} {
  const options: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    messagingSenderId?: string;
    appId?: string;
    measurementId?: string;
  } = {
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
  };
  if (config.storageBucket) options.storageBucket = config.storageBucket;
  if (config.messagingSenderId) options.messagingSenderId = config.messagingSenderId;
  if (config.appId) options.appId = config.appId;
  if (config.measurementId) options.measurementId = config.measurementId;
  return options;
}
