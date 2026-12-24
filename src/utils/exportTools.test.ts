import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedChapbookProject } from '../data/defaultChapbook';
import {
  injectProjectIntoStandaloneHtml,
  serializeForInlineScript,
} from './standaloneHtml';
import { buildHelpStandaloneHtml, computeActiveChapterId, escapeHtml } from './helpExporter';
import type { HelpChapter, HelpShortcut } from '../data/helpContent';
import { detectHorizontalSwipe } from './mobileGestures';
import { CHAPBOOK_FONTS } from '../types/chapbook';

const MOCK_TEMPLATE = `<!doctype html>
<html lang="ru" class="dark">
  <head>
    <meta charset="UTF-8" />
    <title>Строфа — Шаблон</title>
    <style data-strofa-standalone-css="true">body{margin:0;}</style>
  </head>
  <body>
    <div id="root"></div>
    <script>window.__STROFA_STANDALONE__ = true;</script>
    <script data-strofa-standalone-bundle="true">console.log("app");</script>
  </body>
</html>`;

test('serializeForInlineScript escapes closing script tags and HTML angle brackets', () => {
  const payload = { text: 'Строка </script><script>alert(1)</script> & конец' };
  const serialized = serializeForInlineScript(payload);
  assert.equal(serialized.includes('</script>'), false);
  assert.equal(serialized.includes('<script>'), false);
  assert.equal(serialized.includes('\\u003c/script\\u003e'), true);
});

test('injectProjectIntoStandaloneHtml embeds current project, syncs theme, and updates title', () => {
  const project = createSeedChapbookProject('user_1', 'Автор');
  project.title = 'Осенние стихи </script>';
  project.isCloud = true;

  const html = injectProjectIntoStandaloneHtml(MOCK_TEMPLATE, {
    project,
    isDark: false,
    exportedAtIso: '2026-12-16T12:00:00.000Z',
  });

  assert.match(html, /<html lang="ru">/);
  assert.equal(html.includes('class="dark"'), false);
  assert.equal(html.includes('<title>Строфа — «Осенние стихи &lt;/script&gt;» (автономная версия)</title>'), true);
  assert.equal(html.includes('id="strofa-embedded-state"'), true);
  assert.equal(html.includes('"isCloud":false'), true);
  // State script must appear BEFORE the main bundle script
  assert.ok(
    html.indexOf('id="strofa-embedded-state"') <
      html.indexOf('data-strofa-standalone-bundle="true"')
  );
});

test('injectProjectIntoStandaloneHtml is idempotent across repeated self-exports (quine)', () => {
  const firstProj = createSeedChapbookProject('u1', 'Автор');
  firstProj.title = 'Версия 1';

  const pass1 = injectProjectIntoStandaloneHtml(MOCK_TEMPLATE, {
    project: firstProj,
    isDark: true,
  });

  const secondProj = { ...firstProj, title: 'Версия 2' };
  const pass2 = injectProjectIntoStandaloneHtml(pass1, {
    project: secondProj,
    isDark: true,
  });

  const matches = pass2.match(/id="strofa-embedded-state"/g) || [];
  assert.equal(matches.length, 1);
  assert.equal(pass2.includes('Версия 2'), true);
  assert.equal(pass2.includes('Версия 1'), false);
});

test('injectProjectIntoStandaloneHtml never mutates minified JS bundle bytes containing state literals', () => {
  const bundleBody =
    'var x="<script id=\\"strofa-embedded-state\\">fake</script>";var tail="TAIL_MARKER_12345";';
  const templateWithSelfCode = `<!doctype html>
<html lang="ru" class="dark">
  <head><title>Строфа</title></head>
  <body>
    <div id="root"></div>
    <script data-strofa-standalone-bundle="true">${bundleBody}</script>
  </body>
</html>`;
  const project = createSeedChapbookProject('u1', 'Автор');
  const out = injectProjectIntoStandaloneHtml(templateWithSelfCode, {
    project,
    isDark: true,
  });
  assert.equal(out.includes('TAIL_MARKER_12345'), true);
  assert.equal(out.includes(bundleBody), true);
});

test('buildHelpStandaloneHtml embeds chapters, base64 images, SVG diagrams, and escapes HTML', () => {
  const chapters: HelpChapter[] = [
    {
      id: 'intro',
      number: '01',
      title: 'Формат A5 <сгиб>',
      summary: 'Описание формата & печати',
      paragraphs: ['Первый абзац про микрокнижки.'],
      bullets: ['Пункт 1', 'Пункт 2'],
      tip: { title: 'Совет', text: 'Проверяйте масштаб 100%.' },
      imageUrl: '/img/sample.jpg',
      imageAlt: 'Образец',
      imageCaption: 'Подпись под фото',
      diagramId: 'imposition',
    },
  ];
  const shortcuts: HelpShortcut[] = [{ keys: '← / →', action: 'Листать 3D' }];

  const html = buildHelpStandaloneHtml({
    title: 'Руководство «Строфа»',
    subtitle: 'Справка',
    chapters,
    shortcuts,
    diagrams: {
      imposition: '<svg id="diag-imp"></svg>',
      prepress: '<svg id="diag-pre"></svg>',
    },
    imageDataMap: {
      '/img/sample.jpg': 'data:image/jpeg;base64,AAAA',
    },
    initialDark: true,
    generatedDate: '16.12.2026',
  });

  assert.equal(html.includes('<html lang="ru" class="dark">'), true);
  assert.equal(html.includes('Формат A5 &lt;сгиб&gt;'), true);
  assert.equal(html.includes('data:image/jpeg;base64,AAAA'), true);
  assert.equal(html.includes('<svg id="diag-imp"></svg>'), true);
  assert.equal(html.includes('href="#ch-intro"'), true);
  assert.equal(escapeHtml('<a & "b">'), '&lt;a &amp; &quot;b&quot;&gt;');
});

