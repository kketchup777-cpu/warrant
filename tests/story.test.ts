import assert from 'node:assert/strict';
import { test } from 'node:test';

import { attention, mapOf, okData, onIssue, onProject, panelOf, prop, seededOf, world } from './helpers';

test('two-minute judge walkthrough', async () => {
  // 1. Seed: the case is honest about its one open gap.
  const h = await world({ seed: false });
  const first = okData(await onProject(h, 'seedSample', 'safety-lead'));
  h.seeded = first.seeded;
  const s = seededOf(h);
  assert.equal(first.map.result.rootState, 'UNDEVELOPED');
  assert.equal(first.map.result.evidenceSupported, 9);
  assert.deepEqual(attention(h), []);

  // 2. An engineer reopens the HIL campaign.
  await h.world.userTransition('engineer', s.reopenKey, 'Reopened');
  let m = await mapOf(h);
  assert.equal(m.result.rootState, 'UNSUPPORTED');
  assert.deepEqual(m.result.path, ['G1', 'G3', 'S2', 'Sn4']);
  assert.match(m.result.verdict.detail, /undermines 3 claims up to G1: S2 → G3 → G1/);
  assert.deepEqual(attention(h), [s.reopenKey]);
  const panel = await panelOf(h, s.reopenKey, 'engineer');
  assert.equal(panel.roles[0].sentence, 'Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1');

  // 3. Back to Done, but nobody has looked at the new version.
  await h.world.userTransition('engineer', s.reopenKey, 'Done');
  m = await mapOf(h);
  assert.equal(m.result.rootState, 'STALE');
  assert.equal(prop(h, s.reopenKey).state, 'STALE');

  // 4. The independent assessor reviews it.
  const reviewed = okData(await onIssue(h, 'markReviewed', 'assessor', s.reopenKey));
  assert.equal(reviewed.stale, false);
  m = await mapOf(h);
  assert.equal(m.result.rootState, 'UNDEVELOPED');
  assert.deepEqual(attention(h), []);

  // 5. The closed phantom-braking bug is reopened: G4 falls while every evidence item stays green.
  await h.world.userTransition('engineer', s.defeaterKey, 'Reopened');
  m = await mapOf(h);
  assert.equal(m.explanations.G4.state, 'DEFEATED');
  assert.equal(m.result.rootState, 'UNSUPPORTED');
  assert.equal(m.result.evidenceSupported, 9);
  assert.equal(m.result.evidenceTotal, 9);
  assert.ok(m.svg.includes(`× defeated by ${s.defeaterKey}`));
  assert.match(m.result.verdict.detail, /even though all 9 evidence items are green/);
  assert.deepEqual(attention(h), [s.claimKey]);

  // 6. The bug is closed again.
  await h.world.userTransition('engineer', s.defeaterKey, 'Done');
  m = await mapOf(h);
  assert.equal(m.result.rootState, 'UNDEVELOPED');
  assert.deepEqual(attention(h), []);

  // 7. Reset gives a fresh sample with new keys.
  const reset = okData(await onProject(h, 'resetSample', 'safety-lead'));
  assert.equal(reset.seeded.newlyCreated.issues, 11);
  assert.notEqual(reset.seeded.reopenKey, s.reopenKey);
  assert.equal(h.world.issue(s.reopenKey), undefined);
  assert.equal(reset.map.result.rootState, 'UNDEVELOPED');
  assert.equal(reset.map.result.evidenceSupported, 9);
  assert.equal(prop(h, reset.seeded.reopenKey).state, 'SUPPORTED');
  assert.deepEqual(attention(h), []);
});
