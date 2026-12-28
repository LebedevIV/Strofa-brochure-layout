import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCloudAccessStatus,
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
