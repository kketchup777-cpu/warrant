import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { WarrantHarness } from '../fixtures/demo-world';
import { actionHandlers } from '../src/forge/actions';
import { ATTENTION_JQL } from '../src/forge/service';
import { CLASSIC_DRAFT, type Loose, seededOf, world } from './helpers';

function jiraSnapshot(h: WarrantHarness): string {
  return JSON.stringify(
    [...h.world.issues.values()].map((i) => ({ key: i.key, summary: i.summary, description: i.description, status: i.status, labels: i.labels, links: i.links, changelog: i.changelog.length })),
  );
}

describe('actions: case status, claim paths, explain', () => {
  test('caseStatus finds the only case without a project key', async () => {
    const h = await world();
    const r: Loose = await actionHandlers.caseStatus({}, h.depsFor('engineer'));
    assert.equal(r.ok, true);
    assert.equal(r.projectKey, 'AEB');
    assert.deepEqual(r.topClaim, { id: 'G1', text: 'AEB is acceptably safe in ODD-2', state: 'UNDEVELOPED' });
    assert.deepEqual(r.weakestLink, ['G1', 'G5']);
    assert.deepEqual(r.evidence, { supported: 9, total: 9 });
    assert.deepEqual(r.undeveloped, ['G5']);
    assert.deepEqual(r.needsAttention, []);
    assert.equal(r.jql, ATTENTION_JQL);
    assert.match(r.note, /not a safety verdict/);
  });

  test('caseStatus reads the project from the Rovo context', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    await h.world.userTransition('engineer', key, 'Reopened');
    const r: Loose = await actionHandlers.caseStatus({ context: { jira: { projectKey: 'aeb' } } }, h.depsFor('observer'));
    assert.equal(r.ok, true);
    assert.equal(r.projectKey, 'AEB');
    assert.equal(r.topClaim.state, 'UNSUPPORTED');
    assert.deepEqual(r.weakestLink, ['G1', 'G3', 'S2', 'Sn4']);
    assert.deepEqual(r.needsAttention.map((n: { node: string; issue: string }) => [n.node, n.issue]), [['Sn4', key]]);
  });

  test('caseStatus for an outsider is not visible', async () => {
    const h = await world();
    const r: Loose = await actionHandlers.caseStatus({ projectKey: 'AEB' }, h.depsFor('outsider'));
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'PROJECT_NOT_VISIBLE');
    const none: Loose = await actionHandlers.caseStatus({}, h.depsFor('outsider'));
    assert.equal(none.error.code, 'NO_CASE');
  });

  test('claimPaths explains a reopened HIL issue', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    await h.world.userTransition('engineer', key, 'Reopened');
    const r: Loose = await actionHandlers.claimPaths({ issueKey: key.toLowerCase() }, h.depsFor('engineer'));
    assert.equal(r.ok, true);
    assert.equal(r.issueKey, key);
    assert.equal(r.summary, 'HIL campaign R12');
    assert.equal(r.roles[0].sentence, 'Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1');
    assert.deepEqual(r.roles[0].path, ['Sn4', 'S2', 'G3', 'G1']);
  });

  test('claimPaths on an unrelated issue says so', async () => {
    const h = await world();
    const r: Loose = await actionHandlers.claimPaths({ context: { jira: { issueKey: 'AEB-2' } } }, h.depsFor('engineer'));
    assert.equal(r.ok, true);
    assert.deepEqual(r.roles, []);
    assert.match(r.message, /not bound to any element/);
  });

  test('claimPaths without an issue key is NEED_ISSUE', async () => {
    const h = await world();
    const r: Loose = await actionHandlers.claimPaths({}, h.depsFor('engineer'));
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'NEED_ISSUE');
  });

  test('explainNode G4 after the defeater reopens', async () => {
    const h = await world();
    const s = seededOf(h);
    await h.world.userTransition('engineer', s.defeaterKey, 'Reopened');
    const r: Loose = await actionHandlers.explainNode({ nodeId: 'G4' }, h.depsFor('engineer'));
    assert.equal(r.ok, true);
    assert.equal(r.state, 'DEFEATED');
    assert.equal(r.defeatedBy[0].key, s.defeaterKey);
    assert.equal(r.defeatedBy[0].summary, 'Phantom braking under overpass shadows');
    assert.equal(r.issue.key, s.claimKey);
    assert.equal(r.onWeakestLink, true);
    assert.deepEqual(r.path, ['G4', 'G1']);
  });

  test('explainNode on a context and on an unknown node', async () => {
    const h = await world();
    const ctx: Loose = await actionHandlers.explainNode({ nodeId: 'C2' }, h.depsFor('engineer'));
    assert.equal(ctx.state, 'CONTEXT');
    const r: Loose = await actionHandlers.explainNode({ nodeId: 'G99' }, h.depsFor('engineer'));
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'UNKNOWN_NODE');
    assert.match(r.error.message, /Elements: G1, C1, J1, G2/);
    const none: Loose = await actionHandlers.explainNode({}, h.depsFor('engineer'));
    assert.equal(none.error.code, 'NEED_NODE');
  });
});

