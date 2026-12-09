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
 */

import { parseGsn2x } from '../core/gsn2x';
import { buildAebSample, type SampleRef } from '../core/sample';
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
  const state: SampleState = (await deps.store.getSample(project.key)) ?? { projectKey: project.key, projectId: project.id, seededOn: deps.today(), issues: {}, links: [] };
  const sample = buildAebSample(state.seededOn);
  const save = () => deps.store.putSample(state);
  const newly = { issues: 0, links: 0, transitions: 0 };
  const createdNow = new Set<string>();

  const types = await app.getIssueTypes(project.id);
  if (types.status !== 'ok') fail('Reading issue types', types);
  const standard = types.data.filter((t) => !t.subtask);
  const task = standard.find((t) => t.name === 'Task') ?? standard[0];
  const bug = standard.find((t) => t.name === 'Bug') ?? task;
  if (!task) throw new WarrantError('SAMPLE_FAILED', `Project ${project.key} has no standard issue type.`);

  for (const def of sample.issues) {
    const tracked = state.issues[def.ref];
    if (tracked && (await app.getEvidence(tracked.key)).status === 'ok') continue;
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
    await save();
  }

  // Status: evidence and the defeater end Done, the claim issue stays in its first status.
  for (const def of sample.issues) {
    if (def.target === 'new') continue;
    const key = state.issues[def.ref].key;
    const now = await app.getEvidence(key);
    if (now.status === 'ok' && now.data.statusCategory === def.target) continue;
    const moved = await app.transitionToCategory(key, def.target);
    if (moved.status !== 'ok') fail(`Moving ${key} to ${def.target === 'done' ? 'Done' : 'In Progress'}`, moved);
    newly.transitions += 1;
  }

  // Links: the defeater bug relates to the G4 claim issue.
  const linkTypes = await app.getLinkTypes();
  if (linkTypes.status !== 'ok') fail('Reading link types', linkTypes);
  const relates = linkTypes.data.find((t) => t.name === 'Relates') ?? linkTypes.data[0];
  if (!relates) throw new WarrantError('SAMPLE_FAILED', 'This site has no issue link types.');
  for (const def of sample.issues) {
    for (const target of def.linksTo) {
      const from = state.issues[def.ref].key;
      const to = state.issues[target].key;
      const id = `${from}->${to}`;
      const current = await app.getEvidence(from);
      if (current.status === 'ok' && current.data.links.includes(to)) {
        if (!state.links.includes(id)) state.links.push(id);
        continue;
      }
      const linked = await app.createIssueLink(relates.name, from, to);
      if (linked.status !== 'ok') fail(`Linking ${from} to ${to}`, linked);
      state.links.push(id);
      newly.links += 1;
      await save();
    }
  }

  const keys = Object.fromEntries(Object.entries(state.issues).map(([ref, i]) => [ref, i.key])) as Record<SampleRef, string>;
  const yaml = sample.yaml(keys);
  const { doc } = parseGsn2x(yaml);

  // Review baselines: each evidence issue's current version, reviewed by the person who seeded it.
  const now = deps.clock();
  for (const def of sample.issues) {
    if (def.kind !== 'evidence') continue;
    const key = keys[def.ref];
    if (!createdNow.has(def.ref) && (await deps.store.getReview(key))) continue;
    const ev = await app.getEvidence(key);
    if (ev.status !== 'ok') fail(`Reading ${key}`, ev);
    await deps.store.putReview(key, { reviewer: accountId, reviewedAt: now, baselineChange: ev.data.lastTrackedChange ?? now });
  }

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
  if (!previous || previous.yaml !== yaml || previous.source !== 'sample') await deps.store.putCase(stored);
  await save();
  try {
    await service.refreshIndex(previous && previous.yaml === yaml ? previous : stored, { previousKeys: previous?.boundKeys ?? [] });
  } catch {
    /* the map recomputes live; the hourly sweep repairs the index */
  }
  return { projectKey: project.key, seededOn: state.seededOn, issues: keys, newlyCreated: newly, reopenKey: keys.Sn4, defeaterKey: keys.D1, claimKey: keys.G4 };
}

export async function resetSample(deps: WarrantDeps, projectKey: string, accountId: string): Promise<SeedResult & { removed: { issues: number; reviews: number } }> {
  const service = new WarrantService(deps);
  const project = await service.requireProjectAdmin(projectKey, 'reset the AEB sample safety case');
  const removed = { issues: 0, reviews: 0 };
  const state = await deps.store.getSample(project.key);
  const previous = await deps.store.getCase(project.key);
  if (state) {
    for (const issue of Object.values(state.issues)) {
      const r = await deps.appJira.deleteIssue(issue.id);
      if (r.status === 'ok') removed.issues += 1;
      else if (r.status !== 'missing') fail(`Deleting ${issue.key}`, r);
      if (await deps.store.getReview(issue.key)) {
        await deps.store.deleteReview(issue.key);
        removed.reviews += 1;
      }
    }
    await deps.store.deleteSample(project.key);
  }
  if (previous?.source === 'sample') await deps.store.deleteCase(project.key);
  await deps.store.deleteProps(project.key);
  const seeded = await seedSample(deps, project.key, accountId);
  return { ...seeded, removed };
}

