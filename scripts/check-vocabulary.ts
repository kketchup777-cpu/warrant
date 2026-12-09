/**
 * Check: vocabulary hygiene. Warrant speaks safety-assurance language only (safety case, claim,
 * strategy, solution, defeater, assessor, weakest link, stale, unsupported). Four words that belong
 * to our other entries must not appear in UI copy, prompts, docs, the manifest or identifiers.
 *
 * The words are assembled from fragments so this file does not trip its own scan. JavaScript's
 * built-in asynchronous type (`Promise<`, `Promise.all`) is the language, not our vocabulary, and is skipped.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const repoRoot = join(import.meta.dirname, '..');
const WORDS = [['ga', 'te'], ['fen', 'ce'], ['dri', 'ft'], ['prom', 'ise']].map((p) => p.join(''));
const pattern = new RegExp(`\\b(${WORDS.join('|')})(s|d|r|ing|ed)?\\b`, 'gi');
const TEXT = new Set(['.ts', '.js', '.mjs', '.json', '.md', '.css', '.html', '.yml', '.yaml', '.svg', '.txt', '.sh']);
const ROOTS = ['src', 'review', 'prompts', 'fixtures', 'scripts', 'tests', 'docs', 'manifest.yml', 'README.md', 'PRIVACY.md', 'skill.md', 'eval.sh', 'package.json'];

function walk(path: string): string[] {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return [];
  }
  if (stat.isFile()) return [path];
  if (path.endsWith('node_modules')) return [];
  return readdirSync(path).flatMap((entry) => walk(join(path, entry)));
}

const findings: string[] = [];
let scanned = 0;
for (const root of ROOTS) {
  for (const file of walk(join(repoRoot, root))) {
    if (!TEXT.has(extname(file))) continue;
    const rel = relative(repoRoot, file).split('\\').join('/');
    scanned += 1;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const cleaned = line.replace(/\bPromise(?=\s*[<.(])/g, '');
      for (const m of cleaned.matchAll(pattern)) findings.push(`${rel}:${i + 1}: "${m[0]}"`);
    });
  }
}

if (findings.length) {
  for (const f of findings.slice(0, 40)) console.error(`VOCABULARY ${f}`);
  console.error(`\nFAIL: ${findings.length} use(s) of words reserved for other entries`);
  process.exit(1);
}
console.log(`OK: ${scanned} file(s) scanned; safety-assurance vocabulary only`);
