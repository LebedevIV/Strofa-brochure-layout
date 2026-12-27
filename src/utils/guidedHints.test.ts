import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeManuscriptHints,
  getDuplexPrintHintTargets,
  getEdgeAsCutHintTarget,
  getStartScreenHintTargets,
  GUIDED_HINTS_STORAGE_KEY,
  isPublicSnapshotStale,
  loadGuidedHintsEnabled,
  PUBLIC_SNAPSHOT_STALE_TOLERANCE_MS,
  saveGuidedHintsEnabled,
  shouldHighlightPostApplyTab,
} from './guidedHints';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test('guided hints preference defaults to enabled and persists toggle', () => {
  const storage = createMemoryStorage();
  assert.equal(loadGuidedHintsEnabled(storage), true);

  saveGuidedHintsEnabled(false, storage);
  assert.equal(storage.getItem(GUIDED_HINTS_STORAGE_KEY), '0');
  assert.equal(loadGuidedHintsEnabled(storage), false);

  saveGuidedHintsEnabled(true, storage);
  assert.equal(storage.getItem(GUIDED_HINTS_STORAGE_KEY), '1');
  assert.equal(loadGuidedHintsEnabled(storage), true);
});

test('computeManuscriptHints transitions empty -> needs-split -> ready-to-apply -> applied', () => {
  // Disabled returns none
  const disabled = computeManuscriptHints({
    rawText: 'Строка 1\nСтрока 2',
    blocksCount: 1,
    isDirty: true,
    enabled: false,
  });
  assert.equal(disabled.stage, 'none');
  assert.deepEqual(disabled.targets, []);
  assert.equal(disabled.mobileMenuDot, false);

  // Empty project prompts textarea + upload (+ mobile menu dot)
  const empty = computeManuscriptHints({
    rawText: '   \n  ',
    blocksCount: 0,
    isDirty: false,
    enabled: true,
  });
  assert.equal(empty.stage, 'empty');
  assert.deepEqual(empty.targets, ['textarea', 'upload']);
  assert.equal(empty.mobileMenuDot, true);

  // Multi-line pasted text without delimiter highlights delimiter + insert-break (+ mobile dot)
  const needsSplit = computeManuscriptHints({
    rawText: 'Первый стих\nСтрока вторая\nСтрока третья',
    blocksCount: 1,
    isDirty: true,
    enabled: true,
    aiAvailable: true,
  });
  assert.equal(needsSplit.stage, 'needs-split');
  assert.deepEqual(needsSplit.targets, ['delimiter', 'insert-break']);
  assert.equal(needsSplit.mobileMenuDot, true);
  assert.ok(needsSplit.hintText?.includes('AI-разбивка'));

  // Offline variant omits AI-разбивка from hint text
  const needsSplitOffline = computeManuscriptHints({
    rawText: 'Первый стих\nСтрока вторая',
    blocksCount: 1,
    isDirty: true,
    enabled: true,
    aiAvailable: false,
  });
  assert.equal(needsSplitOffline.hintText?.includes('AI-разбивка'), false);

  // Once split into 2+ blocks (via delimiter, manual break, or AI), delimiter turns normal and apply lights up
  const ready = computeManuscriptHints({
    rawText: 'Первый\n---\nВторой',
    blocksCount: 2,
    isDirty: true,
    enabled: true,
  });
  assert.equal(ready.stage, 'ready-to-apply');
  assert.deepEqual(ready.targets, ['apply']);
  assert.equal(ready.mobileMenuDot, false);

  // Single short line skips split warning and goes straight to ready-to-apply
  const shortLine = computeManuscriptHints({
    rawText: 'Короткое двустишие',
    blocksCount: 1,
    isDirty: true,
    enabled: true,
  });
  assert.equal(shortLine.stage, 'ready-to-apply');
  assert.deepEqual(shortLine.targets, ['apply']);

  // After applying to booklet, all manuscript highlights clear
  const applied = computeManuscriptHints({
    rawText: 'Первый\n---\nВторой',
    blocksCount: 2,
    isDirty: false,
    enabled: true,
  });
  assert.equal(applied.stage, 'applied');
  assert.deepEqual(applied.targets, []);
  assert.equal(applied.hintText, null);
});

test('start screen, edge-as-cut, duplex print, public snapshot stale, and post-apply tab helpers', () => {
  assert.deepEqual(getStartScreenHintTargets(0, true), ['new-project', 'demo-project']);
  assert.deepEqual(getStartScreenHintTargets(2, true), []);
  assert.deepEqual(getStartScreenHintTargets(0, false), []);

  assert.equal(getEdgeAsCutHintTarget(true, true, true), 'apply-recommended-margins');
  assert.equal(getEdgeAsCutHintTarget(true, false, true), null);
  assert.equal(getEdgeAsCutHintTarget(false, true, true), null);
  assert.equal(getEdgeAsCutHintTarget(true, true, false), null);

  assert.deepEqual(
    getDuplexPrintHintTargets({ isManualDuplex: true, lastPrintedFronts: false, enabled: true }),
    ['test-sheet', 'fronts']
  );
  assert.deepEqual(
    getDuplexPrintHintTargets({ isManualDuplex: true, lastPrintedFronts: true, enabled: true }),
    ['backs']
  );
  assert.deepEqual(
    getDuplexPrintHintTargets({ isManualDuplex: false, lastPrintedFronts: false, enabled: true }),
    []
  );

  assert.equal(isPublicSnapshotStale(null, 5000), false);
  assert.equal(isPublicSnapshotStale({ updatedAtMs: 5000 }, 5000 + PUBLIC_SNAPSHOT_STALE_TOLERANCE_MS), false);
  assert.equal(isPublicSnapshotStale({ updatedAtMs: 5000 }, 5000 + PUBLIC_SNAPSHOT_STALE_TOLERANCE_MS + 1), true);

  assert.equal(shouldHighlightPostApplyTab(true, 'manuscript', true), true);
  assert.equal(shouldHighlightPostApplyTab(true, 'editor', true), false);
  assert.equal(shouldHighlightPostApplyTab(true, 'manuscript', false), false);
});
