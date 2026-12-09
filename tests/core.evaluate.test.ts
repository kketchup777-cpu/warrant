import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEMO_TODAY } from '../fixtures/demo-world';
import { evaluateCase, isStale, pathToRoot, propertyFor, RANK } from '../src/core/evaluate';
import { parseGsn2x } from '../src/core/gsn2x';
import { AEB_AUTHOR, AEB_KEYS, aebSnapshot, aebYaml, atDay, buildAebSample } from '../src/core/sample';
import type { EvalConfig, EvidenceIssue, NodeState } from '../src/core/types';

const DAY = DEMO_TODAY;
const doc = () => parseGsn2x(aebYaml(AEB_KEYS)).doc;
const cfgFor = (day: string, assessors: string[] = []): EvalConfig => ({ baseline: atDay(day, 0, 8), assessors });

function snap(edit?: (byKey: Record<string, EvidenceIssue>) => void, day = DAY): EvidenceIssue[] {
  const list = aebSnapshot(day);
  if (edit) edit(Object.fromEntries(list.map((i) => [i.key, i])));
  return list;
}

const run = (issues: EvidenceIssue[], cfg: EvalConfig = cfgFor(DAY)) => evaluateCase(doc(), issues, cfg);
const reopen = (i: EvidenceIssue) => Object.assign(i, { status: 'Reopened', statusCategory: 'indeterminate' as const });
const states = (r: ReturnType<typeof run>) => Object.fromEntries(Object.entries(r.nodes).map(([k, v]) => [k, v.state]));

