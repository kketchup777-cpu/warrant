/**
 * "Seed AEB safety case" and "Reset sample" (judge setup in one click).
 *
 * - The viewer must administer the project, checked AS THE USER (`mypermissions`, read:jira-work).
 *   Only then does the app create the sample AS THE APP, so the evidence author (reporter) is the
 *   Warrant app account and the person who seeds is recorded as the independent reviewer.
 * - Only standard Jira objects are created: 11 issues, labels, and one "Relates" link. No versions,
 *   components or project settings, so no manage:jira-project scope is needed.
 * - Every created issue id is tracked under `sample:<projectKey>`. A second seed creates nothing new;
 *   reset deletes only tracked, app-created issues and their review records, then seeds again.
 * - Issue keys come back from Jira; nothing is hardcoded. Dates are relative to the seed day.
 * - Independent Jira calls run a few at a time (`inBatches`, see batch.ts) so the whole seed stays
 *   far inside Forge's 25-second resolver limit. Each key is bound to its element ref from that
 *   call's own response, never from the order the responses arrived in.
 */

import { parseGsn2x } from '../core/gsn2x';
import { buildAebSample, type SampleRef } from '../core/sample';
import { inBatches, JIRA_CONCURRENCY } from './batch';
import type { JiraResult } from './jira';
import { boundKeysOf, WarrantError, WarrantService, type WarrantDeps } from './service';
import type { SampleState, StoredCase } from './store';

export interface SeedResult {
  projectKey: string;
  seededOn: string;
  issues: Record<string, string>;
  newlyCreated: { issues: number; links: number; transitions: number };
  /** Evidence to reopen for the first demo step (Sn4, HIL campaign R12). */
  reopenKey: string;
  /** The closed bug labelled `defeater`; reopening it defeats G4. */
  defeaterKey: string;
  claimKey: string;
}

function fail(what: string, r: JiraResult<unknown>): never {
  const detail = r.status === 'error' ? `${r.httpStatus ?? 'error'}${r.message ? `: ${r.message}` : ''}` : r.status;
  throw new WarrantError('SAMPLE_FAILED', `${what} failed (${detail}).`);
}

