import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAgentManifest } from '../src/agent/toolDefinitions.ts';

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
];

for (const [srcRel, dstRel] of copyPairs) {
  const srcPath = path.resolve(rootDir, srcRel);
  const dstPath = path.resolve(publicDir, dstRel);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`[strofa] Missing agent documentation source file: ${srcRel}`);
  }
  fs.copyFileSync(srcPath, dstPath);
}

console.log(
  `[strofa] Agent manifest generated: public/agent-tools.json (${manifest.tools.length} tools) & synced public/agent/*`
);
