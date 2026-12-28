import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPlaceholderFirebaseValue,
  resolveFirebaseConfig,
  toFirebaseAppOptions,
} from './firebaseConfig.ts';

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
