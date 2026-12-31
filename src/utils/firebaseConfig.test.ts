import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BYO_FIREBASE_STORAGE_KEY,
  clearCustomFirebaseConfig,
  isPlaceholderFirebaseValue,
  loadCustomFirebaseConfig,
  parseFirebaseConfigInput,
  resolveFirebaseConfig,
  saveCustomFirebaseConfig,
  toFirebaseAppOptions,
  type StorageLike,
} from './firebaseConfig.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('isPlaceholderFirebaseValue detects empty and template placeholders', () => {
  assert.equal(isPlaceholderFirebaseValue(''), true);
  assert.equal(isPlaceholderFirebaseValue('   '), true);
  assert.equal(isPlaceholderFirebaseValue(null), true);
  assert.equal(isPlaceholderFirebaseValue('YOUR_API_KEY'), true);
  assert.equal(isPlaceholderFirebaseValue('MY_PROJECT_ID'), true);
  assert.equal(isPlaceholderFirebaseValue('<project-id>'), true);
  assert.equal(isPlaceholderFirebaseValue('your-project.firebaseapp.com'), true);
  assert.equal(isPlaceholderFirebaseValue('-'), true);
  assert.equal(isPlaceholderFirebaseValue('—'), true);
  assert.equal(isPlaceholderFirebaseValue('none'), true);
  assert.equal(isPlaceholderFirebaseValue('n/a'), true);
  assert.equal(isPlaceholderFirebaseValue('demo-app-12345'), false);
});

test('resolveFirebaseConfig ignores dash/invalid optional measurementId and keeps valid GA4 id', () => {
  const withDash = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'env-test-key',
      VITE_FIREBASE_PROJECT_ID: 'fork-project',
      VITE_FIREBASE_MEASUREMENT_ID: '-',
    },
    null
  );
  assert.ok(withDash);
  assert.equal(withDash.measurementId, undefined);

  const withValid = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'env-test-key',
      VITE_FIREBASE_PROJECT_ID: 'fork-project',
      VITE_FIREBASE_MEASUREMENT_ID: 'G-AB12CD34EF',
    },
    null
  );
  assert.ok(withValid);
  assert.equal(withValid.measurementId, 'G-AB12CD34EF');
});

test('resolveFirebaseConfig prefers custom BYO config over env vars and fallback file', () => {
  const resolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'env-test-key-12345',
      VITE_FIREBASE_PROJECT_ID: 'env-project',
    },
    {
      apiKey: 'file-test-key-12345',
      projectId: 'orig-project',
    },
    {
      apiKey: 'AIzaSyCustomKey123456',
      projectId: 'user-own-db',
      firestoreDatabaseId: 'my-named-db',
    }
  );

  assert.ok(resolved);
  assert.equal(resolved.source, 'custom');
  assert.equal(resolved.projectId, 'user-own-db');
  assert.equal(resolved.authDomain, 'user-own-db.firebaseapp.com');
  assert.equal(resolved.firestoreDatabaseId, 'my-named-db');
});

test('resolveFirebaseConfig prefers VITE_FIREBASE_* env vars over fallback file', () => {
  const resolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'env-test-key',
      VITE_FIREBASE_PROJECT_ID: 'fork-project',
      VITE_FIREBASE_FIRESTORE_DATABASE_ID: '(default)',
    },
    {
      apiKey: 'file-test-key',
      projectId: 'orig-project',
      authDomain: 'orig-project.firebaseapp.com',
      firestoreDatabaseId: 'custom-db',
    }
  );

  assert.ok(resolved);
  assert.equal(resolved.source, 'env');
  assert.equal(resolved.apiKey, 'env-test-key');
  assert.equal(resolved.projectId, 'fork-project');
  assert.equal(resolved.authDomain, 'fork-project.firebaseapp.com');
  assert.equal(resolved.firestoreDatabaseId, undefined);
});

test('resolveFirebaseConfig falls back to bundled file when env vars are missing or placeholders', () => {
  const resolved = resolveFirebaseConfig(
    {
      VITE_FIREBASE_API_KEY: 'YOUR_FIREBASE_API_KEY',
      VITE_FIREBASE_PROJECT_ID: '',
    },
    {
      apiKey: 'file-test-key',
      authDomain: 'orig-project.firebaseapp.com',
      projectId: 'orig-project',
      firestoreDatabaseId: 'ai-studio-db',
      appId: '1:123:web:abc',
    }
  );

  assert.ok(resolved);
  assert.equal(resolved.source, 'file');
  assert.equal(resolved.projectId, 'orig-project');
  assert.equal(resolved.firestoreDatabaseId, 'ai-studio-db');
  assert.equal(resolved.appId, '1:123:web:abc');

  const appOpts = toFirebaseAppOptions(resolved);
  assert.equal('source' in appOpts, false);
  assert.equal('firestoreDatabaseId' in appOpts, false);
  assert.equal(appOpts.authDomain, 'orig-project.firebaseapp.com');
});