test('computeActiveChapterId tracks scroll position and activates last chapter at scroll bottom', () => {
  const baseSections = [
    { id: 'c1', topRelativeToContainer: 210 },
    { id: 'c2', topRelativeToContainer: 760 },
    { id: 'c3', topRelativeToContainer: 1320 },
  ];

  // Top of document -> chapter 1
  assert.equal(
    computeActiveChapterId(baseSections, { scrollTop: 0, clientHeight: 800, scrollHeight: 2200 }),
    'c1'
  );

  // Scrolled into chapter 2
  const scrolledMid = [
    { id: 'c1', topRelativeToContainer: -480 },
    { id: 'c2', topRelativeToContainer: 70 },
    { id: 'c3', topRelativeToContainer: 630 },
  ];
  assert.equal(
    computeActiveChapterId(scrolledMid, { scrollTop: 690, clientHeight: 800, scrollHeight: 2200 }),
    'c2'
  );

  // Scrolled to bottom -> activates final chapter even if its top is below threshold
  const scrolledBottom = [
    { id: 'c1', topRelativeToContainer: -1180 },
    { id: 'c2', topRelativeToContainer: -630 },
    { id: 'c3', topRelativeToContainer: 220 },
  ];
  assert.equal(
    computeActiveChapterId(scrolledBottom, { scrollTop: 1390, clientHeight: 800, scrollHeight: 2200 }),
    'c3'
  );
});

test('detectHorizontalSwipe distinguishes crisp left/right swipes from vertical scroll and jitter', () => {
  assert.equal(detectHorizontalSwipe({ dx: -88, dy: 12, durationMs: 240 }), 'next');
  assert.equal(detectHorizontalSwipe({ dx: 92, dy: -15, durationMs: 280 }), 'prev');
  assert.equal(detectHorizontalSwipe({ dx: -30, dy: 5, durationMs: 180 }), null); // too short
  assert.equal(detectHorizontalSwipe({ dx: -75, dy: 90, durationMs: 250 }), null); // mostly vertical
  assert.equal(detectHorizontalSwipe({ dx: -110, dy: 10, durationMs: 1200 }), null); // too slow
});

test('exported Help HTML includes mobile safe-area viewport and offline Cyrillic font fallbacks exist', () => {
  const html = buildHelpStandaloneHtml({
    title: 'Справка',
    subtitle: 'Тест',
    chapters: [],
    shortcuts: [],
    diagrams: { imposition: '', prepress: '' },
    imageDataMap: {},
  });
  assert.equal(html.includes('viewport-fit=cover'), true);
  assert.equal(html.includes('safe-area-inset-bottom'), true);
  assert.equal(
    CHAPBOOK_FONTS.every((f) => f.cssFamily.includes('StrofaSerif') || f.cssFamily.includes('StrofaSans')),
    true
  );
});

test('buildHelpStandaloneHtml renders colophon with safe https links and strips unsafe schemes', () => {
  const html = buildHelpStandaloneHtml({
    title: 'Справка',
    subtitle: 'Тест',
    chapters: [],
    shortcuts: [],
    diagrams: { imposition: '', prepress: '' },
    imageDataMap: {},
    colophon: {
      label: 'Колофон · Благодарности',
      ornament: '❦',
      heading: 'О создании «Строфы»',
      dedication: 'Посвящение.',
      entries: [
        {
          role: 'Идея и консультация',
          name: 'Гавриил Тишков',
          linkUrl: 'https://stihi.ru/avtor/tishkov1969',
          linkLabel: 'stihi.ru/avtor/tishkov1969',
        },
        {
          role: 'Тест безопасности',
          name: 'Автор <script>',
          linkUrl: 'javascript:alert(1)',
          linkLabel: 'unsafe',
        },
      ],
      closingLine: 'Набрано в «Строфе».',
    },
  });

  assert.equal(html.includes('Колофон · Благодарности'), true);
  assert.equal(html.includes('Гавриил Тишков'), true);
  assert.equal(html.includes('href="https://stihi.ru/avtor/tishkov1969"'), true);
  assert.equal(html.includes('rel="noopener noreferrer"'), true);
  assert.equal(html.includes('Автор &lt;script&gt;'), true);
  assert.equal(html.includes('javascript:alert(1)'), false);
});

