import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { handlers } from '../src/forge/resolvers';
import { CLASSIC_FIXED, errCode, issueCtx, mapOf, okData, onIssue, onProject, panelOf, prop, seededOf, world } from './helpers';

describe('permissions: roles', () => {
  test('observer can read the map and the panel', async () => {
    const h = await world();
    const m = await mapOf(h, 'observer');
    assert.equal(m.canAdmin, false);
    assert.equal(m.result.rootState, 'UNDEVELOPED');
    const p = await panelOf(h, seededOf(h).reopenKey, 'observer');
    assert.equal(p.canEdit, false);
    assert.equal(p.canMarkReviewed, false);
    assert.equal(p.review.reviewer, 'a different Jira account');
  });

  test('observer cannot record a review', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    const before = await h.store.getReview(key);
    assert.equal(errCode(await onIssue(h, 'markReviewed', 'observer', key)), 'NO_EDIT_PERMISSION');
    assert.deepEqual(await h.store.getReview(key), before);
  });

  test('observer cannot seed, reset or import', async () => {
    const h = await world();
    const before = h.world.issues.size;
    assert.equal(errCode(await onProject(h, 'seedSample', 'observer')), 'NOT_PROJECT_ADMIN');
    assert.equal(errCode(await onProject(h, 'resetSample', 'observer')), 'NOT_PROJECT_ADMIN');
    assert.equal(errCode(await onProject(h, 'importCase', 'observer', { yaml: CLASSIC_FIXED })), 'NOT_PROJECT_ADMIN');
    assert.equal(h.world.issues.size, before);
    assert.equal((await h.store.getCase('AEB'))?.source, 'sample');
  });

  test('engineer can record a review but cannot seed', async () => {
    const h = await world();
    const key = seededOf(h).issues.Sn5;
    const p = okData(await onIssue(h, 'markReviewed', 'engineer', key));
    assert.equal(p.review.reviewer, 'you');
    assert.equal((await h.store.getReview(key))?.reviewer, 'engineer');
    assert.equal(errCode(await onProject(h, 'seedSample', 'engineer')), 'NOT_PROJECT_ADMIN');
  });

  test('outsider cannot see the project or its issues', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    const map = await onProject(h, 'getMap', 'outsider');
    const panel = await onIssue(h, 'getPanel', 'outsider', key);
    assert.equal(errCode(map), 'PROJECT_NOT_VISIBLE');
    assert.equal(errCode(panel), 'ISSUE_NOT_VISIBLE');
    for (const r of [map, panel]) {
      const text = JSON.stringify(r);
      assert.ok(!text.includes('HIL campaign'), text);
      assert.ok(!text.includes('AEB is acceptably safe'), text);
    }
    assert.equal(errCode(await onIssue(h, 'markReviewed', 'outsider', key)), 'NO_EDIT_PERMISSION');
  });

  test('missing account is NOT_SIGNED_IN', async () => {
    const h = await world();
    const deps = h.depsFor('safety-lead');
    assert.equal(errCode(await handlers.getMap({}, { extension: { project: { key: 'AEB' } } }, deps)), 'NOT_SIGNED_IN');
    assert.equal(errCode(await handlers.getPanel({}, issueCtx(undefined, 'AEB-1'), deps)), 'NOT_SIGNED_IN');
    assert.equal(errCode(await handlers.getMap({}, { accountId: '  ', extension: { project: { key: 'AEB' } } }, deps)), 'NOT_SIGNED_IN');
  });

  test('missing location is NO_PROJECT or NO_ISSUE', async () => {
    const h = await world();
    const deps = h.depsFor('safety-lead');
    assert.equal(errCode(await handlers.getMap({ projectKey: 'AEB' }, { accountId: 'safety-lead' }, deps)), 'NO_PROJECT');
    assert.equal(errCode(await handlers.getPanel({ issueKey: 'AEB-1' }, { accountId: 'safety-lead', extension: { issue: { key: 'not a key' } } }, deps)), 'NO_ISSUE');
  });

  test('payload cannot override identity or location', async () => {
    const h = await world();
    const deps = h.depsFor('outsider');
    const payload = { projectKey: 'FLEET', accountId: 'safety-lead', issueKey: 'FLEET-1' };
    assert.equal(errCode(await handlers.getMap(payload, { accountId: 'outsider', extension: { project: { key: 'AEB' } } }, deps)), 'PROJECT_NOT_VISIBLE');
    assert.equal(errCode(await handlers.seedSample(payload, { accountId: 'outsider', extension: { project: { key: 'AEB' } } }, deps)), 'PROJECT_NOT_VISIBLE');
    assert.equal(errCode(await handlers.getPanel(payload, issueCtx('outsider', seededOf(h).reopenKey), deps)), 'ISSUE_NOT_VISIBLE');
  });
});

describe('permissions: review rules', () => {
  test('review on evidence that is not Done is NOT_DONE', async () => {
    const h = await world();
    const key = seededOf(h).reopenKey;
    await h.world.userTransition('engineer', key, 'Reopened');
    assert.equal(errCode(await onIssue(h, 'markReviewed', 'engineer', key)), 'NOT_DONE');
  });

  test('review on an issue that is not evidence is NOT_EVIDENCE', async () => {
    const h = await world();
    assert.equal(errCode(await onIssue(h, 'markReviewed', 'engineer', 'AEB-1')), 'NOT_EVIDENCE');
  });

  test('I3 fails when the author reviews, passes after an independent review', async () => {
    const h = await world();
    const key = seededOf(h).issues.Sn6;
    const issue = h.world.issue(key);
    assert.ok(issue);
    issue.reporter = { accountId: 'assessor', displayName: 'M. Okafor' };

    const own = okData(await onIssue(h, 'markReviewed', 'assessor', key));
    assert.equal(own.review.reviewerIsAuthor, true);
    assert.equal(own.independence.ok, false);
    assert.match(own.independence.reason, /reviewed by its own author/);
    let m = await mapOf(h);
    assert.equal(m.result.rootState, 'UNSUPPORTED');
    assert.deepEqual(m.result.path, ['G1', 'G3', 'S2', 'Sn6']);
    assert.match(m.explanations.Sn6.reason, /reviewed by its own author/);
    assert.equal(prop(h, key).state, 'UNSUPPORTED');

    const other = okData(await onIssue(h, 'markReviewed', 'safety-lead', key));
    assert.equal(other.independence.ok, true);
    m = await mapOf(h);
    assert.equal(m.explanations.Sn6.state, 'SUPPORTED');
    assert.equal(m.result.rootState, 'UNDEVELOPED');
    assert.equal(prop(h, key).state, 'SUPPORTED');
  });
});
