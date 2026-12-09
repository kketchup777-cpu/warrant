import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { handleSweep } from '../src/forge/events';
import { attention, CLASSIC_DRAFT, errCode, mapOf, okData, onIssue, onProject, panelOf, prop, seededOf, world } from './helpers';

const lastHandled = (h: Awaited<ReturnType<typeof world>>) => h.handled[h.handled.length - 1];

describe('service: map and seed', () => {
  test('seeded map is UNDEVELOPED with 9/9', async () => {
    const h = await world();
    const m = await mapOf(h);
    assert.equal(m.hasCase, true);
    assert.equal(m.canAdmin, true);
    assert.equal(m.result.rootState, 'UNDEVELOPED');
    assert.deepEqual(m.result.path, ['G1', 'G5']);
    assert.equal(m.result.evidenceSupported, 9);
    assert.equal(m.result.evidenceTotal, 9);
    assert.ok(m.svg.startsWith('<svg'));
    assert.ok(m.downloadSvg.includes('id="banner"'));
    assert.equal(m.mode, 'fit');
    assert.equal(Object.keys(m.explanations).length, 25);
    assert.equal(m.case.elements, 25);
    assert.deepEqual(m.attention, []);
    assert.deepEqual(m.missing, []);
    assert.equal(m.indexError, null);
  });

  test('seed uses keys Jira returned, after pre-existing work', async () => {
    const h = await world();
    const s = seededOf(h);
    assert.equal(s.newlyCreated.issues, 11);
    assert.equal(s.newlyCreated.links, 1);
    assert.equal(s.issues.G4, 'AEB-4');
    assert.equal(s.reopenKey, s.issues.Sn4);
    assert.equal(h.world.issue(s.reopenKey)?.summary, 'HIL campaign R12');
    assert.equal(h.world.issue(s.defeaterKey)?.status, 'Done');
    assert.equal(h.world.issue(s.claimKey)?.status, 'To Do');
    assert.equal(h.world.issue(s.issues.Sn4)?.reporter.accountId, 'app-warrant');
  });

  test('seeding twice creates nothing and keeps review baselines', async () => {
    const h = await world();
    const s = seededOf(h);
    const keys = Object.values(s.issues);
    const before = [];
    for (const k of keys) before.push(await h.store.getReview(k));
    h.world.tick(60);
    const again = okData(await onProject(h, 'seedSample', 'safety-lead'));
    assert.deepEqual(again.seeded.newlyCreated, { issues: 0, links: 0, transitions: 0 });
    assert.deepEqual(again.seeded.issues, s.issues);
    const after = [];
    for (const k of keys) after.push(await h.store.getReview(k));
    assert.deepEqual(after, before);
    assert.equal(h.world.issues.size, 3 + 11);
  });

  test('seed writes a SUPPORTED property on all 10 bound issues', async () => {
    const h = await world();
    const s = seededOf(h);
    const bound = Object.entries(s.issues).filter(([ref]) => ref !== 'D1');
    assert.equal(bound.length, 10);
    for (const [ref, key] of bound) {
      const p = prop(h, key);
      assert.equal(p.state, 'SUPPORTED', ref);
      assert.equal(p.topClaim, 'G1', ref);
    }
    assert.equal(prop(h, s.issues.Sn4).pathDepth, 3);
    assert.equal(prop(h, s.issues.G4).pathDepth, 1);
    assert.equal(prop(h, s.defeaterKey), undefined);
    assert.deepEqual(attention(h), []);
  });
});

