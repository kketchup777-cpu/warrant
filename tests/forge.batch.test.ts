/**
 * Parallel seeding. Jira answers concurrent calls in any order; every key must still land on its
 * own GSN element, at most JIRA_CONCURRENCY calls may be in flight, and the wall clock must be a
 * fraction of the one-call-at-a-time total (the live sequential seed hit Forge's 25 s limit).
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEMO_TODAY } from '../fixtures/demo-world';
import { buildAebSample, type SampleRef } from '../src/core/sample';
import { chunk, inBatches, JIRA_CONCURRENCY } from '../src/forge/batch';
import type { JiraGateway } from '../src/forge/jira';
import { resetSample, seedSample } from '../src/forge/sample';
import type { WarrantDeps } from '../src/forge/service';
import { attention, mapOf, world } from './helpers';

const WRITES = new Set(['createIssue', 'transitionToCategory', 'createIssueLink', 'deleteIssue', 'setIssueProperty', 'deleteIssueProperty']);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Meter {
  calls: number;
  inFlight: number;
  maxInFlight: number;
  /** Peak concurrent WRITES (create, transition, link, delete, property). */
  writesInFlight: number;
  maxWritesInFlight: number;
  byMethod: Record<string, number>;
}

/**
 * Wraps a gateway so every call waits `latency(method, n)` ms BEFORE reaching Jira. Later creates
 * wait less than earlier ones, so Jira hands out keys in a different order than the seed asked.
 */
function latent(inner: JiraGateway, latency: (method: string, n: number) => number, failOn?: (method: string, n: number) => boolean): { gateway: JiraGateway; meter: Meter } {
  const meter: Meter = { calls: 0, inFlight: 0, maxInFlight: 0, writesInFlight: 0, maxWritesInFlight: 0, byMethod: {} };
  const gateway = new Proxy(inner, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (typeof value !== 'function') return value;
      const method = String(name);
      return async (...args: unknown[]) => {
        const n = (meter.byMethod[method] = (meter.byMethod[method] ?? 0) + 1);
        meter.calls += 1;
        meter.inFlight += 1;
        meter.maxInFlight = Math.max(meter.maxInFlight, meter.inFlight);
        const write = WRITES.has(method);
        if (write) meter.maxWritesInFlight = Math.max(meter.maxWritesInFlight, ++meter.writesInFlight);
        try {
          await sleep(latency(method, n));
          if (failOn?.(method, n)) return { status: 'error', httpStatus: 503, message: 'simulated outage' };
          return await value.apply(target, args);
        } finally {
          meter.inFlight -= 1;
          if (write) meter.writesInFlight -= 1;
        }
      };
    },
  });
  return { gateway, meter };
}

const SAMPLE = buildAebSample(DEMO_TODAY).issues;
const reversedCreates = (method: string, n: number) => (method === 'createIssue' ? 4 + ((SAMPLE.length - n) % JIRA_CONCURRENCY) * 6 : 5);

function withAppJira(deps: WarrantDeps, appJira: JiraGateway): WarrantDeps {
  return { ...deps, appJira };
}

describe('batch helper', () => {
  test('chunk splits in order and rejects a bad size', () => {
    assert.deepEqual(chunk([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 4), [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11]]);
    assert.deepEqual(chunk([], 4), []);
    assert.throws(() => chunk([1], 0), /positive integer/);
  });

  test('inBatches returns input order even when later items finish first', async () => {
    const items = [40, 30, 20, 10, 35, 5, 25, 15];
    const finished: number[] = [];
    let inFlight = 0;
    let peak = 0;
    const out = await inBatches(items, 4, async (ms, i) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await sleep(ms / 4);
      finished.push(ms);
      inFlight -= 1;
      return `${i}:${ms}`;
    });
    assert.deepEqual(out, items.map((ms, i) => `${i}:${ms}`));
    assert.notDeepEqual(finished, items, 'arrival order really differed');
    assert.equal(peak, 4);
  });

  test('inBatches checkpoints the finished part of a chunk before rejecting', async () => {
    const checkpoints: number[][] = [];
    await assert.rejects(
      inBatches(
        [1, 2, 3, 4, 5, 6],
        3,
        async (n) => {
          if (n === 5) throw new Error('five failed');
          return n;
        },
        async (done) => {
          checkpoints.push(done);
        },
      ),
      /five failed/,
    );
    assert.deepEqual(checkpoints, [[1, 2, 3], [4, 6]]);
  });
});