describe('evaluate: AEB sample', () => {
  test('all green is UNDEVELOPED via G5 with 9/9', () => {
    const r = run(snap());
    assert.equal(r.root, 'G1');
    assert.equal(r.rootState, 'UNDEVELOPED');
    assert.deepEqual(r.path, ['G1', 'G5']);
    assert.equal(r.cause, 'G5');
    assert.equal(r.evidenceTotal, 9);
    assert.equal(r.evidenceSupported, 9);
    assert.deepEqual(r.openDefeaters, []);
    for (const id of ['G2', 'G3', 'G4', 'S1', 'S2', 'S3']) assert.equal(r.nodes[id].state, 'SUPPORTED', id);
    assert.equal(r.nodes.C1, undefined, 'contexts carry no state');
  });

  test('reopened HIL evidence is UNSUPPORTED along G3 and S2', () => {
    const r = run(snap((k) => reopen(k['AEB-14'])));
    assert.equal(r.rootState, 'UNSUPPORTED');
    assert.deepEqual(r.path, ['G1', 'G3', 'S2', 'Sn4']);
    assert.equal(r.cause, 'Sn4');
    assert.equal(r.evidenceSupported, 8);
    assert.match(r.verdict.detail, /undermines 3 claims up to G1: S2 → G3 → G1/);
    assert.match(r.verdict.detail, /was reopened/);
    assert.match(r.verdict.headline, /no longer holds/);
  });

  test('In Progress evidence says it is not Done', () => {
    const r = run(snap((k) => Object.assign(k['AEB-14'], { status: 'In Progress', statusCategory: 'indeterminate' })));
    assert.equal(r.nodes.Sn4.state, 'UNSUPPORTED');
    assert.match(r.nodes.Sn4.reason, /is In Progress, not Done/);
    assert.match(r.verdict.detail, /is In Progress, not Done/);
  });

  test('change after the review baseline is STALE', () => {
    const r = run(snap((k) => (k['AEB-14'].lastTrackedChange = atDay(DAY, 0, 9))));
    assert.equal(r.nodes.Sn4.state, 'STALE');
    assert.equal(r.rootState, 'STALE');
    assert.deepEqual(r.path, ['G1', 'G3', 'S2', 'Sn4']);
    assert.match(r.verdict.headline, /evidence Sn4 changed after review/);
  });

  test('change equal to or before the baseline is not stale', () => {
    const equal = run(snap((k) => (k['AEB-14'].lastTrackedChange = k['AEB-14'].review?.baselineChange)));
    assert.equal(equal.nodes.Sn4.state, 'SUPPORTED');
    const before = run(snap((k) => (k['AEB-14'].lastTrackedChange = atDay(DAY, -30))));
    assert.equal(before.nodes.Sn4.state, 'SUPPORTED');
  });

  test('without a review record the case baseline decides', () => {
    const issues = snap((k) => {
      delete k['AEB-14'].review;
    });
    const changed = issues.find((i) => i.key === 'AEB-14') as EvidenceIssue;
    assert.equal(isStale(changed, { baseline: atDay(DAY, -20), assessors: [] }), true);
    assert.equal(isStale(changed, { baseline: atDay(DAY, 0), assessors: [] }), false);
    assert.equal(run(issues, { baseline: atDay(DAY, -20), assessors: [] }).nodes.Sn4.state, 'STALE');
    assert.equal(run(issues, { baseline: atDay(DAY, 0), assessors: [] }).nodes.Sn4.state, 'SUPPORTED');
  });

  test('open defeater on the claim issue defeats G4 even with all evidence green', () => {
    const r = run(snap((k) => reopen(k['AEB-31'])));
    assert.equal(r.nodes.G4.state, 'DEFEATED');
    assert.deepEqual(r.nodes.G4.defeatedBy, ['AEB-31']);
    assert.equal(r.rootState, 'UNSUPPORTED');
    assert.deepEqual(r.path, ['G1', 'G4']);
    assert.equal(r.evidenceSupported, r.evidenceTotal);
    assert.deepEqual(r.openDefeaters, ['AEB-31']);
    assert.match(r.verdict.headline, /claim G4 is defeated by an open bug/);
    assert.match(r.verdict.detail, /even though all 9 evidence items are green/);
    assert.equal(r.nodes.S3.state, 'SUPPORTED', 'the defeat stays on the claim');
  });

  test('closed defeater does nothing', () => {
    const r = run(snap());
    assert.equal(r.nodes.G4.state, 'SUPPORTED');
    assert.deepEqual(r.nodes.G4.defeatedBy, []);
  });

  test('defeater named by a warrant label needs no link', () => {
    const extra: EvidenceIssue = { key: 'AEB-40', summary: 'Latency spike', status: 'To Do', statusCategory: 'new', labels: ['defeater', 'warrant:G7'], links: [] };
    const r = run([...snap(), extra]);
    assert.equal(r.nodes.G7.state, 'DEFEATED');
    assert.deepEqual(r.nodes.G7.defeatedBy, ['AEB-40']);
    assert.equal(r.nodes.S1.state, 'UNSUPPORTED');
    assert.equal(r.nodes.G2.state, 'UNSUPPORTED');
  });

  test('defeater can hit a Solution through its issue', () => {
    const extra: EvidenceIssue = { key: 'AEB-41', summary: 'Rig HB-3 miscalibrated', status: 'To Do', statusCategory: 'new', labels: ['defeater'], links: ['AEB-14'] };
    const r = run([...snap(), extra]);
    assert.equal(r.nodes.Sn4.state, 'DEFEATED');
    assert.equal(r.nodes.S2.state, 'UNSUPPORTED');
    assert.deepEqual(r.path, ['G1', 'G3', 'S2', 'Sn4']);
    assert.equal(r.evidenceSupported, 8);
  });

  test('defeater label without the defeater tag is ignored', () => {
    const extra: EvidenceIssue = { key: 'AEB-42', summary: 'Plain bug', status: 'To Do', statusCategory: 'new', labels: ['bug'], links: ['AEB-4'] };
    assert.equal(run([...snap(), extra]).nodes.G4.state, 'SUPPORTED');
  });
});

describe('evaluate: ASIL D independence', () => {
  test('reviewer who is the author fails I3', () => {
    const r = run(snap((k) => ((k['AEB-16'].review as { reviewer: string }).reviewer = AEB_AUTHOR)));
    const sn6 = r.nodes.Sn6;
    assert.equal(sn6.state, 'UNSUPPORTED');
    assert.match(sn6.reason, /reviewed by its own author/);
    assert.ok(sn6.independence?.required && !sn6.independence.ok);
    assert.deepEqual(r.path, ['G1', 'G3', 'S2', 'Sn6']);
    assert.match(r.verdict.detail, /independence/);
  });

  test('independent reviewer passes', () => {
    const sn6 = run(snap()).nodes.Sn6;
    assert.equal(sn6.state, 'SUPPORTED');
    assert.ok(sn6.independence?.required && sn6.independence.ok && sn6.independence.level === 'I3');
  });

  test('no review record fails with no recorded reviewer', () => {
    const r = run(snap((k) => delete k['AEB-16'].review));
    assert.equal(r.nodes.Sn6.state, 'UNSUPPORTED');
    assert.match(r.nodes.Sn6.reason, /no recorded reviewer/);
  });

  test('reviewer missing from a configured assessor list fails', () => {
    const r = run(snap(), cfgFor(DAY, ['acc-someone-else']));
    assert.equal(r.nodes.Sn6.state, 'UNSUPPORTED');
    assert.match(r.nodes.Sn6.reason, /not on the independent-assessor list/);
    assert.equal(r.nodes.Sn4.state, 'SUPPORTED', 'only the I3 element is affected');
  });

  test('reviewer on the assessor list passes', () => {
    const r = run(snap(), cfgFor(DAY, ['acc-m-okafor']));
    assert.equal(r.nodes.Sn6.state, 'SUPPORTED');
  });
});

