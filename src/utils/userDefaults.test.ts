import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureProjectAsUserDefaults,
  countUserDefaultOverrides,
  createEmptyUserDefaults,
  FACTORY_BOOKLET_DEFAULTS,
  FACTORY_DUPLEX_DEFAULTS,
  fromFirestoreUserDefaultsPayload,
  getFactorySettingsForFormat,
  getLocalUserDefaultsKey,
  listUserDefaultOverrides,
  loadLocalUserDefaults,
  pinDuplexSetting,
  pinFormatSetting,
  pinGlobalSetting,
  resetDuplexKeys,
  resetFormatKeys,
  resetGlobalKeys,
  resolveDuplexDefaults,
  resolveInitialSettings,
  sanitizeUserDefaults,
  toFirestoreUserDefaultsPayload,
} from './userDefaults';

test('resolveInitialSettings follows factory -> format recommendation -> user global -> user byFormat', () => {
  let profile = createEmptyUserDefaults();
  profile = pinGlobalSetting(profile, {
    formatId: 'a5-half',
    sheetCount: 12,
    defaultFont: 'Lora',
    paperTint: '#18181B',
    defaultTextColor: '#EAE6DC',
    printerMarginMm: 5,
  });
  profile = pinFormatSetting(profile, 'a5-half', {
    marginTopMm: 19,
    marginInnerMm: 20,
    bleedMm: 4,
    defaultFontSizePt: 9.5,
  });

  // Matching format inherits both global and A6 overrides
  const a6 = resolveInitialSettings(profile, 'a5-half');
  assert.equal(a6.sheetCount, 12);
  assert.equal(a6.defaultFont, 'Lora');
  assert.equal(a6.paperTint, '#18181B');
  assert.equal(a6.defaultTextColor, '#EAE6DC');
  assert.equal(a6.printerMarginMm, 5);
  assert.equal(a6.marginTopMm, 19);
  assert.equal(a6.marginInnerMm, 20);
  assert.equal(a6.bleedMm, 4);
  assert.equal(a6.defaultFontSizePt, 9.5);

  // Tiny format A9 MUST NOT inherit A6 margins (20mm inner would crush a 37mm page!)
  const a9 = resolveInitialSettings(profile, 'a8-half');
  const a9Factory = getFactorySettingsForFormat('a8-half');
  assert.equal(a9.sheetCount, 12); // global still applies
  assert.equal(a9.defaultFont, 'Lora'); // global font still applies
  assert.equal(a9.printerMarginMm, 5); // global printer margin still applies
  assert.equal(a9.sheetWidthMm, a9Factory.sheetWidthMm); // NOT overwritten by A6 dims
  assert.equal(a9.marginTopMm, a9Factory.marginTopMm); // A9 recommended margins preserved
  assert.equal(a9.marginInnerMm, a9Factory.marginInnerMm);
  assert.equal(a9.defaultFontSizePt, a9Factory.defaultFontSizePt);
});

test('sanitizeUserDefaults strips dangerous keys, clamps bounds, and rejects bad colors', () => {
  const dirty = JSON.parse(`{
    "version": 1,
    "__proto__": { "polluted": true },
    "global": {
      "sheetCount": 999,
      "printerMarginMm": -5,
      "paperTint": "javascript:alert(1)",
      "defaultTextColor": "#112233",
      "cutLineStyle": "invalid-style",
      "defaultFont": "  EB Garamond  ",
      "evilField": "nope"
    },
    "byFormat": {
      "a5-half": { "marginTopMm": 120, "bleedMm": -2, "extra": 42 },
      "bad-format": { "marginTopMm": 10 }
    },
    "duplex": {
      "duplexFlip": "diagonal",
      "duplexOffsetXMm": 55,
      "reverseBackOrder": true
    }
  }`);

  const clean = sanitizeUserDefaults(dirty);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(clean.global.sheetCount, 25);
  assert.equal(clean.global.printerMarginMm, 0);
  assert.equal(clean.global.paperTint, undefined);
  assert.equal(clean.global.defaultTextColor, '#112233');
  assert.equal(clean.global.cutLineStyle, undefined);
  assert.equal(clean.global.defaultFont, 'EB Garamond');
  assert.equal((clean.global as Record<string, unknown>).evilField, undefined);

  assert.equal(clean.byFormat['a5-half']?.marginTopMm, 60);
  assert.equal(clean.byFormat['a5-half']?.bleedMm, 0);
  assert.equal((clean.byFormat as Record<string, unknown>)['bad-format'], undefined);

  assert.equal(clean.duplex.duplexFlip, undefined);
  assert.equal(clean.duplex.duplexOffsetXMm, 20);
  assert.equal(clean.duplex.reverseBackOrder, true);
});