export async function seedSample(deps: WarrantDeps, projectKey: string, accountId: string): Promise<SeedResult> {
  const service = new WarrantService(deps);
  const project = await service.requireProjectAdmin(projectKey, 'seed the AEB sample safety case');
  const app = deps.appJira;
  const [saved, types, linkTypes] = await Promise.all([deps.store.getSample(project.key), app.getIssueTypes(project.id), app.getLinkTypes()]);
  const state: SampleState = saved ?? { projectKey: project.key, projectId: project.id, seededOn: deps.today(), issues: {}, links: [] };
  const sample = buildAebSample(state.seededOn);
  const save = () => deps.store.putSample(state);
  const newly = { issues: 0, links: 0, transitions: 0 };
  const createdNow = new Set<string>();

  if (types.status !== 'ok') fail('Reading issue types', types);
  const standard = types.data.filter((t) => !t.subtask);
  const task = standard.find((t) => t.name === 'Task') ?? standard[0];
  const bug = standard.find((t) => t.name === 'Bug') ?? task;
  if (!task) throw new WarrantError('SAMPLE_FAILED', `Project ${project.key} has no standard issue type.`);

  // Issues: keep tracked ones that still exist, create the rest a few at a time. Each created key
  // is stored under its element ref (G4, Sn1..Sn9, D1) from that call's own response, so the
  // binding never depends on which call Jira answered first. A checkpoint after every batch means
  // a later failure never leaves an untracked issue behind.
  const tracked = await inBatches(sample.issues, JIRA_CONCURRENCY, async (def) => {
    const t = state.issues[def.ref];
    return Boolean(t && (await app.getEvidence(t.key)).status === 'ok');
  });
  const toCreate = sample.issues.filter((_, i) => !tracked[i]);
  await inBatches(
    toCreate,
    JIRA_CONCURRENCY,
    async (def) => {
      const created = await app.createIssue({
        projectId: project.id,
        issueTypeId: (def.kind === 'defeater' ? bug : task).id,
        summary: def.summary,
        description: def.description,
        labels: def.labels,
      });
      if (created.status !== 'ok') fail(`Creating "${def.summary}"`, created);
      state.issues[def.ref] = { id: created.data.id, key: created.data.key };
      createdNow.add(def.ref);
      newly.issues += 1;
    },
    save,
  );

  // Status: evidence and the defeater end Done, the claim issue stays in its first status. A new
  // issue starts in its first status, so only issues kept from an earlier seed are read first.
  await inBatches(
    sample.issues.filter((def) => def.target !== 'new'),
    JIRA_CONCURRENCY,
    async (def) => {
      const key = state.issues[def.ref].key;
      if (!createdNow.has(def.ref)) {
        const now = await app.getEvidence(key);
        if (now.status === 'ok' && now.data.statusCategory === def.target) return;
      }
      const moved = await app.transitionToCategory(key, def.target);
      if (moved.status !== 'ok') fail(`Moving ${key} to ${def.target === 'done' ? 'Done' : 'In Progress'}`, moved);
      newly.transitions += 1;
    },
  );

  const keys = Object.fromEntries(sample.issues.map((def) => [def.ref, state.issues[def.ref].key])) as Record<SampleRef, string>;
  const yaml = sample.yaml(keys);
  const { doc } = parseGsn2x(yaml);
  const now = deps.clock();

  // Links (the defeater bug relates to the G4 claim issue) and review baselines (each evidence
  // issue's current version, reviewed by the person who seeded it) touch different issues, so they
  // run side by side. Links only change the claim and defeater issues, never an evidence issue.
  if (linkTypes.status !== 'ok') fail('Reading link types', linkTypes);
  const relates = linkTypes.data.find((t) => t.name === 'Relates') ?? linkTypes.data[0];
  if (!relates) throw new WarrantError('SAMPLE_FAILED', 'This site has no issue link types.');
  const wanted = sample.issues.flatMap((def) => def.linksTo.map((target) => ({ from: keys[def.ref], to: keys[target], fresh: createdNow.has(def.ref) })));
  const linking = inBatches(wanted, JIRA_CONCURRENCY, async ({ from, to, fresh }) => {
    const id = `${from}->${to}`;
    if (!fresh) {
      const current = await app.getEvidence(from);
      if (current.status === 'ok' && current.data.links.includes(to)) {
        if (!state.links.includes(id)) state.links.push(id);
        return;
      }
    }
    const linked = await app.createIssueLink(relates.name, from, to);
    if (linked.status !== 'ok') fail(`Linking ${from} to ${to}`, linked);
    if (!state.links.includes(id)) state.links.push(id);
    newly.links += 1;
  });
  const reviewing = inBatches(
    sample.issues.filter((def) => def.kind === 'evidence'),
    JIRA_CONCURRENCY,
    async (def) => {
      const key = keys[def.ref];
      if (!createdNow.has(def.ref) && (await deps.store.getReview(key))) return;
      const ev = await app.getEvidence(key);
      if (ev.status !== 'ok') fail(`Reading ${key}`, ev);
      await deps.store.putReview(key, { reviewer: accountId, reviewedAt: now, baselineChange: ev.data.lastTrackedChange ?? now });
    },
  );
  const [linked, reviewed] = await Promise.allSettled([linking, reviewing]);
  if (linked.status === 'rejected' || reviewed.status === 'rejected') {
    await save();
    throw linked.status === 'rejected' ? linked.reason : (reviewed as PromiseRejectedResult).reason;
  }

  // Case record, sample record and the JQL index are independent writes.
  const previous = await deps.store.getCase(project.key);
  const stored: StoredCase = {
    projectKey: project.key,
    title: sample.title,
    yaml,
    source: 'sample',
    baseline: now,
    assessors: [],
    savedAt: now,
    savedBy: accountId,
    boundKeys: boundKeysOf(doc),
  };
  const sameCase = Boolean(previous && previous.yaml === yaml);
  await Promise.all([
    !previous || previous.yaml !== yaml || previous.source !== 'sample' ? deps.store.putCase(stored) : Promise.resolve(),
    save(),
    service.refreshIndex(sameCase && previous ? previous : stored, { previousKeys: previous?.boundKeys ?? [] }).catch(() => {
      /* the map recomputes live; the hourly sweep repairs the index */
    }),
  ]);
  return { projectKey: project.key, seededOn: state.seededOn, issues: keys, newlyCreated: newly, reopenKey: keys.Sn4, defeaterKey: keys.D1, claimKey: keys.G4 };
}

export async function resetSample(deps: WarrantDeps, projectKey: string, accountId: string): Promise<SeedResult & { removed: { issues: number; reviews: number } }> {
  const service = new WarrantService(deps);
  const project = await service.requireProjectAdmin(projectKey, 'reset the AEB sample safety case');
  const removed = { issues: 0, reviews: 0 };
  const [state, previous] = await Promise.all([deps.store.getSample(project.key), deps.store.getCase(project.key)]);
  if (state) {
    await inBatches(Object.values(state.issues), JIRA_CONCURRENCY, async (issue) => {
      const [r, review] = await Promise.all([deps.appJira.deleteIssue(issue.id), deps.store.getReview(issue.key)]);
      if (r.status === 'ok') removed.issues += 1;
      else if (r.status !== 'missing') fail(`Deleting ${issue.key}`, r);
      if (review) {
        await deps.store.deleteReview(issue.key);
        removed.reviews += 1;
      }
    });
    await deps.store.deleteSample(project.key);
  }
  await Promise.all([previous?.source === 'sample' ? deps.store.deleteCase(project.key) : Promise.resolve(), deps.store.deleteProps(project.key)]);
  const seeded = await seedSample(deps, project.key, accountId);
  return { ...seeded, removed };
}