describe('seed: parallel batches', () => {
  test('scrambled Jira arrival order still binds every key to its own element', async () => {
    const h = await world({ seed: false });
    const { gateway, meter } = latent(h.world.as('app-warrant'), reversedCreates);
    const s = await seedSample(withAppJira(h.depsFor('safety-lead'), gateway), 'AEB', 'safety-lead');

    // Keys are no longer handed out in element order...
    const numbers = SAMPLE.map((d) => Number(s.issues[d.ref].split('-')[1]));
    assert.notDeepEqual(numbers, [...numbers].sort((a, b) => a - b), 'Jira assigned keys out of element order');
    // ...yet each element is bound to the issue created for it.
    for (const def of SAMPLE) {
      const issue = h.world.issue(s.issues[def.ref]);
      assert.ok(issue, `${def.ref} -> ${s.issues[def.ref]} exists`);
      assert.equal(issue.summary, def.summary, `${def.ref} bound to its own issue`);
      assert.equal(issue.issueTypeId, def.kind === 'defeater' ? '10002' : '10001');
    }
    assert.equal(new Set(Object.values(s.issues)).size, 11, 'eleven distinct keys');
    assert.equal(h.world.issue(s.reopenKey)?.summary, 'HIL campaign R12');
    assert.ok(h.world.issue(s.defeaterKey)?.labels.includes('defeater'));
    assert.equal(h.world.issue(s.claimKey)?.status, 'To Do');
    assert.deepEqual(s.newlyCreated, { issues: 11, links: 1, transitions: 10 });

    // The stored YAML binds the same keys, so the map and JQL index agree.
    const stored = await h.store.getCase('AEB');
    for (const ref of ['G4', 'Sn4', 'Sn9'] as SampleRef[]) assert.match(stored?.yaml ?? '', new RegExp(`issue: ${s.issues[ref]}\\b`));
    const map = await mapOf(h);
    assert.equal(map.result.rootState, 'UNDEVELOPED');
    assert.equal(map.result.evidenceSupported, 9);
    assert.deepEqual(attention(h), []);

    assert.ok(meter.maxWritesInFlight > 1, 'writes really overlapped');
    // One batch of writes at a time, except the single link write beside the review reads.
    assert.ok(meter.maxWritesInFlight <= JIRA_CONCURRENCY, `at most ${JIRA_CONCURRENCY} writes in flight, saw ${meter.maxWritesInFlight}`);
  });

  test('the same seed twice gives identical bindings regardless of timing', async () => {
    const runs = [];
    for (const latency of [reversedCreates, () => 1, (m: string, n: number) => (n * 7) % 13]) {
      const h = await world({ seed: false });
      const { gateway } = latent(h.world.as('app-warrant'), latency);
      const s = await seedSample(withAppJira(h.depsFor('safety-lead'), gateway), 'AEB', 'safety-lead');
      runs.push(Object.fromEntries(SAMPLE.map((d) => [d.ref, h.world.issue(s.issues[d.ref])?.summary])));
    }
    assert.deepEqual(runs[1], runs[0]);
    assert.deepEqual(runs[2], runs[0]);
  });

  test('wall clock is a fraction of the one-call-at-a-time total', async () => {
    const LATENCY = 20;
    const h = await world({ seed: false });
    const { gateway, meter } = latent(h.world.as('app-warrant'), () => LATENCY);
    const started = Date.now();
    await seedSample(withAppJira(h.depsFor('safety-lead'), gateway), 'AEB', 'safety-lead');
    const elapsed = Date.now() - started;
    const sequential = meter.calls * LATENCY;
    assert.ok(meter.calls >= 40, `seed made ${meter.calls} app calls`);
    assert.ok(elapsed < sequential * 0.4, `parallel seed took ${elapsed} ms against ${sequential} ms one at a time`);
  });

  test('a failed create keeps every created issue tracked; the next seed fills only the gap', async () => {
    const h = await world({ seed: false });
    // The second create of the second batch fails.
    const failing = latent(h.world.as('app-warrant'), () => 2, (method, n) => method === 'createIssue' && n === JIRA_CONCURRENCY + 2);
    const tracked = Math.min(SAMPLE.length, 2 * JIRA_CONCURRENCY) - 1;
    await assert.rejects(seedSample(withAppJira(h.depsFor('safety-lead'), failing.gateway), 'AEB', 'safety-lead'), /SAMPLE_FAILED|failed/);
    const partial = await h.store.getSample('AEB');
    // Batch 1 and the good creates of batch 2 succeeded; batch 3 never started.
    assert.equal(Object.keys(partial?.issues ?? {}).length, tracked, 'every created issue is tracked');
    assert.equal(h.world.issues.size, 3 + tracked, 'no untracked issue left behind');

    const s = await seedSample(h.depsFor('safety-lead'), 'AEB', 'safety-lead');
    assert.equal(s.newlyCreated.issues, SAMPLE.length - tracked);
    assert.equal(h.world.issues.size, 3 + 11);
    for (const def of SAMPLE) assert.equal(h.world.issue(s.issues[def.ref])?.summary, def.summary);
  });

  test('reset deletes in parallel and reseeds with exact bindings', async () => {
    const h = await world();
    const { gateway, meter } = latent(h.world.as('app-warrant'), reversedCreates);
    const r = await resetSample(withAppJira(h.depsFor('safety-lead'), gateway), 'AEB', 'safety-lead');
    assert.deepEqual(r.removed, { issues: 11, reviews: 9 });
    assert.equal(r.newlyCreated.issues, 11);
    assert.equal(h.world.issues.size, 3 + 11);
    for (const def of SAMPLE) assert.equal(h.world.issue(r.issues[def.ref])?.summary, def.summary);
    assert.equal(meter.byMethod.deleteIssue, 11);
    assert.ok(meter.maxWritesInFlight > 1);
    assert.ok(meter.maxWritesInFlight <= JIRA_CONCURRENCY);
  });
});
