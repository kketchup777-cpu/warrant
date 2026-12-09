/**
 * Judge story, end to end, through the REAL resolvers, trigger handlers and FakeJira events.
 * Prints one line per step and exits non-zero when any step's outcome differs from the description.
 *
 *   1. Seed the AEB sample as the project admin            → G1 UNDEVELOPED, 9/9 evidence supported
 *   2. An engineer reopens HIL campaign R12 (Sn4)           → G1 UNSUPPORTED via Sn4 → S2 → G3 → G1, JQL lists it
 *   3. The engineer moves it back to Done                   → STALE (changed after its review baseline)
 *   4. An independent assessor marks the reviewed baseline  → supported again, JQL empty
 *   5. Someone reopens the closed bug labelled defeater     → G4 DEFEATED although 9/9 evidence is green
 *   6. The bug is closed again                              → back to the honest UNDEVELOPED gap (G5)
 *   7. Reset sample                                         → only sample issues replaced, team issues untouched
 */

import { buildDemoWorld } from '../fixtures/demo-world';
import { handlers } from '../src/forge/resolvers';

const ATTENTION = ['UNSUPPORTED', 'STALE', 'DEFEATED'];
let failures = 0;

function step(n: number, label: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok' : 'FAIL'}: ${n}. ${label}: ${detail}`);
  if (!ok) failures += 1;
}

type MapData = { result: { rootState: string; path: string[]; evidenceSupported: number; evidenceTotal: number; verdict: { headline: string } }; svg: string };
type PanelData = { roles: Array<{ sentence: string }> };

const h = await buildDemoWorld();
const s = h.seeded;
if (!s) throw new Error('the demo world did not seed the sample');
const project = (accountId: string) => ({ accountId, extension: { project: { key: 'AEB' } } });
const issue = (accountId: string, key: string) => ({ accountId, extension: { issue: { key } } });
const map = async (who = 'observer'): Promise<MapData> => {
  const r = await handlers.getMap({}, project(who), h.depsFor(who));
  if (!r.ok) throw new Error(`getMap failed: ${r.error.code} ${r.error.message}`);
  return r.data as MapData;
};
const jql = () => h.world.searchByPropertyState(ATTENTION);

let m = await map('safety-lead');
step(1, 'seed', m.result.rootState === 'UNDEVELOPED' && m.result.evidenceSupported === 9 && jql().length === 0, `${m.result.verdict.headline} · ${m.result.evidenceSupported}/${m.result.evidenceTotal} · JQL ${jql().length} hits`);

await h.world.userTransition('engineer', s.reopenKey, 'Reopened');
m = await map();
const panel = await handlers.getPanel({}, issue('engineer', s.reopenKey), h.depsFor('engineer'));
const sentence = panel.ok ? (panel.data as PanelData).roles[0]?.sentence : '';
step(2, `reopen ${s.reopenKey}`, m.result.rootState === 'UNSUPPORTED' && m.result.path.join('>') === 'G1>G3>S2>Sn4' && jql().join() === s.reopenKey && sentence === 'Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1', `${m.result.verdict.headline} · panel: "${sentence}" · JQL ${jql().join(', ')}`);

await h.world.userTransition('engineer', s.reopenKey, 'Done');
m = await map();
step(3, `${s.reopenKey} back to Done`, m.result.rootState === 'STALE' && jql().join() === s.reopenKey, m.result.verdict.headline);

const reviewed = await handlers.markReviewed({}, issue('assessor', s.reopenKey), h.depsFor('assessor'));
m = await map();
step(4, 'independent review baseline', reviewed.ok && m.result.rootState === 'UNDEVELOPED' && jql().length === 0, `${m.result.verdict.headline} · JQL ${jql().length} hits`);

await h.world.userTransition('engineer', s.defeaterKey, 'Reopened');
m = await map();
step(5, `reopen defeater ${s.defeaterKey}`, m.result.rootState === 'UNSUPPORTED' && m.result.path.join('>') === 'G1>G4' && m.result.evidenceSupported === 9 && m.svg.includes('× defeated by') && jql().join() === s.claimKey, `${m.result.verdict.headline} · evidence ${m.result.evidenceSupported}/9 still green · JQL ${jql().join(', ')}`);

await h.world.userTransition('engineer', s.defeaterKey, 'Done');
m = await map();
step(6, 'close defeater', m.result.rootState === 'UNDEVELOPED' && jql().length === 0, m.result.verdict.headline);

const team = ['AEB-1', 'AEB-2', 'AEB-3'];
const reset = await handlers.resetSample({}, project('safety-lead'), h.depsFor('safety-lead'));
m = await map('safety-lead');
step(7, 'reset sample', reset.ok && team.every((k) => h.world.issue(k)) && !h.world.issue(s.reopenKey) && m.result.rootState === 'UNDEVELOPED', `team issues untouched: ${team.filter((k) => h.world.issue(k)).join(', ')} · old sample removed: ${!h.world.issue(s.reopenKey)}`);

if (failures) {
  console.error(`\nFAIL: ${failures} step(s) of the judge story did not behave as described`);
  process.exit(1);
}
console.log('OK: judge story: 7/7 steps behave as described');
