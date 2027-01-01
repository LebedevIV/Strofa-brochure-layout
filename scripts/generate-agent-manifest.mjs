import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAgentManifest, STROFA_AGENT_API_VERSION } from '../src/agent/toolDefinitions.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const publicDir = path.resolve(rootDir, 'public');
const publicAgentDir = path.resolve(publicDir, 'agent');
fs.mkdirSync(publicAgentDir, { recursive: true });

// 1. Generate machine-readable JSON Schema manifest directly from source of truth
const manifest = buildAgentManifest();
const manifestTarget = path.resolve(publicDir, 'agent-tools.json');
fs.writeFileSync(manifestTarget, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

// 2. Sync root AGENTS.md & canonical .agents/skills/* into public/agent/ for static hosting
const copyPairs = [
  ['AGENTS.md', 'agent/AGENTS.md'],
  ['.agents/skills/strofa-typesetting/SKILL.md', 'agent/strofa-typesetting-SKILL.md'],
  ['.agents/skills/strofa-print-prep/SKILL.md', 'agent/strofa-print-prep-SKILL.md'],
  ['.agents/skills/strofa-firebase-ops/SKILL.md', 'agent/strofa-firebase-ops-SKILL.md'],
  ['.agents/skills/strofa-appcheck-recaptcha/SKILL.md', 'agent/strofa-appcheck-recaptcha-SKILL.md'],
  ['.agents/skills/strofa-dev-deploy-troubleshooting/SKILL.md', 'agent/strofa-dev-deploy-troubleshooting-SKILL.md'],
];

for (const [srcRel, dstRel] of copyPairs) {
  const srcPath = path.resolve(rootDir, srcRel);
  const dstPath = path.resolve(publicDir, dstRel);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`[strofa] Missing agent documentation source file: ${srcRel}`);
  }
  fs.copyFileSync(srcPath, dstPath);
}

// 3. Generate extended public/llms-full.txt for non-connector AI agents & RAG readers
const llmsTxtPath = path.resolve(publicDir, 'llms.txt');
const agentsMdPath = path.resolve(rootDir, 'AGENTS.md');
const llmsTxt = fs.existsSync(llmsTxtPath) ? fs.readFileSync(llmsTxtPath, 'utf8').trim() : '';
const agentsMd = fs.readFileSync(agentsMdPath, 'utf8').trim();
const toolLines = manifest.tools.map(
  (t) =>
    `- \`${t.name}\` [${t.category}${t.readOnly ? ', read-only' : ''}${t.usesUndoHistory ? ', undo/redo' : ''}]: ${t.description}`
);

const llmsFullContent = `${llmsTxt}

---

## Tool Catalog Summary (${manifest.protocol} v${STROFA_AGENT_API_VERSION}, ${manifest.tools.length} tools)
${toolLines.join('\n')}

## Embedded Architecture Reference
${agentsMd}
`;
fs.writeFileSync(path.resolve(publicDir, 'llms-full.txt'), llmsFullContent, 'utf8');

console.log(
  `[strofa] Agent manifest generated: public/agent-tools.json (${manifest.tools.length} tools), public/llms-full.txt & synced public/agent/*`
);
