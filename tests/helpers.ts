/** Shared helpers for the offline suite (not a test file itself). */

import assert from 'node:assert/strict';

import { buildDemoWorld, type WarrantHarness } from '../fixtures/demo-world';
import { handlers, type ResolverContext, type ResolverName, type ResolverResult } from '../src/forge/resolvers';
import type { SeedResult } from '../src/forge/sample';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;

export const ATTENTION_STATES = ['UNSUPPORTED', 'STALE', 'DEFEATED'];

export function projectCtx(accountId?: string, projectKey = 'AEB'): ResolverContext {
  return { ...(accountId ? { accountId } : {}), extension: { project: { key: projectKey } } };
}

export function issueCtx(accountId: string | undefined, issueKey: string): ResolverContext {
  return { ...(accountId ? { accountId } : {}), extension: { issue: { key: issueKey } } };
}

export async function world(opts: { today?: string; seed?: boolean } = {}) {
  return buildDemoWorld(opts);
}

export function seededOf(h: WarrantHarness): SeedResult {
  assert.ok(h.seeded, 'the demo world should be seeded');
  return h.seeded;
}

/** Calls a resolver handler with a project context as `accountId`. */
export function onProject(h: WarrantHarness, name: ResolverName, accountId: string, payload: unknown = {}) {
  return handlers[name](payload, projectCtx(accountId), h.depsFor(accountId));
}

/** Calls a resolver handler with an issue context as `accountId`. */
export function onIssue(h: WarrantHarness, name: ResolverName, accountId: string, issueKey: string, payload: unknown = {}) {
  return handlers[name](payload, issueCtx(accountId, issueKey), h.depsFor(accountId));
}

export function okData(r: ResolverResult): Loose {
  if (!r.ok) assert.fail(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.data as Loose;
}

export function errCode(r: ResolverResult): string {
  assert.equal(r.ok, false, 'expected the call to fail');
  return r.ok ? '' : r.error.code;
}

export async function mapOf(h: WarrantHarness, accountId = 'safety-lead') {
  return okData(await onProject(h, 'getMap', accountId));
}

export async function panelOf(h: WarrantHarness, issueKey: string, accountId = 'safety-lead') {
  return okData(await onIssue(h, 'getPanel', accountId, issueKey));
}

export function prop(h: WarrantHarness, key: string): Loose {
  return h.world.property(key);
}

export function attention(h: WarrantHarness): string[] {
  return h.world.searchByPropertyState(ATTENTION_STATES);
}

export const CLASSIC_DRAFT = `G1:
  text: Brake-by-wire is acceptably safe
  supportedBy: [S1, C1]
  inContextOf: [G2]
C1:
  text: Vehicle platform P7
S1:
  text: Argue over each hazard
  supportedBy: [G2, G3]
G2:
  text: Hazard H1 is mitigated
  supportedBy: [Sn1]
G3:
  text: Hazard H2 is mitigated
Sn1:
  text: HIL report
  issue: BBW-7
  supportedBy: [G4]
G4:
  text: Loop back
  supportedBy: [G2]
`;

export const CLASSIC_FIXED = `G1:
  text: Brake-by-wire is acceptably safe
  supportedBy: [S1]
  inContextOf: [C1]
C1:
  text: Vehicle platform P7
S1:
  text: Argue over each hazard
  supportedBy: [G2, G3]
G2:
  text: Hazard H1 is mitigated
  supportedBy: [Sn1]
G3:
  text: Hazard H2 is mitigated
  undeveloped: true
Sn1:
  text: HIL report
  issue: BBW-7
`;
