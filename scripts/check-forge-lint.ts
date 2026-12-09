/**
 * Check: the real `forge lint` reports 0 errors and 0 warnings.
 *
 * Our own manifest checks encode what we believe Forge requires; `forge lint` is what Forge actually
 * requires. It looks the app id up online (read-only: nothing is registered, deployed or installed).
 * Warrant is registered, so the repository is linted in place. In a fork that carries the placeholder
 * id `ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000`, set WARRANT_LINT_APP_ID to an app
 * you registered and this check lints a staged copy whose only change is the app id.
 *
 * SKIP only when the Forge CLI is not installed.
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = join(import.meta.dirname, '..');
const PLACEHOLDER = 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000';

function findForge(): string | null {
  for (const c of [process.env.FORGE_BIN, '/opt/homebrew/bin/forge', '/usr/local/bin/forge']) if (c && existsSync(c)) return c;
  try {
    return execFileSync('which', ['forge'], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

/** The Forge CLI supports Node 22/24 only; prefer a supported node on PATH when installed. */
function supportedNodeDir(): string | null {
  for (const dir of ['/opt/homebrew/opt/node@24/bin', '/usr/local/opt/node@24/bin', '/opt/homebrew/opt/node@22/bin', '/usr/local/opt/node@22/bin']) {
    if (existsSync(join(dir, 'node'))) return dir;
  }
  return null;
}

const forge = findForge();
if (!forge) {
  console.log('SKIP: forge CLI not installed; the platform schema was not checked (npm install -g @forge/cli).');
  process.exit(0);
}

for (const dir of ['build/map', 'build/panel']) {
  if (!existsSync(join(repoRoot, dir, 'index.html'))) {
    console.error(`FAIL: ${dir}/index.html is missing; run \`npm run build:ui\` first.`);
    process.exit(1);
  }
}

const manifest = readFileSync(join(repoRoot, 'manifest.yml'), 'utf8');
let cwd = repoRoot;
let staged: string | null = null;
let note = 'linted the repository in place';
if (manifest.includes(PLACEHOLDER)) {
  const raw = process.env.WARRANT_LINT_APP_ID?.trim();
  if (!raw) {
    console.error('FAIL: manifest.yml has the placeholder app id. Register the app (forge register) or set WARRANT_LINT_APP_ID.');
    process.exit(1);
  }
  const appId = raw.startsWith('ari:') ? raw : `ari:cloud:ecosystem::app/${raw}`;
  staged = mkdtempSync(join(tmpdir(), 'warrant-lint-'));
  for (const entry of ['package.json', 'tsconfig.json', 'src', 'prompts', 'build']) cpSync(join(repoRoot, entry), join(staged, entry), { recursive: true });
  symlinkSync(join(repoRoot, 'node_modules'), join(staged, 'node_modules'));
  writeFileSync(join(staged, 'manifest.yml'), manifest.replace(PLACEHOLDER, appId));
  cwd = staged;
  note = `linted a staged copy with app.id ${appId}`;
}

const env = { ...process.env };
const nodeDir = supportedNodeDir();
if (nodeDir) env.PATH = `${nodeDir}:${env.PATH ?? ''}`;

let output = '';
let status = 0;
try {
  output = execFileSync(forge, ['lint', '--non-interactive'], { cwd, env, encoding: 'utf8', stdio: 'pipe' });
} catch (error) {
  const e = error as { stdout?: string; stderr?: string; status?: number };
  output = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  status = e.status ?? 1;
} finally {
  if (staged) rmSync(staged, { recursive: true, force: true });
}

const summary = /(\d+) issues? \(([^)]+)\)/.exec(output);
const clean = /No issues found/i.test(output);
if (!summary && !clean) {
  console.error(output.trim().split('\n').slice(-20).join('\n'));
  console.error(`\nFAIL: forge lint did not produce a report (exit ${status})`);
  process.exit(1);
}
const counts = summary?.[2] ?? '';
const errors = Number(/(\d+) errors?/.exec(counts)?.[1] ?? 0);
const warnings = Number(/(\d+) warnings?/.exec(counts)?.[1] ?? 0);
if (errors > 0 || warnings > 0) {
  console.error(output.trim().split('\n').slice(-30).join('\n'));
  console.error(`\nFAIL: forge lint reported ${errors} error(s) and ${warnings} warning(s)`);
  process.exit(1);
}
console.log(`OK: forge lint reports 0 errors, 0 warnings (${note}${nodeDir ? `; node from ${nodeDir}` : ''})`);