test('resolveFirebaseConfig returns null for local-only mode when neither source is valid', () => {
  assert.equal(resolveFirebaseConfig(undefined, undefined), null);
  assert.equal(
    resolveFirebaseConfig(
      { VITE_FIREBASE_API_KEY: '', VITE_FIREBASE_PROJECT_ID: '' },
      { apiKey: 'YOUR_API_KEY', projectId: 'YOUR_PROJECT_ID' }
    ),
    null
  );
  assert.equal(
    resolveFirebaseConfig(
      { VITE_FIREBASE_API_KEY: 'only-key' },
      null
    ),
    null
  );
});

test('parseFirebaseConfigInput accepts strict JSON and JS snippet from Firebase Console', () => {
  const jsSnippet = `
    // Your web app's Firebase configuration
    const firebaseConfig = {
      apiKey: "AIzaSyExampleKey_1234567890",
      authDomain: "https://my-poetry-app.firebaseapp.com/",
      projectId: "my-poetry-app",
      storageBucket: 'my-poetry-app.firebasestorage.app',
      messagingSenderId: "123456789012",
      appId: "1:123456789012:web:abcdef123456",
      measurementId: "-",
    };
  `;
  const parsed = parseFirebaseConfigInput(jsSnippet, 'poetry-db-1');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.config.apiKey, 'AIzaSyExampleKey_1234567890');
    assert.equal(parsed.config.authDomain, 'my-poetry-app.firebaseapp.com');
    assert.equal(parsed.config.projectId, 'my-poetry-app');
    assert.equal(parsed.config.storageBucket, 'my-poetry-app.firebasestorage.app');
    assert.equal(parsed.config.messagingSenderId, '123456789012');
    assert.equal(parsed.config.appId, '1:123456789012:web:abcdef123456');
    assert.equal(parsed.config.measurementId, undefined);
    assert.equal(parsed.config.firestoreDatabaseId, 'poetry-db-1');
  }

  const defaultDb = parseFirebaseConfigInput(
    JSON.stringify({ apiKey: 'AIzaSyValidKey123456', projectId: 'poetry-app', firestoreDatabaseId: '(default)' })
  );
  assert.equal(defaultDb.ok, true);
  if (defaultDb.ok) {
    assert.equal(defaultDb.config.firestoreDatabaseId, undefined);
  }
});

test('parseFirebaseConfigInput rejects prototype pollution, placeholders, and malformed fields', () => {
  const polluted = parseFirebaseConfigInput(
    '{"apiKey":"AIzaSyValidKey123456","projectId":"my-app","__proto__":{"polluted":true}}'
  );
  assert.equal(polluted.ok, false);

  const placeholder = parseFirebaseConfigInput(
    '{"apiKey":"YOUR_API_KEY","projectId":"my-app"}'
  );
  assert.equal(placeholder.ok, false);

  const badDomain = parseFirebaseConfigInput(
    '{"apiKey":"AIzaSyValidKey123456","projectId":"my-app","authDomain":"javascript:alert(1)"}'
  );
  assert.equal(badDomain.ok, false);

  const badDb = parseFirebaseConfigInput(
    '{"apiKey":"AIzaSyValidKey123456","projectId":"my-app","firestoreDatabaseId":"../evil"}'
  );
  assert.equal(badDb.ok, false);

  const badAppId = parseFirebaseConfigInput(
    '{"apiKey":"AIzaSyValidKey123456","projectId":"my-app","appId":"not-an-app-id"}'
  );
  assert.equal(badAppId.ok, false);
});

test('BYO-Firebase localStorage helpers save, load, and clear cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(loadCustomFirebaseConfig(storage), null);

  const saved = saveCustomFirebaseConfig(
    {
      apiKey: 'AIzaSyStoredKey123456',
      authDomain: 'stored-app.firebaseapp.com',
      projectId: 'stored-app',
      firestoreDatabaseId: 'custom-store',
    },
    storage
  );
  assert.equal(saved, true);

  const loaded = loadCustomFirebaseConfig(storage);
  assert.ok(loaded);
  assert.equal(loaded.projectId, 'stored-app');
  assert.equal(loaded.firestoreDatabaseId, 'custom-store');

  // Corrupt storage entry safely returns null
  storage.setItem(BYO_FIREBASE_STORAGE_KEY, '{invalid');
  assert.equal(loadCustomFirebaseConfig(storage), null);

  assert.equal(saveCustomFirebaseConfig({ apiKey: 'AIzaSyStoredKey123456', authDomain: 'stored-app.firebaseapp.com', projectId: 'stored-app' }, storage), true);
  assert.equal(clearCustomFirebaseConfig(storage), true);
  assert.equal(loadCustomFirebaseConfig(storage), null);
});