describe('service: live evidence changes', () => {
  test('reopen, Done, review cycle moves the property', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    await h.world.userTransition('engineer', key, 'Reopened');
    assert.deepEqual(lastHandled(h).result, { handled: true, recomputed: 1 });
    assert.equal(prop(h, key).state, 'UNSUPPORTED');
    assert.deepEqual(attention(h), [key]);

    await h.world.userTransition('engineer', key, 'Done');
    assert.equal(prop(h, key).state, 'STALE');
    assert.deepEqual(attention(h), [key]);

    okData(await onIssue(h, 'markReviewed', 'assessor', key));
    assert.equal(prop(h, key).state, 'SUPPORTED');
    assert.deepEqual(attention(h), []);
    assert.equal((await h.store.getReview(key))?.reviewer, 'assessor');
  });

  test('editing the description after review makes it STALE', async () => {
    const h = await world();
    const key = seededOf(h).issues.Sn5;
    await h.world.userEditDescription('engineer', key, 'Track runs repeated with new tyres.');
    assert.equal(prop(h, key).state, 'STALE');
    const m = await mapOf(h);
    assert.equal(m.result.rootState, 'STALE');
    assert.deepEqual(m.attention.map((a: { node: string }) => a.node), ['Sn5']);
  });

  test('a comment does not make evidence stale', async () => {
    const h = await world();
    const key = seededOf(h).issues.Sn5;
    await h.world.userComment('engineer', key);
    assert.equal(lastHandled(h).eventType, 'avi:jira:updated:issue');
    assert.equal(prop(h, key).state, 'SUPPORTED');
    assert.equal((await mapOf(h)).result.rootState, 'UNDEVELOPED');
  });

  test('reopening the defeater defeats G4; unlinking restores it', async () => {
    const h = await world();
    const s = seededOf(h);
    await h.world.userTransition('engineer', s.defeaterKey, 'Reopened');
    assert.equal(prop(h, s.claimKey).state, 'DEFEATED');
    assert.deepEqual(attention(h), [s.claimKey]);
    const m = await mapOf(h);
    assert.deepEqual(m.result.openDefeaters, [s.defeaterKey]);
    assert.equal(m.result.evidenceSupported, 9);

    await h.world.userUnlink('engineer', s.defeaterKey, s.claimKey);
    assert.equal(lastHandled(h).eventType, 'avi:jira:deleted:issuelink');
    assert.equal(prop(h, s.claimKey).state, 'SUPPORTED');
    assert.deepEqual(attention(h), []);
  });

  test('dropped event: the map is still right and repairs the property', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    h.world.dropNextEvents(1);
    await h.world.userTransition('engineer', key, 'Reopened');
    assert.equal(h.world.dropped.length, 1);
    assert.equal(prop(h, key).state, 'SUPPORTED', 'index is behind');
    const m = await mapOf(h, 'observer');
    assert.equal(m.result.rootState, 'UNSUPPORTED');
    assert.deepEqual(m.result.path, ['G1', 'G3', 'S2', 'Sn4']);
    assert.equal(prop(h, key).state, 'UNSUPPORTED', 'reading repaired the index');
  });

  test('sweep forces every property', async () => {
    const h = await world();
    const s = seededOf(h);
    delete h.world.issue(s.issues.Sn1)?.properties.warrant;
    h.world.dropNextEvents(1);
    await h.world.userTransition('engineer', s.issues.Sn2, 'Reopened');
    const r = await handleSweep(h.appDeps);
    assert.deepEqual(r, { cases: 1, written: 10, failed: 0 });
    assert.equal(prop(h, s.issues.Sn1).state, 'SUPPORTED');
    assert.equal(prop(h, s.issues.Sn2).state, 'UNSUPPORTED');
  });
});

