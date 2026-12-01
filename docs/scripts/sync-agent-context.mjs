// Copies the partners' agent context (`../agent-context/`: AGENTS.md, CLAUDE.md, skills/<name>/SKILL.md) into
// `public/agent-context/` so the site serves it at `/agent-context/`. The folder lives at the repository root because
// agents install the skills from there (a Claude Code plugin source, a sparse checkout); the copy is gitignored.
// Run before `astro dev` / `astro build` (package.json scripts).
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../agent-context/', import.meta.url));
const target = fileURLToPath(new URL('../public/agent-context/', import.meta.url));
if (!existsSync(source)) throw new Error(`sync-agent-context: ${source} is missing`);
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
