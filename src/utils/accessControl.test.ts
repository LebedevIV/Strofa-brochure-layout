import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCloudAccessStatus,
  detectEmailDomainTypo,
  formatCloudSaveError,
  isValidCreatorEmail,
  normalizeCreatorEmail,
} from './accessControl.ts';

test('normalizeCreatorEmail and isValidCreatorEmail enforce clean lowercased email keys', () => {
  assert.equal(normalizeCreatorEmail('  Author@Example.Org '), 'author@example.org');
  assert.equal(isValidCreatorEmail('Author@Example.Org'), true);
  assert.equal(isValidCreatorEmail('bad/email@example.org'), false);
  assert.equal(isValidCreatorEmail('not-an-email'), false);
  assert.equal(isValidCreatorEmail('a@b'), false);
  assert.equal(isValidCreatorEmail('user @example.com'), false);
  assert.equal(
    detectEmailDomainTypo('lebedev.igor.viktorovich@gmail.co'),
    'lebedev.igor.viktorovich@gmail.com'
  );
  assert.equal(detectEmailDomainTypo('author@yandex.r'), 'author@yandex.ru');
  assert.equal(detectEmailDomainTypo('author@gmail.com'), null);
});

test('computeCloudAccessStatus enforces fail-closed allowlist default', () => {
  const restricted = computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin: false,
    creationMode: 'allowlist',
    isAllowlisted: false,
  });
  assert.equal(restricted.canCreateProjects, false);
  assert.equal(restricted.isAdmin, false);
  assert.equal(restricted.reason, 'restricted');
  assert.equal(restricted.checkError, undefined);

  const errored = computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin: false,
    creationMode: 'allowlist',
    isAllowlisted: false,
    checkError: true,
  });
  assert.equal(errored.checkError, true);
});

test('computeCloudAccessStatus grants creation to admins, open mode, and allowlisted verified users', () => {
  const admin = computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin: true,
    creationMode: 'allowlist',
    isAllowlisted: false,
  });
  assert.equal(admin.canCreateProjects, true);
  assert.equal(admin.isAdmin, true);
  assert.equal(admin.reason, 'admin');

  const openUser = computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin: false,
    creationMode: 'open',
    isAllowlisted: false,
  });
  assert.equal(openUser.canCreateProjects, true);
  assert.equal(openUser.reason, 'open-mode');

  const allowedUser = computeCloudAccessStatus({
    isCloudConfigured: true,
    isSignedIn: true,
    isAnonymous: false,
    isEmailVerified: true,
    loaded: true,
    isAdmin: false,
    creationMode: 'allowlist',
    isAllowlisted: true,
  });
  assert.equal(allowedUser.canCreateProjects, true);
  assert.equal(allowedUser.reason, 'allowlisted');
});

test('computeCloudAccessStatus denies anonymous/unverified/unconfigured callers', () => {
  assert.equal(
    computeCloudAccessStatus({
      isCloudConfigured: false,
      isSignedIn: true,
      isAnonymous: false,
      isEmailVerified: true,
      loaded: true,
      isAdmin: true,
      creationMode: 'open',
      isAllowlisted: true,
    }).reason,
    'unconfigured'
  );

  assert.equal(
    computeCloudAccessStatus({
      isCloudConfigured: true,
      isSignedIn: true,
      isAnonymous: true,
      isEmailVerified: false,
      loaded: true,
      isAdmin: false,
      creationMode: 'open',
      isAllowlisted: false,
    }).canCreateProjects,
    false
  );
});

test('formatCloudSaveError distinguishes whitelist, page validation, allowlisted rule denials, and network', () => {
  const pagePerm = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'projects/chapbook_1/pages',
    })
  );
  assert.match(formatCloudSaveError(pagePerm), /ошибка проверки данных страницы/);

  const allowlistedPerm = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'create',
      path: 'projects/chapbook_1',
    })
  );
  assert.match(
    formatCloudSaveError(allowlistedPerm, { isAllowlisted: true }),
    /enabled: true/
  );
  assert.match(
    formatCloudSaveError(allowlistedPerm, { isAllowlisted: false }),
    /белым списком/
  );

  assert.match(
    formatCloudSaveError(new Error('Failed to get document because the client is offline.')),
    /Нет связи/
  );
  assert.match(formatCloudSaveError(new Error('Quota exceeded.')), /дневной лимит/);
});