describe('service: import, lint, reset, outage', () => {
  test('import replaces the case and drops old properties', async () => {
    const h = await world();
    const s = seededOf(h);
    const yaml = `module:\n  name: HIL only\nG1:\n  text: Late braking is controlled\n  supportedBy: [Sn1]\nSn1:\n  text: HIL campaign\n  issue: ${s.issues.Sn4}\n`;
    const m = okData(await onProject(h, 'importCase', 'safety-lead', { yaml }));
    assert.equal(m.case.source, 'import');
    assert.equal(m.case.title, 'HIL only safety case');
    assert.equal(m.case.elements, 2);
    assert.equal(m.result.rootState, 'SUPPORTED');
    assert.deepEqual(prop(h, s.issues.Sn4), { state: 'SUPPORTED', topClaim: 'G1', pathDepth: 1 });
    for (const ref of ['G4', 'Sn1', 'Sn2', 'Sn3', 'Sn5', 'Sn6', 'Sn7', 'Sn8', 'Sn9']) assert.equal(prop(h, s.issues[ref]), undefined, ref);
    assert.deepEqual((await h.store.getCase('AEB'))?.boundKeys, [s.issues.Sn4]);
  });

  test('import with lint errors is CASE_INVALID with diagnostics', async () => {
    const h = await world();
    const r = await onProject(h, 'importCase', 'safety-lead', { yaml: CLASSIC_DRAFT });
    assert.equal(errCode(r), 'CASE_INVALID');
    const details = (r as { error: { details: { diagnostics: Array<{ rule: string }> } } }).error.details;
    assert.equal(details.diagnostics.length, 5);
    assert.equal((await h.store.getCase('AEB'))?.source, 'sample', 'stored case untouched');
  });

  test('lintDraft resolver reports errors without storing anything', async () => {
    const h = await world();
    const bad = okData(await onProject(h, 'lintDraft', 'observer', { yaml: CLASSIC_DRAFT }));
    assert.equal(bad.ok, false);
    assert.equal(bad.errors, 5);
    const empty = okData(await onProject(h, 'lintDraft', 'observer', {}));
    assert.equal(empty.ok, false);
    assert.equal(empty.diagnostics[0].rule, 'GSN-P01');
    const huge = okData(await onProject(h, 'lintDraft', 'observer', { yaml: 'G1:\n  text: x\n' + '#'.repeat(70_000) }));
    assert.match(huge.diagnostics[0].message, /limit is 65536/);
  });

  test('reset deletes only sample issues and seeds fresh keys', async () => {
    const h = await world();
    const old = seededOf(h);
    await h.world.userTransition('engineer', old.reopenKey, 'Reopened');
    const r = okData(await onProject(h, 'resetSample', 'safety-lead'));
    for (const k of ['AEB-1', 'AEB-2', 'AEB-3']) assert.ok(h.world.issue(k), `${k} survives`);
    for (const k of Object.values(old.issues)) assert.equal(h.world.issue(k), undefined, `${k} deleted`);
    assert.equal(r.seeded.removed.issues, 11);
    assert.equal(r.seeded.removed.reviews, 9);
    assert.equal(r.seeded.newlyCreated.issues, 11);
    assert.equal(r.seeded.issues.G4, 'AEB-15');
    assert.notEqual(r.seeded.reopenKey, old.reopenKey);
    assert.equal(r.map.result.rootState, 'UNDEVELOPED');
    assert.deepEqual(attention(h), []);
  });

  test('Jira outage is JIRA_UNAVAILABLE, never green', async () => {
    const h = await world();
    h.world.failNext.add('getEvidence');
    assert.equal(errCode(await onProject(h, 'getMap', 'safety-lead')), 'JIRA_UNAVAILABLE');
    h.world.failNext.add('searchOpenDefeaters');
    assert.equal(errCode(await onProject(h, 'getMap', 'safety-lead')), 'JIRA_UNAVAILABLE');
    assert.equal((await mapOf(h)).result.rootState, 'UNDEVELOPED', 'recovers on the next read');
  });
});

describe('service: issue panel roles', () => {
  test('supporting evidence sentence', async () => {
    const h = await world();
    const p = await panelOf(h, seededOf(h).reopenKey);
    assert.equal(p.roles.length, 1);
    assert.equal(p.roles[0].sentence, 'Supports 3 claims up to G1: Sn4 → S2 → G3 → G1');
    assert.equal(p.canMarkReviewed, true);
    assert.equal(p.review.reviewer, 'you');
  });

  test('reopened evidence sentence', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    await h.world.userTransition('engineer', key, 'Reopened');
    const p = await panelOf(h, key);
    assert.equal(p.roles[0].state, 'UNSUPPORTED');
    assert.equal(p.roles[0].sentence, 'Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1');
    assert.equal(p.canMarkReviewed, false);
    assert.match(p.markReviewedReason, /Move .* to Done/);
  });

  test('open defeater sentence', async () => {
    const h = await world();
    const s = seededOf(h);
    await h.world.userTransition('engineer', s.defeaterKey, 'Reopened');
    const p = await panelOf(h, s.defeaterKey);
    assert.equal(p.issue.isDefeater, true);
    assert.equal(p.roles.length, 1);
    assert.equal(p.roles[0].kind, 'defeater');
    assert.equal(p.roles[0].sentence, 'Defeats G4 and undermines 1 claim up to G1: G4 → G1');
    const claim = await panelOf(h, s.claimKey);
    assert.equal(claim.roles[0].state, 'DEFEATED');
    assert.deepEqual(claim.roles[0].defeatedBy, [s.defeaterKey]);
  });
});
