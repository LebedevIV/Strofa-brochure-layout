import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCloudAccessStatus,
  detectEmailDomainTypo,
  findProjectRuleViolation,
  formatCloudSaveError,
  isValidCreatorEmail,
  normalizeCreatorEmail,
  summarizeProjectDocForRuleDebug,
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
    formatCloudSaveError(allowlistedPerm, {
      isAllowlisted: false,
      isAdmin: false,
      loaded: true,
      creationMode: 'allowlist',
      emailVerified: true,
      checkError: true,
      databaseId: 'ai-studio-8a59389e-6cc4-4207-acd0-aa0a297a0ee3',
    }),
    /белым списком.*\[db=…297a0ee3, loaded=true, admin=false, list=false, mode=allowlist, verified=true, checkErr=true\]/
  );

  assert.match(
    formatCloudSaveError(new Error('Failed to get document because the client is offline.')),
    /Нет связи/
  );
  assert.match(formatCloudSaveError(new Error('Quota exceeded.')), /дневной лимит/);
  assert.match(
    formatCloudSaveError(new Error('PROJECT_RULE_VIOLATION: settings.sheetCount (целое 1..25)')),
    /settings\.sheetCount/
  );
});

test('findProjectRuleViolation catches schema mismatches mirroring firestore.rules', () => {
  const validPayload = {
    id: 'chapbook_my8if38f_e0a70836f0cb7779',
    title: 'Тестовый сборник',
    subtitle: 'Подзаголовок',
    author: 'Автор',
    ownerId: 'uid_abc123',
    ownerName: 'Автор',
    shareCode: 'INVITEONLY',
    isShared: false,
    updatedBy: 'uid_abc123',
    createdAt: {},
    updatedAt: {},
    settings: {
      formatId: 'a5-half',
      sheetWidthMm: 210,
      sheetHeightMm: 148,
      sheetCount: 10,
      marginTopMm: 13,
      marginBottomMm: 14,
      marginInnerMm: 13,
      marginOuterMm: 10,
      creepPerSheetMm: 0.2,
      creepMode: 'trim-width',
      bleedMm: 3,
      showCropMarks: true,
      showFoldLine: true,
      showPageNumbers: true,
      cutLineStyle: 'dotted',
      cutLineWidthPt: 0.45,
      cutLineGapPt: 0.9,
      cutLineStyleVersion: 2,
      cutLinesExtendToMargin: true,
      printerMarginMm: 8,
      nupUsePrinterMarginsAsPageMargins: false,
      nupGapMm: 0,
      nupStripMode: true,
      nupLayoutMode: 'strip',
      nupCopies: 2,
      nupAnchor: 'center',
      nupAnchorOffsetXMm: 0,
      nupAnchorOffsetYMm: 0,
      nupCutMode: 'shared-cut',
      nupSharedCutInnerLine: false,
      nupSharedCutOuterBleed: false,
      resizeStrategy: 'reflow',
      headerText: 'Тест',
      footerText: '',
      paperTint: '#FAF7F0',
      defaultFont: 'Cormorant Garamond',
      defaultFontSizePt: 10.5,
      defaultLineHeight: 1.48,
      defaultTextColor: '#1D1B18',
    },
  };

  assert.equal(findProjectRuleViolation(validPayload, 'uid_abc123'), null);
  assert.match(
    findProjectRuleViolation({ ...validPayload, shareCode: 'BAD' }, 'uid_abc123') || '',
    /shareCode/
  );
  assert.match(
    findProjectRuleViolation({ ...validPayload, extraField: 1 }, 'uid_abc123') || '',
    /extraField/
  );
  assert.match(
    findProjectRuleViolation(
      { ...validPayload, settings: { ...validPayload.settings, sheetCount: 10.5 } },
      'uid_abc123'
    ) || '',
    /sheetCount/
  );
  assert.match(
    findProjectRuleViolation(
      { ...validPayload, settings: { ...validPayload.settings, paperTint: 'ivory' } },
      'uid_abc123'
    ) || '',
    /paperTint/
  );

  const summary = summarizeProjectDocForRuleDebug(validPayload, {
    emailVerified: true,
    hasEmail: true,
    provider: 'google.com',
    existing: 'false',
    standalone: true,
    sdkVersion: '13.5.1',
  });
  assert.match(summary, /tv=true;em=true;pr=google\.com;ex=false;sa=true;sdk=13\.5\.1;k=12;sk=39;/);
  assert.match(summary, /sc=10i;ver=2i;cop=2i;/);
  assert.doesNotMatch(summary, /Тестовый сборник|INVITEONLY|uid_abc123/);

  const wrappedErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'create',
      path: 'projects/chapbook_1',
      ruleDebug: summary,
    })
  );
  assert.match(
    formatCloudSaveError(wrappedErr, { isAdmin: true, loaded: true, emailVerified: true }),
    /doc=tv=true;em=true;pr=google\.com;ex=false;sa=true;sdk=13\.5\.1;k=12;sk=39;/
  );
});
