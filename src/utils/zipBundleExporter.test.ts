import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { createEmptyChapbookProject } from '../data/defaultChapbook';
import { computeSignaturePlan } from './imposition';
import { detectSplitStanzas, detectSplitStanzasInManuscript } from './preflight';
import { buildPrintSpecsReadme, buildZipBundleBytes } from './zipBundleExporter';

test('computeSignaturePlan splits thick booklet into thread-sewn signatures with blank padding', () => {
  const project = createEmptyChapbookProject('Большая книга', 'Поэт', 10); // 40 pages
  const sigs = computeSignaturePlan(project.pages.length, 16, 0.2);
  assert.equal(sigs.length, 3); // 16 + 16 + 8
  assert.equal(sigs[0].startPage, 1);
  assert.equal(sigs[0].endPage, 16);
  assert.equal(sigs[0].sheetCount, 4);
  assert.equal(sigs[1].startPage, 17);
  assert.equal(sigs[1].endPage, 32);
  assert.equal(sigs[2].startPage, 33);
  assert.equal(sigs[2].endPage, 40);
  assert.equal(sigs[2].sheetCount, 2);
  assert.equal(sigs[2].trailingBlankPages, 0);

  // Odd remainder pads trailing signature with virtual 0 blanks
  const padded = computeSignaturePlan(18, 16, 0.15);
  assert.equal(padded.length, 2);
  assert.equal(padded[1].trailingBlankPages, 2);
  assert.equal(padded[1].sheets[0].front.leftPage, 0);
});

test('detectSplitStanzas and detectSplitStanzasInManuscript flag accidental broken stanzas', () => {
  const project = createEmptyChapbookProject('Стихи', 'Автор', 2);
  project.pages[2] = {
    ...project.pages[2],
    kind: 'poem',
    title: 'Вечер',
    body: 'Тихий ветер над рекой\nи огни далёких окон,',
  };
  project.pages[3] = {
    ...project.pages[3],
    kind: 'poem',
    title: '',
    body: 'где не гаснет свет ночной\nи покой глубокий.',
  };

  const pageWarnings = detectSplitStanzas(project.pages);
  assert.equal(pageWarnings.length, 1);
  assert.equal(pageWarnings[0].fromPage, 3);
  assert.equal(pageWarnings[0].toPage, 4);

  const draftWarnings = detectSplitStanzasInManuscript(
    'Тихий ветер над рекой,\n---\nгде не гаснет свет ночной.',
    '---'
  );
  assert.equal(draftWarnings.length, 1);
  assert.equal(draftWarnings[0].fromPage, 1);
});

test('buildZipBundleBytes produces valid ZIP containing all 4 print kit files', () => {
  const project = createEmptyChapbookProject('Зимний сборник', 'А. Петров', 4);
  project.settings.headingFont = 'Playfair Display';
  project.settings.signatureSizePages = 8;

  const readme = buildPrintSpecsReadme(project, {
    mode: 'duplex-imposed',
    renderEngine: 'vector',
    dpi: 300,
    includeBleed: true,
    includeCropMarks: true,
    includeFoldMarks: true,
    includeSheetLabels: true,
    duplexFlip: 'short-edge',
    duplexOffsetXMm: 0.5,
    duplexOffsetYMm: -0.3,
    printWhiteBackground: true,
  });
  assert.match(readme, /Зимний сборник/);
  assert.match(readme, /Playfair Display/);
  assert.match(readme, /многотетрадный блок/);
  assert.match(readme, /0\.5 \/ -0\.3 мм/);

  const zipBytes = buildZipBundleBytes({
    duplexPdfBytes: new Uint8Array([37, 80, 68, 70]), // %PDF
    singlePdfBytes: new Uint8Array([37, 80, 68, 70]),
    projectJson: JSON.stringify(project),
    readmeText: readme,
  });
  const unpacked = unzipSync(zipBytes);
  assert.ok(unpacked['01_duplex_print.pdf']);
  assert.ok(unpacked['02_single_pages.pdf']);
  assert.ok(unpacked['03_project.json']);
  assert.ok(unpacked['04_README_ПЕЧАТЬ.txt']);
  assert.match(strFromU8(unpacked['04_README_ПЕЧАТЬ.txt']), /Зимний сборник/);
});
