import agentsMdContent from '../../AGENTS.md?raw';
import typesettingSkillContent from '../../.agents/skills/strofa-typesetting/SKILL.md?raw';
import printPrepSkillContent from '../../.agents/skills/strofa-print-prep/SKILL.md?raw';
import firebaseOpsSkillContent from '../../.agents/skills/strofa-firebase-ops/SKILL.md?raw';
import { buildAgentManifest } from './toolDefinitions';

export interface AgentDownloadableDoc {
  id: string;
  label: string;
  filename: string;
  mimeType: string;
  description: string;
  getContent: () => string;
}

export function buildLlmsTxtContent(): string {
  return `# Строфа (Strofa) — Poetry Chapbook Typesetting Studio

> Client-side WYSIWYG poetry micro-booklet studio (Start Screen launcher with deduplicated recents in IndexedDB and guided step hints toggle, top-bar Google AccountMenuButton showing signed-in email with copy button, admin «Управление доступом» and «Мои настройки» modal, per-user default settings with inline bookmark/reset controls and format-scoped geometry (local per-UID + verified-Google Firestore sync), header «Сохранить в облако» button with server-first allowlist check, history-aware #hash navigation, bidirectional IndexedDB ↔ Firestore offline-first mirror sync with multi-tab persistent cache, fail-closed creator allowlist (\`/admins/{uid}\`, \`/appConfig/access\`, \`/allowedCreators/{emailKey}\`) with full verified-admin access across all cloud projects, real-time project collaboration chat (\`/projects/{projectId}/messages\` with role badges & page links), fork-safe Firebase config (\`VITE_FIREBASE_*\` / optional JSON / pure local-only fallback, \`SELF_HOST_FIREBASE.md\`), 4-role cloud collaboration (\`owner\`/\`typesetter\`/\`editor\`/\`viewer\`) with \`#join\` links & local SVG QR codes, opt-in anonymous guest invites, unauthenticated \`#view?key=...\` read-only snapshots, 3-state theme, always-visible offline HTML copy export, GitHub Pages hosting in docs/, Manuscript long-text break editor with cursor preservation, 48 verified Cyrillic Google Fonts across 5 literary categories with live specimen preview picker, per-page margin overrides with bold canvas highlight and reset, live mm margin/bleed guides, finished page sizes A5–A9, saddle-stitch imposition with Model 2 trim-width creep and reflow resize, A4 duplex N-up printing with repeat-columns/strip/grid, default shared-cut flush mode (optional outer-only bleed and deduplicated seam line), dense dotted cut lines by default (0.45 pt / 0.9 pt, configurable spacing and named local default presets), printer margin calibration test sheet, edge-as-cut mode (nupUsePrinterMarginsAsPageMargins) with safety analysis, extended cut guides to printable margin, center/corner anchor, feed/registration marks and X/Y calibration, direct print, Smart PDF with embedded source, Word \`.docx\`, and illustrated Help).

## For AI Agents & Automation
Strofa is designed to be human-first in the UI and natively controllable by AI agents through a single validated command layer (\`strofa.agent.v1\` v1.4.0, 19 tools).

- [Agent Tool JSON Schema](/agent-tools.json): Complete machine-readable specification of all tools, JSON Schemas, safety guarantees, and transports (also mirrored at \`./agent-tools.json\` on GitHub Pages).
- [AGENTS.md](/agent/AGENTS.md): Project architecture invariants, format definitions, test commands, and security boundaries (AAIF standard).
- [Skill: strofa-typesetting](/agent/strofa-typesetting-SKILL.md): Portable AAIF/agentskills.io skill for creating, formatting, importing, editing the Manuscript tab, setting/resetting per-page margins, checking sync/role status, and validating poetry chapbooks.
- [Skill: strofa-print-prep](/agent/strofa-print-prep-SKILL.md): Portable AAIF/agentskills.io skill for saddle-stitch imposition, live mm margins/creep, dense dotted cut lines & spacing, printer margin test sheet, edge-as-cut safety checks, A4 duplex calibration (\`dx/dy\`, \`▸/⊕\`), Smart PDF, Word \`.docx\`, and offline HTML export.
- [Skill: strofa-firebase-ops](/agent/strofa-firebase-ops-SKILL.md): Fork/ops skill for Firebase Auth & Google Cloud API key setup, RBAC allowlists, Firestore Rules 1,000-expression limit tuning, quota optimization, and PII-free debugging.

## Supported Browser Connectors
1. **WebMCP (W3C Draft)**: Registers all tools via \`document.modelContext.registerTool(..., { signal })\` (with fallback to early \`navigator.modelContext.registerTool\`).
2. **Direct JS API**: \`window.strofa\` (\`listTools()\`, \`getSchema()\`, \`getState()\` incl. read-only \`sync\` summary with \`role\` and \`isReadOnlyPublicView\`, \`call(tool, args)\`, \`subscribe(cb)\`), frozen with \`Object.freeze\`.
3. **\`postMessage\` Bridge**: Same-origin only (\`protocol: "strofa.agent.v1"\`), rejecting cross-origin origins by default.

## Safety Boundaries & Hosting Notes
- No \`eval\` or arbitrary code execution.
- Strict JSON Schema validation on every call; prototype-pollution keys rejected.
- All imported \`.json\`/PDF payloads are sanitized (raster-only base64 images, valid hex colors, bounded \`.docx\`/PDF decompression).
- Offline mirror sync enforces owner isolation (\`ownerUid === currentUid\`), safety auto-snapshots before conflicts, and non-resurrection of deleted cloud projects.
- Agent mutations respect collaborator roles and \`#view\` read-only mode (\`READ_ONLY\` / \`FORBIDDEN_ROLE\`) and always flow through Undo/Redo.
- Cloud-destructive actions, access-control mutations, and global preference overrides (deleting cloud projects, signing out, changing sharing rules, modifying \`/admins\`, \`/appConfig/access\`, \`/allowedCreators\`, or mutating \`/users/{uid}/preferences/defaults\`) are intentionally excluded. New projects created by humans inherit their pinned defaults automatically.
- GitHub Pages (\`https://\`) supports online \`#view?key=...\` snapshots immediately; Google login & anonymous guest \`#join\` require Firebase *Authorized domains* (plus *Anonymous* enabled for guests) and, if restricting the Web API key by HTTP referrer, **both** \`https://<user>.github.io/*\` and \`https://<projectId>.firebaseapp.com/*\`. Running \`npm run build\` embeds the active Firebase config into \`docs/index.html\` and \`public/strofa-standalone.html\` (forks should configure their own Firebase via \`VITE_FIREBASE_*\` or \`firebase-applet-config.json\`, or leave unset for local-only mode; see \`SELF_HOST_FIREBASE.md\`). Local \`file://\` HTML copies hide \`AccountMenuButton\` and work fully offline for editing/export, but cannot host Google login or shareable links (export embedded \`strofa_app_*.html\` instead).
`;
}