test('pin/reset individual and coupled keys updates counts and override list cleanly', () => {
  let profile = createEmptyUserDefaults();
  assert.equal(countUserDefaultOverrides(profile), 0);

  profile = pinGlobalSetting(profile, {
    cutLineStyle: 'dashed',
    cutLineWidthPt: 0.6,
    cutLineGapPt: 2.5,
  });
  profile = pinFormatSetting(profile, 'a4-half', { marginTopMm: 22 });
  profile = pinDuplexSetting(profile, { duplexMethod: 'auto', duplexFlip: 'long-edge' });

  assert.equal(countUserDefaultOverrides(profile), 6);
  const items = listUserDefaultOverrides(profile);
  assert.equal(items.length, 6);
  assert.ok(items.some((i) => i.section === 'format' && i.formatId === 'a4-half'));
  assert.ok(items.some((i) => i.section === 'duplex' && i.duplexKeys?.includes('duplexMethod')));

  profile = resetGlobalKeys(profile, ['cutLineStyle', 'cutLineWidthPt', 'cutLineGapPt']);
  profile = resetFormatKeys(profile, 'a4-half', ['marginTopMm']);
  profile = resetDuplexKeys(profile, ['duplexMethod', 'duplexFlip']);

  assert.equal(countUserDefaultOverrides(profile), 0);
  assert.equal(profile.byFormat['a4-half'], undefined);
  assert.deepEqual(resolveDuplexDefaults(profile), FACTORY_DUPLEX_DEFAULTS);
});

test('captureProjectAsUserDefaults captures current settings without polluting non-custom sheet dims', () => {
  const settings = {
    ...FACTORY_BOOKLET_DEFAULTS,
    formatId: 'a6-half' as const,
    sheetWidthMm: 148,
    sheetHeightMm: 105,
    sheetCount: 6,
    marginTopMm: 8,
    bleedMm: 2,
    defaultFont: 'Literata',
    nupCutMode: 'with-bleed' as const,
    nupGapMm: 2,
  };
  const next = captureProjectAsUserDefaults(createEmptyUserDefaults(), settings, {
    duplexFlip: 'long-edge',
    duplexOffsetXMm: 1.5,
  });

  assert.equal(next.global.formatId, 'a6-half');
  assert.equal(next.global.sheetWidthMm, undefined);
  assert.equal(next.global.sheetHeightMm, undefined);
  assert.equal(next.global.sheetCount, 6);
  assert.equal(next.global.nupCutMode, 'with-bleed');
  assert.equal(next.global.nupGapMm, 2);
  assert.equal(next.byFormat['a6-half']?.marginTopMm, 8);
  assert.equal(next.byFormat['a6-half']?.bleedMm, 2);
  assert.equal(next.duplex.duplexFlip, 'long-edge');
  assert.equal(next.duplex.duplexOffsetXMm, 1.5);
});

test('Firestore payload round-trip preserves valid values and strips empty entries', () => {
  let profile = createEmptyUserDefaults();
  profile = pinGlobalSetting(profile, { defaultFont: 'PT Serif', sheetCount: 8 });
  profile = pinFormatSetting(profile, 'a7-half', { marginOuterMm: 4.5, defaultFontSizePt: 6.5 });
  profile = pinDuplexSetting(profile, { includeFeedMarks: false });

  const payload = toFirestoreUserDefaultsPayload(profile);
  const restored = fromFirestoreUserDefaultsPayload(payload, 123456);

  assert.equal(restored.updatedAtMs, 123456);
  assert.equal(restored.global.defaultFont, 'PT Serif');
  assert.equal(restored.global.sheetCount, 8);
  assert.equal(restored.byFormat['a7-half']?.marginOuterMm, 4.5);
  assert.equal(restored.byFormat['a7-half']?.defaultFontSizePt, 6.5);
  assert.equal(restored.duplex.includeFeedMarks, false);
});

test('local storage keys isolate signed-in users and fall back safely to local', () => {
  assert.equal(getLocalUserDefaultsKey(null), 'strofa_user_defaults_v1:local');
  assert.equal(getLocalUserDefaultsKey('bad/id with spaces'), 'strofa_user_defaults_v1:local');
  assert.equal(getLocalUserDefaultsKey('user_123-abc'), 'strofa_user_defaults_v1:user_123-abc');
});

test('loadLocalUserDefaults ignores factory-identical legacy duplex prefs and migrates only overrides', () => {
  const store = new Map<string, string>();
  const origLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;

  (globalThis as { localStorage?: Storage }).localStorage = mockStorage;
  try {
    store.set('strofa_print_duplex_prefs_v1', JSON.stringify(FACTORY_DUPLEX_DEFAULTS));
    const clean = loadLocalUserDefaults(null);
    assert.equal(countUserDefaultOverrides(clean), 0);

    store.set(
      'strofa_print_duplex_prefs_v1',
      JSON.stringify({ ...FACTORY_DUPLEX_DEFAULTS, duplexMethod: 'auto', duplexOffsetXMm: 1.5 })
    );
    const migrated = loadLocalUserDefaults(null);
    assert.equal(countUserDefaultOverrides(migrated), 2);
    assert.equal(migrated.duplex.duplexMethod, 'auto');
    assert.equal(migrated.duplex.duplexOffsetXMm, 1.5);
    assert.equal(migrated.duplex.duplexFlip, undefined);
  } finally {
    if (origLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = origLocalStorage;
    }
  }
});
