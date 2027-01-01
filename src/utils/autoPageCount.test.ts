import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAutoSheetPlan,
  computeManuscriptSheetPlan,
  loadPageCountMode,
  savePageCountMode,
  type StorageLike,
} from './autoPageCount.ts';
import { createSeedChapbookProject } from '../data/defaultChapbook.ts';
import { applyImportedPoemsToProject } from './bulkImport.ts';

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

test('computeAutoSheetPlan rounds up to multiples of 4 and reports blank padding pages', () => {
  const p1 = computeAutoSheetPlan({ requiredPages: 21 });
  assert.equal(p1.sheetCount, 6);
  assert.equal(p1.totalPages, 24);
  assert.equal(p1.blankPaddingPages, 3);
  assert.equal(p1.clamped, false);

  const p2 = computeAutoSheetPlan({ requiredPages: 12 });
  assert.equal(p2.sheetCount, 3);
  assert.equal(p2.totalPages, 12);
  assert.equal(p2.blankPaddingPages, 0);

  const clamped = computeAutoSheetPlan({ requiredPages: 140, maxSheets: 25 });
  assert.equal(clamped.sheetCount, 25);
  assert.equal(clamped.totalPages, 100);
  assert.equal(clamped.clamped, true);
});

test('computeManuscriptSheetPlan expands and shrinks in auto mode, never shrinks in manual mode', () => {
  const autoShrink = computeManuscriptSheetPlan({
    blocksCount: 5,
    insertStartPage: 5, // 4 + 5 + 2 = 11 required -> 3 sheets (12 pages, 1 blank)
    currentSheetCount: 10,
    mode: 'auto',
  });
  assert.equal(autoShrink.sheetCount, 3);
  assert.equal(autoShrink.totalPages, 12);
  assert.equal(autoShrink.blankPaddingPages, 1);
  assert.equal(autoShrink.willShrink, true);
  assert.equal(autoShrink.willExpand, false);

  const manualKeep = computeManuscriptSheetPlan({
    blocksCount: 5,
    insertStartPage: 5,
    currentSheetCount: 10,
    mode: 'manual',
  });
  assert.equal(manualKeep.sheetCount, 10);
  assert.equal(manualKeep.willShrink, false);

  const manualExpand = computeManuscriptSheetPlan({
    blocksCount: 40,
    insertStartPage: 5, // 4 + 40 + 2 = 46 required -> 12 sheets (48 pages)
    currentSheetCount: 10,
    mode: 'manual',
  });
  assert.equal(manualExpand.sheetCount, 12);
  assert.equal(manualExpand.willExpand, true);
});

test('loadPageCountMode defaults to manual for legacy projects and persists explicit choices', () => {
  const storage = createMemoryStorage();
  assert.equal(loadPageCountMode('legacy-id', storage), 'manual');

  savePageCountMode('new-id', 'auto', storage);
  assert.equal(loadPageCountMode('new-id', storage), 'auto');

  savePageCountMode('new-id', 'manual', storage);
  assert.equal(loadPageCountMode('new-id', storage), 'manual');
});

test('applyImportedPoemsToProject shrinks sheetCount when allowShrink is true while preserving back cover', () => {
  const proj = createSeedChapbookProject('local', 'Тест');
  const origSheetCount = proj.settings.sheetCount;
  const origBackCoverTitle = proj.pages[proj.pages.length - 1].title;
  const shortPoems = [
    { title: 'Стих 1', epigraph: '', body: 'Строка 1', footerNote: '' },
    { title: 'Стих 2', epigraph: '', body: 'Строка 2', footerNote: '' },
  ];

  // Manual (default) never shrinks
  const manualRes = applyImportedPoemsToProject(proj, shortPoems, 'replace-poems');
  assert.equal(manualRes.newSheetCount, origSheetCount);

  // Auto shrinks down to 2 sheets (8 pages: 4 front + 2 poems + 2 back)
  const autoRes = applyImportedPoemsToProject(proj, shortPoems, 'replace-poems', {
    allowShrink: true,
  });
  assert.equal(autoRes.newSheetCount, 2);
  assert.equal(autoRes.project.pages.length, 8);
  assert.equal(autoRes.project.pages[7].title, origBackCoverTitle);
});
