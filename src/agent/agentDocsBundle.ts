import agentsMdContent from '../../AGENTS.md?raw';
import typesettingSkillContent from '../../.agents/skills/strofa-typesetting/SKILL.md?raw';
import printPrepSkillContent from '../../.agents/skills/strofa-print-prep/SKILL.md?raw';
import firebaseOpsSkillContent from '../../.agents/skills/strofa-firebase-ops/SKILL.md?raw';
import appcheckRecaptchaSkillContent from '../../.agents/skills/strofa-appcheck-recaptcha/SKILL.md?raw';
import devDeployTroubleshootingSkillContent from '../../.agents/skills/strofa-dev-deploy-troubleshooting/SKILL.md?raw';
import llmsTxtContent from '../../public/llms.txt?raw';
import { buildAgentManifest, STROFA_AGENT_API_VERSION } from './toolDefinitions';

export interface AgentDownloadableDoc {
  id: string;
  label: string;
  filename: string;
  mimeType: string;
  description: string;
  getContent: () => string;
}

export function buildLlmsTxtContent(): string {
  return llmsTxtContent;
}

export function buildLlmsFullTxtContent(): string {
  const manifest = buildAgentManifest();
  const toolLines = manifest.tools.map(
    (t) => `- \`${t.name}\` [${t.category}${t.readOnly ? ', read-only' : ''}${t.usesUndoHistory ? ', undo/redo' : ''}]: ${t.description}`
  );
  return `${llmsTxtContent.trim()}

---

## Tool Catalog Summary (${manifest.protocol} v${STROFA_AGENT_API_VERSION}, ${manifest.tools.length} tools)
${toolLines.join('\n')}

## Embedded Architecture Reference
${agentsMdContent.trim()}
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
    id: 'llms',
    label: 'llms.txt',
    filename: 'llms.txt',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Краткий индекс для автообнаружения API, коннекторов, #маршрутов и скилов.',
    getContent: () => buildLlmsTxtContent(),
  },
  {
    id: 'llms-full',
    label: 'llms-full.txt (для ИИ без API)',
    filename: 'llms-full.txt',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Расширенный файл одним документом: обзор, UI-карта, каталог 19 команд и AGENTS.md.',
    getContent: () => buildLlmsFullTxtContent(),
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
    description: 'Сценарий создания сборника, форматов A5–A9, шрифтов, фона, импорта и префлайта.',
    getContent: () => typesettingSkillContent,
  },
  {
    id: 'skill-print',
    label: 'Skill: печать A4 (SKILL.md)',
    filename: 'strofa-print-prep-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Спуск полос, пробный лист 1, метки ▸/⊕, белый фон для ч/б печати и экспорт.',
    getContent: () => printPrepSkillContent,
  },
  {
    id: 'skill-firebase',
    label: 'Skill: Firebase и права (SKILL.md)',
    filename: 'strofa-firebase-ops-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Настройка форков, BYO-Firebase, правил доступа, лимита 1 000 выражений и квот.',
    getContent: () => firebaseOpsSkillContent,
  },
  {
    id: 'skill-appcheck',
    label: 'Skill: App Check и reCAPTCHA (SKILL.md)',
    filename: 'strofa-appcheck-recaptcha-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Настройка Google Cloud Fraud Defense (reCAPTCHA Enterprise), TTL/App risk и секретов.',
    getContent: () => appcheckRecaptchaSkillContent,
  },
  {
    id: 'skill-dev-deploy',
    label: 'Skill: HMR, сборка и деплой (SKILL.md)',
    filename: 'strofa-dev-deploy-troubleshooting-SKILL.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Диагностика Vite 8 WebSocket/HMR, заголовков, квот Gemini, PWA/SW, CI и lock-файла сборки.',
    getContent: () => devDeployTroubleshootingSkillContent,
  },
];