export const AGENT_DOWNLOADABLE_DOCS: readonly AgentDownloadableDoc[] = [
  {
    id: 'schema',
    label: 'JSON Schema (agent-tools.json)',
    filename: 'agent-tools.json',
    mimeType: 'application/json;charset=utf-8',
    description: 'Полная спецификация всех 19 команд, типов аргументов и ограничений безопасности.',
    getContent: () => `${JSON.stringify(buildAgentManifest(), null, 2)}\n`,
  },
  {
    id: 'agents',
    label: 'AGENTS.md (AAIF)',
    filename: 'AGENTS.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Архитектурные инварианты проекта, команды проверки и правила для агентов.',
    getContent: () => agentsMdContent,
  },
  {
    id: 'skill-typesetting',
    label: 'Skill: вёрстка (SKILL.md)',
    filename: 'strofa-typesetting-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Сценарий создания сборника, выбора формата A5–A9, импорта стихов и проверки префлайта.',
    getContent: () => typesettingSkillContent,
  },
  {
    id: 'skill-print',
    label: 'Skill: печать A4 (SKILL.md)',
    filename: 'strofa-print-prep-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Сценарий спуска полос, пробного листа 1, меток ▸/⊕, калибровки X/Y и экспорта.',
    getContent: () => printPrepSkillContent,
  },
  {
    id: 'skill-firebase',
    label: 'Skill: Firebase и права (SKILL.md)',
    filename: 'strofa-firebase-ops-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Настройка форков, правил доступа, лимита 1 000 выражений Firestore, квот и диагностики.',
    getContent: () => firebaseOpsSkillContent,
  },
  {
    id: 'llms',
    label: 'llms.txt',
    filename: 'llms.txt',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Краткий индекс для автообнаружения API, коннекторов и скилов внешними агентами.',
    getContent: () => buildLlmsTxtContent(),
  },
];