describe('actions: lint loop', () => {
  test('invalid draft lists rules and a next step', async () => {
    const r: Loose = await actionHandlers.lintGsn({ yaml: CLASSIC_DRAFT });
    assert.equal(r.ok, false);
    assert.equal(r.errors, 5);
    assert.deepEqual([...new Set(r.violations.map((v: { rule: string }) => v.rule))].sort(), ['GSN-E01', 'GSN-E02', 'GSN-E03', 'GSN-E04', 'GSN-E05']);
    assert.match(r.summary, /^5 error\(s\): /);
    assert.match(r.nextStep, /Apply each violation's hint/);
  });

  test('applying hints step by step reaches 0 errors', async () => {
    const drafts = [CLASSIC_DRAFT];
    // Hints for E01 and E03 on G1: drop G2 from inContextOf, move C1 from supportedBy to inContextOf.
    drafts.push(drafts[drafts.length - 1].replace('  supportedBy: [S1, C1]\n  inContextOf: [G2]\n', '  supportedBy: [S1]\n  inContextOf: [C1]\n'));
    // Hint for E02 on Sn1: delete its supportedBy.
    drafts.push(drafts[drafts.length - 1].replace('  issue: BBW-7\n  supportedBy: [G4]\n', '  issue: BBW-7\n'));
    // Hint for E05 on the now disconnected G4: delete it.
    drafts.push(drafts[drafts.length - 1].replace('G4:\n  text: Loop back\n  supportedBy: [G2]\n', ''));
    // Hint for E05 on G3: mark it undeveloped.
    drafts.push(drafts[drafts.length - 1].replace('  text: Hazard H2 is mitigated\n', '  text: Hazard H2 is mitigated\n  undeveloped: true\n'));

    const errors: number[] = [];
    let last: Loose = null;
    for (const yaml of drafts) {
      last = await actionHandlers.lintGsn({ yaml });
      errors.push(last.errors);
      if (last.errors > 0) {
        for (const v of last.violations) assert.ok(v.hint, `${v.rule} has a hint`);
      }
    }
    assert.ok(errors.length >= 4);
    for (let i = 1; i < errors.length; i++) assert.ok(errors[i] < errors[i - 1], `errors did not fall: ${errors.join(' → ')}`);
    assert.equal(last.ok, true);
    assert.equal(last.errors, 0);
    assert.equal(last.warnings, 0);
    assert.match(last.summary, /^Well-formed: 6 elements, 0 errors/);
    assert.ok(!drafts[drafts.length - 1].includes('G4:'), 'G4 is gone');
  });

  test('empty draft is not ok', async () => {
    for (const payload of [{}, { yaml: '' }, { yaml: '   ' }, { yaml: 42 }]) {
      const r: Loose = await actionHandlers.lintGsn(payload);
      assert.equal(r.ok, false);
      assert.equal(r.errors, 1);
    }
  });

  test('actions never change Jira issues', async () => {
    const h = await world();
    const s = seededOf(h);
    await h.world.userTransition('engineer', s.reopenKey, 'Reopened');
    const before = jiraSnapshot(h);
    const deps = h.depsFor('engineer');
    assert.equal(((await actionHandlers.caseStatus({}, deps)) as Loose).ok, true);
    assert.equal(((await actionHandlers.claimPaths({ issueKey: s.reopenKey }, deps)) as Loose).ok, true);
    assert.equal(((await actionHandlers.explainNode({ nodeId: 'Sn4' }, deps)) as Loose).ok, true);
    assert.equal(((await actionHandlers.lintGsn({ yaml: CLASSIC_DRAFT })) as Loose).ok, false);
    assert.equal(jiraSnapshot(h), before);
  });
});
