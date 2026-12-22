import agentsMdContent from '../../AGENTS.md?raw';
import typesettingSkillContent from '../../skills/strofa-typesetting/SKILL.md?raw';
import printPrepSkillContent from '../../skills/strofa-print-prep/SKILL.md?raw';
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

> Client-side WYSIWYG poetry micro-booklet studio (finished page sizes A5–A9, saddle-stitch imposition, A4 duplex N-up printing with feed/registration marks and X/Y calibration, direct print, Smart PDF with embedded source, Word .docx, illustrated Help, and self-contained offline HTML export).

## Connectors (strofa.agent.v1)
- WebMCP (W3C Draft): document.modelContext.registerTool(..., { signal }) (with fallback to navigator.modelContext.registerTool)
- Direct JS API: window.strofa (listTools, getSchema, getState, call, subscribe)
- postMessage bridge: same-origin only, protocol "strofa.agent.v1"
- Discovery files: /agent-tools.json, /llms.txt, /agent/AGENTS.md, /agent/strofa-typesetting-SKILL.md, /agent/strofa-print-prep-SKILL.md

## Safety Boundaries
- No eval, strict JSON Schema validation, Undo/Redo-protected mutations, no cloud-destructive actions.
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
    id: 'llms',
    label: 'llms.txt',
    filename: 'llms.txt',
    mimeType: 'text/plain;charset=utf-8',
    description: 'Краткий индекс для автообнаружения API, коннекторов и скилов внешними агентами.',
    getContent: () => buildLlmsTxtContent(),
  },
];