describe('evaluate: evidence and propagation', () => {
  test('missing evidence issue is UNSUPPORTED', () => {
    const r = run(snap().filter((i) => i.key !== 'AEB-14'));
    assert.equal(r.nodes.Sn4.state, 'UNSUPPORTED');
    assert.match(r.nodes.Sn4.reason, /not found/);
    assert.match(r.verdict.detail, /not found or is not visible/);
  });

  test('unbound Solution is UNSUPPORTED', () => {
    const d = doc();
    d.byId.Sn4.issue = undefined;
    const r = evaluateCase(d, snap(), cfgFor(DAY));
    assert.equal(r.nodes.Sn4.state, 'UNSUPPORTED');
    assert.match(r.nodes.Sn4.reason, /not bound/);
  });

  test('one bad child makes every ancestor bad', () => {
    const r = run(snap((k) => reopen(k['AEB-11'])));
    for (const id of ['Sn1', 'G6', 'S1', 'G2', 'G1']) assert.equal(r.nodes[id].state, 'UNSUPPORTED', id);
    assert.equal(r.nodes.G7.state, 'SUPPORTED');
    assert.deepEqual(r.path, ['G1', 'G2', 'S1', 'G6', 'Sn1']);
  });

  test('worst child wins by rank', () => {
    const r = run(
      snap((k) => {
        k['AEB-12'].lastTrackedChange = atDay(DAY, 0, 9); // Sn2 stale under G7
        reopen(k['AEB-15']); // Sn5 unsupported under S2
      }),
    );
    assert.equal(r.nodes.G7.state, 'STALE');
    assert.equal(r.nodes.G2.state, 'STALE');
    assert.equal(r.nodes.G3.state, 'UNSUPPORTED');
    assert.equal(r.rootState, 'UNSUPPORTED');
    assert.deepEqual(r.path, ['G1', 'G3', 'S2', 'Sn5']);
    assert.ok(RANK.DEFEATED > RANK.UNSUPPORTED && RANK.UNSUPPORTED > RANK.STALE && RANK.STALE > RANK.UNDEVELOPED && RANK.UNDEVELOPED > RANK.SUPPORTED);
  });

  test('seeding on different days gives the same states', () => {
    const results: Array<Record<string, NodeState>> = [];
    for (const day of ['2027-01-05', '2027-02-03']) {
      assert.equal(buildAebSample(day).seededOn, day);
      const r = evaluateCase(doc(), aebSnapshot(day), cfgFor(day));
      assert.equal(r.rootState, 'UNDEVELOPED');
      assert.equal(r.evidenceSupported, 9);
      assert.ok(!Object.values(r.nodes).some((n) => n.state === 'STALE'));
      results.push(states(r));
    }
    assert.deepEqual(results[0], results[1]);
  });

  test('sample builder rejects a malformed day', () => {
    assert.throws(() => buildAebSample('2027-1-5'), /YYYY-MM-DD/);
    assert.throws(() => buildAebSample('yesterday'), /YYYY-MM-DD/);
  });

  test('sample has 11 issues with one closed defeater', () => {
    const s = buildAebSample(DAY);
    assert.equal(s.issues.length, 11);
    assert.deepEqual(s.issues.filter((i) => i.kind === 'evidence').length, 9);
    const d1 = s.issues.find((i) => i.kind === 'defeater');
    assert.equal(d1?.target, 'done');
    assert.deepEqual(d1?.linksTo, ['G4']);
  });

  test('property depth and path to root', () => {
    const d = doc();
    const r = run(snap());
    assert.deepEqual(propertyFor(d, r, 'Sn4'), { state: 'SUPPORTED', topClaim: 'G1', pathDepth: 3 });
    assert.deepEqual(propertyFor(d, r, 'G4'), { state: 'SUPPORTED', topClaim: 'G1', pathDepth: 1 });
    assert.deepEqual(pathToRoot(d, 'Sn4'), ['Sn4', 'S2', 'G3', 'G1']);
    assert.deepEqual(pathToRoot(d, 'C2'), ['C2', 'S2', 'G3', 'G1']);
    assert.deepEqual(pathToRoot(d, 'G1'), ['G1']);
  });
});
