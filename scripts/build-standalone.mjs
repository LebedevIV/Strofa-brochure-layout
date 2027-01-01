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
      'import.meta.resolve': 'undefined',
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
    <meta name="description" content="Автономная веб-студия «Строфа» для вёрстки поэтических микрокнижек (A5–A9), рукописи с автоподсчётом страниц, спуска полос, 3D-превью, печати A4 и экспорта PDF/DOCX/HTML." />
    <meta property="og:site_name" content="Строфа" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta property="og:description" content="Автономная веб-студия «Строфа» для вёрстки поэтических микрокнижек (A5–A9), рукописи с автоподсчётом страниц, спуска полос, 3D-превью, печати A4 и экспорта PDF/DOCX/HTML." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Строфа — Вёрстка и печать микрокнижек со стихами" />
    <meta name="twitter:description" content="Автономная веб-студия «Строфа» для вёрстки поэтических микрокнижек (A5–A9), рукописи с автоподсчётом страниц, спуска полос, 3D-превью, печати A4 и экспорта PDF/DOCX/HTML." />
    <meta name="strofa-agent-api" content="window.strofa, document.modelContext, postMessage:same-origin" />
    <meta name="strofa-agent-version" content="1.5.0" />
    <link rel="alternate" type="application/json" href="./agent-tools.json" title="Strofa Agent Tools Schema" />
    <link rel="alternate" type="text/plain" href="./llms.txt" title="Strofa LLMs Guide" />
    <link rel="alternate" type="text/plain" href="./llms-full.txt" title="Strofa Full LLMs Guide" />
    <link rel="help" href="#help" title="Справка по работе в «Строфе»" />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": "Строфа — Вёрстка и печать микрокнижек со стихами",
        "alternateName": "Strofa",
        "applicationCategory": "DesignApplication",
        "operatingSystem": "All",
        "browserRequirements": "Requires JavaScript for interactive editor",
        "inLanguage": "ru",
        "softwareVersion": "1.5.0",
        "isAccessibleForFree": true,
        "description": "Локально-приоритетная автономная студия «Строфа» для WYSIWYG-вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью и автоподсчётом страниц, 48 кириллических шрифтов с живым предпросмотром, выбора фона бумаги (с белой печатью PDF для ч/б принтера), спуска полос, 3D-предпросмотра, двусторонней печати A4, совместной работы в облаке или своей базе BYO-Firebase и экспорта в умный PDF, Word .docx и автономный HTML.",
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "RUB"
        },
        "featureList": [
          "Рукопись с произвольным разделителем страниц (---), автоподсчётом листов и голосовыми командами",
          "48 кириллических шрифтов с живым предпросмотром при наведении/стрелках и подстановкой выделенного фрагмента",
          "Выбор цвета фона листов с мгновенным превью и галочка «белая бумага при печати PDF» для ч/б принтеров",
          "WYSIWYG-редактор страниц с индивидуальными полями (подсветка и сброс) и спуск полос (A5–A9)",
          "Двусторонняя раскладка на листе A4 с общим резом, плотными точечными линиями реза (с пресетами), тестом полей принтера и режимом «Край A4 = рез»",
          "3D-предпросмотр собранного буклета и контекстная справка «?» с возвратом в то же состояние",
          "Экспорт в умный PDF, Word (.docx) и полностью автономный HTML",
          "Параллельное автосохранение в IndexedDB и облако Firebase (включая BYO-Firebase, 4 роли доступа, чат проекта, отображение создателя, карточку информации о проекте и защиту удаления)"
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
        <p>Интерактивная веб-студия для вёрстки поэтических микрокнижек (A5–A9 и свой формат), работы с рукописью и автоподсчётом страниц по разрывам, живого предпросмотра 48 кириллических шрифтов, настройки фона листов (с опцией белой бумаги для ч/б печати PDF), индивидуальных полей страниц, автоматического спуска полос, плотных точечных линий реза с пресетами, теста полей принтера, режима «Край A4 = рез», двусторонней печати на A4, 3D-предпросмотра и экспорта в умный PDF, Word (.docx) и автономный HTML.</p>
        <p>Доступна работа полностью локально в IndexedDB (с параллельным индикатором сохранения) и совместная облачная работа в Firebase (4 роли, чат, создатель и карточка информации о проекте, белый список создателей с защитой удаления, управление ролями владельцем и администратором, подключение своей базы BYO-Firebase).</p>
        <nav aria-label="Разделы студии">
          <h2>Разделы веб-приложения (#hash)</h2>
          <ul>
            <li><a href="#manuscript">Рукопись (#manuscript)</a> — единый текст со своим разделителем (---) и автоподсчётом страниц</li>
            <li><a href="#editor">Редактор (#editor)</a> — WYSIWYG-вёрстка, живой предпросмотр шрифтов, цвет фона, индивидуальные поля</li>
            <li><a href="#imposition">Спуск полос (#imposition)</a> — раскладка на A4, общий рез, линии реза, тест полей принтера</li>
            <li><a href="#preview3d">3D-буклет (#preview3d)</a> — объёмный предпросмотр разворотов и корешка</li>
            <li><a href="#projects">Проекты (#projects)</a> — информация о проекте, участники и роли, облако, BYO-Firebase, снимки</li>
            <li><a href="#help">Справка (#help)</a> — иллюстрированное руководство, горячие клавиши и раздел API</li>
          </ul>
        </nav>
        <section>
          <h2>Машиночитаемая документация для ИИ-агентов и ассистентов</h2>
          <p>Для работы интерактивного редактора включите JavaScript в браузере. Агенты без поддержки WebMCP / window.strofa могут использовать файлы ниже:</p>
          <ul>
            <li><a href="./llms.txt">llms.txt — краткий обзор, UI-маршруты и коннекторы</a></li>
            <li><a href="./llms-full.txt">llms-full.txt — расширенный справочник одним файлом (19 команд + AGENTS.md)</a></li>
            <li><a href="./agent-tools.json">agent-tools.json — JSON-схема инструментов (strofa.agent.v1 v1.5.0)</a></li>
            <li><a href="./agent/AGENTS.md">AGENTS.md — архитектура и инварианты проекта</a></li>
            <li><a href="./agent/strofa-typesetting-SKILL.md">Skill: strofa-typesetting — вёрстка и рукопись</a></li>
            <li><a href="./agent/strofa-print-prep-SKILL.md">Skill: strofa-print-prep — спуск полос, печать A4 и экспорт</a></li>
            <li><a href="./agent/strofa-firebase-ops-SKILL.md">Skill: strofa-firebase-ops — Firebase, BYO-Firebase, права и квоты</a></li>
            <li><a href="./agent/strofa-appcheck-recaptcha-SKILL.md">Skill: strofa-appcheck-recaptcha — App Check и Fraud Defense (reCAPTCHA Enterprise)</a></li>
            <li><a href="./agent/strofa-dev-deploy-troubleshooting-SKILL.md">Skill: strofa-dev-deploy-troubleshooting — Vite 8 HMR/WebSocket, заголовки, PWA и CI</a></li>
          </ul>
        </section>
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
    ['llms-full.txt', 'llms-full.txt'],
    ['agent/AGENTS.md', 'agent/AGENTS.md'],
    ['agent/strofa-typesetting-SKILL.md', 'agent/strofa-typesetting-SKILL.md'],
    ['agent/strofa-print-prep-SKILL.md', 'agent/strofa-print-prep-SKILL.md'],
    ['agent/strofa-firebase-ops-SKILL.md', 'agent/strofa-firebase-ops-SKILL.md'],
    ['agent/strofa-appcheck-recaptcha-SKILL.md', 'agent/strofa-appcheck-recaptcha-SKILL.md'],
    ['agent/strofa-dev-deploy-troubleshooting-SKILL.md', 'agent/strofa-dev-deploy-troubleshooting-SKILL.md'],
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
