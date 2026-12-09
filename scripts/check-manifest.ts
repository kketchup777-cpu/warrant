/**
 * Check: manifest.yml keeps Warrant's invariants: exactly three scopes, no egress configuration,
 * the warrant-index entity property, both triggers and the hourly sweep, four GET actions shared
 * by rovo:mcp and the Safety Case Assessor agent, and every handler an exported function.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { manifestFindings } from './lib/manifest-invariants';

const repoRoot = join(import.meta.dirname, '..');
const findings = await manifestFindings(readFileSync(join(repoRoot, 'manifest.yml'), 'utf8'), repoRoot);
if (findings.length > 0) {
  for (const f of findings) console.error(`MANIFEST ${f}`);
  console.error(`\nFAIL: ${findings.length} manifest invariant(s) broken`);
  process.exit(1);
}
console.log('OK: manifest invariants hold (3 scopes, entity property, triggers + sweep, 4 GET actions on rovo:mcp + agent, handlers exported)');
