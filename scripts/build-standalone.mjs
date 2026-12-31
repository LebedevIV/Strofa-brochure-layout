import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const GOOGLE_FONTS_LINK =
  'https://fonts.googleapis.com/css2?family=Bad+Script&family=Caveat:wght@400;600&family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600&family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=JetBrains+Mono:wght@400;500&family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400&family=Lora:ital,wght@0,400;0,500;0,600;1,400&family=Manrope:wght@400;500;600;700&family=Marck+Script&family=PT+Serif:ital,wght@0,400;0,700;1,400&family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&display=swap';

async function buildStandaloneHtml() {
  const result = await build({
    root: rootDir,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': rootDir,
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    build: {
      write: false,
      minify: 'esbuild',
      sourcemap: false,
      cssCodeSplit: false,
      // Inline all generated Help photographs and fonts/assets into the single JS bundle
      assetsInlineLimit: 12 * 1024 * 1024,
      rollupOptions: {
        input: path.resolve(rootDir, 'src/main.tsx'),
        output: {
          format: 'iife',
          name: 'StrofaStandaloneApp',
          inlineDynamicImports: true,
        },
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  let jsCode = '';
  let cssCode = '';

  for (const out of outputs) {
    if (!('output' in out)) continue;
    for (const chunk of out.output) {
      if (chunk.type === 'chunk') {
        jsCode += `${chunk.code}\n`;
      } else if (chunk.type === 'asset' && chunk.fileName.endsWith('.css')) {
        cssCode += `${typeof chunk.source === 'string' ? chunk.source : Buffer.from(chunk.source).toString('utf8')}\n`;
      }
    }
  }

  if (!jsCode.trim()) {
    throw new Error('Standalone build produced empty JS output.');
  }

  // Safely escape closing tags so inline script/style blocks never terminate prematurely
  const safeJs = jsCode.replace(/<\/script/gi, '<\\/script');
  const safeCss = cssCode.replace(/<\/style/gi, '<\\/style');

  const standaloneHtml = `<!doctype html>
<html lang="ru" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#101014" media="(prefers-color-scheme: dark)" />
    <meta name="theme-color" content="#FAF9F6" media="(prefers-color-scheme: light)" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <title>Строфа — Автономная студия вёрстки микрокнижек</title>
    <meta name="description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta property="og:site_name" content="Строфа" />
    <meta property="og:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta property="og:description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta name="twitter:description" content="Полная автономная версия студии «Строфа» для вёрстки, спуска полос, 3D-просмотра, двусторонней печати A4 и экспорта поэтических микрокнижек." />
    <meta name="strofa-agent-api" content="window.strofa, document.modelContext, postMessage:same-origin" />
    <link rel="alternate" type="application/json" href="./agent-tools.json" title="Strofa Agent Tools Schema" />
    <link rel="alternate" type="text/plain" href="./llms.txt" title="Strofa LLMs Guide" />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "Строфа — Вёрстка и печать микрокнижек со стихами",
        "alternateName": "Strofa",
        "applicationCategory": "DesignApplication",
        "operatingSystem": "All",
        "inLanguage": "ru",
        "description": "Полная автономная версия студии «Строфа» для WYSIWYG-вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью, автоматического спуска полос, 3D-предпросмотра, двусторонней печати на A4 и экспорта PDF, Word .docx и автономного HTML.",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "RUB"
        },
        "featureList": [
          "Редактор рукописи с произвольным разделителем страниц и голосовыми командами",
          "WYSIWYG-редактор страниц и спуск полос для брошюр на скрепке (A5–A9)",
          "Двусторонняя раскладка на листе A4 с общим резом и калибровкой",
          "3D-предпросмотр собранного буклета",
          "Экспорт в умный PDF, Word (.docx) и автономный HTML",
          "Офлайн-работа в IndexedDB и опциональная облачная синхронизация"
        ]
      }
    </script>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="${GOOGLE_FONTS_LINK}" />
    <style data-strofa-standalone-css="true">${safeCss}</style>
  </head>
  <body class="bg-[#F6F5F1] text-[#171717] dark:bg-[#0B0B0D] dark:text-[#EDEDEA] antialiased selection:bg-[#C85A32]/25 selection:text-inherit">
    <div id="root"></div>
    <noscript>
      <main>
        <h1>Строфа — Вёрстка и печать микрокнижек со стихами</h1>
        <p>Интерактивная веб-студия для вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью, автоматического спуска полос, двусторонней печати на A4, 3D-предпросмотра и экспорта в умный PDF, Word (.docx) и автономный HTML.</p>
        <p>Для работы интерактивного редактора включите JavaScript в браузере. Машиночитаемая документация и описание инструментов:</p>
        <ul>
          <li><a href="./llms.txt">llms.txt — краткий обзор для ИИ-ассистентов</a></li>
          <li><a href="./agent-tools.json">agent-tools.json — JSON-схема инструментов (strofa.agent.v1)</a></li>
          <li><a href="./agent/AGENTS.md">AGENTS.md — архитектура и инварианты проекта</a></li>
          <li><a href="./agent/strofa-typesetting-SKILL.md">Skill: strofa-typesetting — вёрстка и рукопись</a></li>
          <li><a href="./agent/strofa-print-prep-SKILL.md">Skill: strofa-print-prep — спуск полос, печать A4 и экспорт</a></li>
          <li><a href="./agent/strofa-firebase-ops-SKILL.md">Skill: strofa-firebase-ops — Firebase, права, лимиты и квоты</a></li>
        </ul>
      </main>
    </noscript>
    <script>window.__STROFA_STANDALONE__ = true;</script>
    <script data-strofa-standalone-bundle="true">${safeJs}</script>
  </body>
</html>
`;

  const publicDir = path.resolve(rootDir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  const publicTarget = path.resolve(publicDir, 'strofa-standalone.html');
  fs.writeFileSync(publicTarget, standaloneHtml, 'utf8');

  // Also publish directly into docs/ for public GitHub Pages hosting (no download needed)
  const docsDir = path.resolve(rootDir, 'docs');
  const docsAgentDir = path.resolve(docsDir, 'agent');
  fs.mkdirSync(docsAgentDir, { recursive: true });
  fs.writeFileSync(path.resolve(docsDir, 'index.html'), standaloneHtml, 'utf8');
  fs.writeFileSync(path.resolve(docsDir, '.nojekyll'), '', 'utf8');

  const docsCopyPairs = [
    ['agent-tools.json', 'agent-tools.json'],
    ['llms.txt', 'llms.txt'],
    ['agent/AGENTS.md', 'agent/AGENTS.md'],
    ['agent/strofa-typesetting-SKILL.md', 'agent/strofa-typesetting-SKILL.md'],
    ['agent/strofa-print-prep-SKILL.md', 'agent/strofa-print-prep-SKILL.md'],
    ['agent/strofa-firebase-ops-SKILL.md', 'agent/strofa-firebase-ops-SKILL.md'],
  ];
  for (const [pubRel, docRel] of docsCopyPairs) {
    const src = path.resolve(publicDir, pubRel);
    const dst = path.resolve(docsDir, docRel);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst);
    }
  }

  const sizeMb = (Buffer.byteLength(standaloneHtml, 'utf8') / (1024 * 1024)).toFixed(2);
  console.log(
    `[strofa] Standalone HTML bundle generated: public/strofa-standalone.html & docs/index.html (${sizeMb} MB)`
  );
}

buildStandaloneHtml().catch((err) => {
  console.error('[strofa] Failed to build standalone HTML:', err);
  process.exit(1);
});
