/**
 * WarrantService: everything the project page, the issue panel, the Rovo/MCP actions and the
 * triggers do, written once over `WarrantDeps` (a JiraGateway for the user, one for the app, the
 * store and a clock). Tests and the offline demo pass FakeJira + MemoryBackend; Forge passes the
 * real ones (runtime.ts).
 *
 * Recompute-on-read is the source of truth: every view re-reads the evidence from Jira and evaluates
 * the case from scratch. Triggers and the hourly sweep only keep the indexed `warrant` issue property
 * (JQL) fresh between reads.
 */

import { evaluateCase, propertyFor, RANK } from '../core/evaluate';
import { parseGsn2x } from '../core/gsn2x';
import { lintGsn, type LintReport } from '../core/lint';
import { renderCase } from '../core/render';
import { explainNode, rolesForIssue, type IssueRole, type NodeExplanation } from '../core/roles';
import type { CaseResult, EvalConfig, EvidenceIssue, GsnDoc, IndependenceStatus, NodeState, WarrantProperty } from '../core/types';
import { inBatches, JIRA_CONCURRENCY } from './batch';
import type { JiraGateway } from './jira';
import type { StoredCase, WarrantStore } from './store';

export interface WarrantDeps {
  userJira: JiraGateway;
  appJira: JiraGateway;
  store: WarrantStore;
  /** ISO timestamp, now. */
  clock: () => string;
  /** YYYY-MM-DD, today (UTC). */
  today: () => string;
}

export class WarrantError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export const PROPERTY_KEY = 'warrant';
export const ATTENTION_JQL = 'issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED")';
export const MAX_YAML_BYTES = 64 * 1024;
export const MAX_ELEMENTS = 200;

export interface CaseBundle {
  stored: StoredCase;
  doc: GsnDoc;
  cfg: EvalConfig;
  issues: EvidenceIssue[];
  result: CaseResult;
  lint: LintReport;
  /** Bound keys that Jira did not return to this caller (deleted or not visible). */
  missing: string[];
}

export function boundKeysOf(doc: GsnDoc): string[] {
  return [...new Set(doc.nodes.filter((n) => n.issue && n.type !== 'Context' && n.type !== 'Assumption' && n.type !== 'Justification').map((n) => n.issue as string))];
}

/** Worst state per bound issue key: the value indexed in the `warrant` issue property. */
export function desiredProperties(doc: GsnDoc, result: CaseResult): Record<string, WarrantProperty> {
  const out: Record<string, WarrantProperty> = {};
  for (const n of doc.nodes) {
    if (!n.issue || !result.nodes[n.id]) continue;
    const value = propertyFor(doc, result, n.id);
    const prev = out[n.issue];
    if (!prev || RANK[value.state] > RANK[prev.state]) out[n.issue] = value;
  }
  return out;
}

const sameProp = (a: WarrantProperty | undefined, b: WarrantProperty) => !!a && a.state === b.state && a.topClaim === b.topClaim && a.pathDepth === b.pathDepth;

function stateCounts(doc: GsnDoc, result: CaseResult): Record<NodeState, number> {
  const counts: Record<NodeState, number> = { SUPPORTED: 0, UNDEVELOPED: 0, STALE: 0, UNSUPPORTED: 0, DEFEATED: 0 };
  for (const n of doc.nodes) if (n.type === 'Solution' && result.nodes[n.id]) counts[result.nodes[n.id].state] += 1;
  return counts;
}

/** Parse + lint a draft with input limits. Pure: no Jira, no storage. */
export function lintDraft(yaml: unknown): LintReport {
  if (typeof yaml !== 'string' || !yaml.trim()) {
    return { ok: false, errors: 1, warnings: 0, elements: 0, diagnostics: [{ rule: 'GSN-P01', severity: 'error', message: 'No gsn2x YAML supplied', hint: 'Paste a gsn2x document that starts with an element such as "G1:".' }] };
  }
  const bytes = new TextEncoder().encode(yaml).length;
  if (bytes > MAX_YAML_BYTES) {
    return { ok: false, errors: 1, warnings: 0, elements: 0, diagnostics: [{ rule: 'GSN-P01', severity: 'error', message: `The document is ${bytes} bytes; the limit is ${MAX_YAML_BYTES}`, hint: 'Split the argument into modules and import the top-level one.' }] };
  }
  return lintGsn(yaml);
}

export class WarrantService {
  private readonly deps: WarrantDeps;

  constructor(deps: WarrantDeps) {
    this.deps = deps;
  }

  /* -------------------------------------------------------------- evaluation */

  async bundle(stored: StoredCase, jira: JiraGateway): Promise<CaseBundle> {
    const lint = lintGsn(stored.yaml);
    if (!lint.ok) throw new WarrantError('CASE_INVALID', `The stored safety case for ${stored.projectKey} has ${lint.errors} lint error(s); import a corrected gsn2x YAML.`, lint);
    const { doc } = parseGsn2x(stored.yaml);
    const keys = boundKeysOf(doc);
    const [evidence, defeaters, reviews] = await Promise.all([
      Promise.all(keys.map((k) => jira.getEvidence(k))),
      jira.searchOpenDefeaters(),
      Promise.all(keys.map((k) => this.deps.store.getReview(k))),
    ]);
    const issues = new Map<string, EvidenceIssue>();
    const missing: string[] = [];
    evidence.forEach((r, i) => {
      if (r.status === 'ok') {
        const review = reviews[i];
        issues.set(r.data.key, { ...r.data, ...(review ? { review } : {}) });
      } else if (r.status === 'missing' || r.status === 'denied') missing.push(keys[i]);
      else throw new WarrantError('JIRA_UNAVAILABLE', `Jira did not answer for ${keys[i]} (${r.httpStatus ?? 'error'}). Nothing was changed; try again.`);
    });
    if (defeaters.status === 'ok') for (const d of defeaters.data) if (!issues.has(d.key)) issues.set(d.key, d);
    if (defeaters.status === 'error') throw new WarrantError('JIRA_UNAVAILABLE', 'Jira search for open defeaters failed. Nothing was changed; try again.');
    const cfg: EvalConfig = { baseline: stored.baseline, assessors: stored.assessors };
    const list = [...issues.values()];
    return { stored, doc, cfg, issues: list, result: evaluateCase(doc, list, cfg), lint, missing };
  }

  /** Rewrites the `warrant` property on bound issues whose value changed (all of them when `force`). App view. */
  async refreshIndex(stored: StoredCase, opts: { force?: boolean; previousKeys?: string[] } = {}): Promise<{ written: number; removed: number; unchanged: number }> {
    const b = await this.bundle(stored, this.deps.appJira);
    const desired = desiredProperties(b.doc, b.result);
    const previous = await this.deps.store.getProps(stored.projectKey);
    const current: Record<string, WarrantProperty> = {};
    let written = 0;
    let unchanged = 0;
    const toWrite: Array<[string, WarrantProperty]> = [];
    for (const [key, value] of Object.entries(desired)) {
      if (b.missing.includes(key)) continue;
      if (!opts.force && sameProp(previous[key], value)) {
        current[key] = value;
        unchanged += 1;
        continue;
      }
      toWrite.push([key, value]);
    }
    const toRemove = [...new Set([...Object.keys(previous), ...(opts.previousKeys ?? [])])].filter((key) => !desired[key]);
    // Property writes are independent per issue: a few at a time, results bound by issue key.
    const [writes, removals] = await Promise.all([
      inBatches(toWrite, JIRA_CONCURRENCY, ([key, value]) => this.deps.appJira.setIssueProperty(key, PROPERTY_KEY, value)),
      inBatches(toRemove, JIRA_CONCURRENCY, (key) => this.deps.appJira.deleteIssueProperty(key, PROPERTY_KEY)),
    ]);
    writes.forEach((r, i) => {
      if (r.status !== 'ok') return;
      current[toWrite[i][0]] = toWrite[i][1];
      written += 1;
    });
    const removed = removals.filter((r) => r.status === 'ok').length;
    await this.deps.store.putProps(stored.projectKey, current);
    return { written, removed, unchanged };
  }

  private async refreshQuietly(stored: StoredCase): Promise<string | null> {
    try {
      await this.refreshIndex(stored);
      return null;
    } catch (error) {
      return error instanceof WarrantError ? error.message : 'The JQL index could not be refreshed; the map above is still computed live.';
    }
  }

  /* -------------------------------------------------------------- permissions */

  async visibleProject(projectKey: string): Promise<{ id: string; key: string; name: string }> {
    const p = await this.deps.userJira.getProject(projectKey);
    if (p.status !== 'ok') throw new WarrantError('PROJECT_NOT_VISIBLE', `Project ${projectKey} is not visible to you.`);
    return p.data;
  }

  async isProjectAdmin(projectKey: string): Promise<boolean> {
    const r = await this.deps.userJira.hasProjectPermission(projectKey, 'ADMINISTER_PROJECTS');
    return r.status === 'ok' && r.data === true;
  }

  async requireProjectAdmin(projectKey: string, action: string): Promise<{ id: string; key: string; name: string }> {
    const project = await this.visibleProject(projectKey);
    if (!(await this.isProjectAdmin(project.key))) throw new WarrantError('NOT_PROJECT_ADMIN', `Only an administrator of ${project.key} can ${action}.`);
    return project;
  }

  /* -------------------------------------------------------------- project page */

  async mapView(projectKey: string, accountId: string) {
    void accountId;
    const project = await this.visibleProject(projectKey);
    const [canAdmin, stored, sample] = await Promise.all([this.isProjectAdmin(project.key), this.deps.store.getCase(project.key), this.deps.store.getSample(project.key)]);
    const base = {
      project,
      canAdmin,
      jql: ATTENTION_JQL,
      projectJql: `project = ${project.key} AND ${ATTENTION_JQL}`,
      sample: sample ? { seededOn: sample.seededOn, issues: Object.fromEntries(Object.entries(sample.issues).map(([ref, i]) => [ref, i.key])) } : null,
    };
    if (!stored) return { ...base, hasCase: false as const };

    const [b, indexError] = await Promise.all([this.bundle(stored, this.deps.userJira), this.refreshQuietly(stored)]);
    const title = `${stored.title} · ${project.name}`;
    const view = renderCase({ doc: b.doc, result: b.result, issues: b.issues, title }, { banner: false });
    const download = renderCase({ doc: b.doc, result: b.result, issues: b.issues, title }, { banner: true });
    const explanations: Record<string, NodeExplanation> = {};
    for (const n of b.doc.nodes) {
      const e = explainNode(b.doc, b.result, b.issues, b.cfg, n.id);
      if (e) explanations[n.id] = e;
    }
    const attention = b.doc.nodes
      .filter((n) => b.result.nodes[n.id] && !['SUPPORTED', 'UNDEVELOPED'].includes(b.result.nodes[n.id].state) && (n.type === 'Solution' || b.result.nodes[n.id].state === 'DEFEATED'))
      .map((n) => ({ node: n.id, issue: n.issue ?? null, state: b.result.nodes[n.id].state, reason: b.result.nodes[n.id].reason }));
    return {
      ...base,
      hasCase: true as const,
      case: { title: stored.title, source: stored.source, savedAt: stored.savedAt, baseline: stored.baseline, elements: b.doc.nodes.length, yaml: stored.yaml },
      result: { root: b.result.root, rootState: b.result.rootState, path: b.result.path, cause: b.result.cause ?? null, verdict: b.result.verdict, evidenceTotal: b.result.evidenceTotal, evidenceSupported: b.result.evidenceSupported, openDefeaters: b.result.openDefeaters },
      counts: stateCounts(b.doc, b.result),
      attention,
      missing: b.missing,
      svg: view.svg,
      svgSize: { width: view.width, height: view.height },
      mode: view.layout.mode,
      downloadSvg: download.svg,
      explanations,
      indexError,
    };
  }

  /** Lints a draft (no storage, no Jira). */
  lint(yaml: unknown): LintReport {
    return lintDraft(yaml);
  }

  async importCase(projectKey: string, accountId: string, yaml: unknown, title: unknown) {
    const project = await this.requireProjectAdmin(projectKey, 'replace the safety case');
    const report = this.lint(yaml);
    if (!report.ok) throw new WarrantError('CASE_INVALID', `The draft has ${report.errors} lint error(s). Fix them before saving.`, report);
    if (report.elements > MAX_ELEMENTS) throw new WarrantError('CASE_TOO_LARGE', `The draft has ${report.elements} elements; the limit is ${MAX_ELEMENTS}.`);
    const text = yaml as string;
    const { doc } = parseGsn2x(text);
    const previous = await this.deps.store.getCase(project.key);
    const stored: StoredCase = {
      projectKey: project.key,
      title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : doc.module.name ? `${doc.module.name} safety case` : 'Imported safety case',
      yaml: text,
      source: 'import',
      baseline: this.deps.clock(),
      assessors: previous?.assessors ?? [],
      savedAt: this.deps.clock(),
      savedBy: accountId,
      boundKeys: boundKeysOf(doc),
    };
    await this.deps.store.putCase(stored);
    try {
      await this.refreshIndex(stored, { previousKeys: previous?.boundKeys ?? [] });
    } catch {
      /* the map recomputes live; the sweep repairs the index */
    }
    return this.mapView(project.key, accountId);
  }

  /* -------------------------------------------------------------- issue panel */

  private async casesFor(issue: EvidenceIssue): Promise<StoredCase[]> {
    const cases = await this.deps.store.listCases();
    const isDefeater = issue.labels.includes('defeater');
    const projectKey = issue.key.slice(0, issue.key.lastIndexOf('-'));
    return cases.filter(
      (c) =>
        c.boundKeys.includes(issue.key) ||
        (isDefeater && (c.boundKeys.some((k) => issue.links.includes(k)) || (c.projectKey === projectKey && issue.labels.some((l) => l.startsWith('warrant:'))))),
    );
  }

  async panelView(issueKey: string, accountId: string) {
    const ev = await this.deps.userJira.getEvidence(issueKey);
    if (ev.status !== 'ok') throw new WarrantError('ISSUE_NOT_VISIBLE', `Issue ${issueKey} is not visible to you.`);
    const issue = ev.data;
    const [cases, canEditR, review] = await Promise.all([this.casesFor(issue), this.deps.userJira.hasIssuePermission(issue.key, 'EDIT_ISSUES'), this.deps.store.getReview(issue.key)]);
    const canEdit = canEditR.status === 'ok' && canEditR.data === true;
    const roles: Array<IssueRole & { projectKey: string }> = [];
    const summaries: Array<{ projectKey: string; title: string; root: string; rootState: NodeState; headline: string; detail: string }> = [];
    let baseline: string | null = null;
    let stale = false;
    let independence: IndependenceStatus | null = null;
    for (const c of cases) {
      let b: CaseBundle;
      try {
        b = await this.bundle(c, this.deps.userJira);
      } catch (error) {
        if (error instanceof WarrantError && error.code === 'CASE_INVALID') continue;
        throw error;
      }
      summaries.push({ projectKey: c.projectKey, title: c.title, root: b.result.root, rootState: b.result.rootState, headline: b.result.verdict.headline, detail: b.result.verdict.detail });
      for (const r of rolesForIssue(b.doc, b.result, issue.key)) {
        roles.push({ ...r, projectKey: c.projectKey });
        if (r.state === 'STALE') stale = true;
        if (r.independence?.required) independence = r.independence;
      }
      if (c.boundKeys.includes(issue.key) && !baseline) baseline = review?.baselineChange ?? c.baseline;
    }
    const bound = roles.some((r) => r.kind === 'bound' && r.nodeType === 'Solution');
    let canMarkReviewed = false;
    let markReviewedReason: string;
    if (!bound) markReviewedReason = 'Only evidence (a Solution bound to this issue) has a review baseline.';
    else if (!canEdit) markReviewedReason = `You need Edit issues permission on ${issue.key} to record a review baseline.`;
    else if (issue.statusCategory !== 'done') markReviewedReason = `Move ${issue.key} to Done before recording a review baseline.`;
    else {
      canMarkReviewed = true;
      markReviewedReason = stale ? 'The evidence changed after its last review. Record the current version as reviewed once you have checked it.' : 'Records the current version of this evidence as reviewed by you.';
    }
    return {
      issue: { key: issue.key, summary: issue.summary, status: issue.status, statusCategory: issue.statusCategory, lastTrackedChange: issue.lastTrackedChange ?? null, authorName: issue.authorName ?? null, isDefeater: issue.labels.includes('defeater') },
      cases: summaries,
      roles,
      review: review
        ? { reviewedAt: review.reviewedAt, baselineChange: review.baselineChange, reviewer: review.reviewer === accountId ? 'you' : review.reviewer === issue.author ? 'the evidence author' : 'a different Jira account', reviewerIsAuthor: review.reviewer === issue.author }
        : null,
      baseline,
      stale,
      independence,
      canEdit,
      canMarkReviewed,
      markReviewedReason,
      jql: ATTENTION_JQL,
    };
  }

  async markReviewed(issueKey: string, accountId: string) {
    const perm = await this.deps.userJira.hasIssuePermission(issueKey, 'EDIT_ISSUES');
    if (perm.status !== 'ok' || perm.data !== true) throw new WarrantError('NO_EDIT_PERMISSION', `You need Edit issues permission on ${issueKey} to record a review baseline.`);
    const ev = await this.deps.userJira.getEvidence(issueKey);
    if (ev.status !== 'ok') throw new WarrantError('ISSUE_NOT_VISIBLE', `Issue ${issueKey} is not visible to you.`);
    const cases = (await this.casesFor(ev.data)).filter((c) => c.boundKeys.includes(ev.data.key));
    if (!cases.length) throw new WarrantError('NOT_EVIDENCE', `${ev.data.key} is not bound to any element of a Warrant safety case.`);
    if (ev.data.statusCategory !== 'done') throw new WarrantError('NOT_DONE', `Move ${ev.data.key} to Done before recording a review baseline.`);
    const now = this.deps.clock();
    await this.deps.store.putReview(ev.data.key, { reviewer: accountId, reviewedAt: now, baselineChange: ev.data.lastTrackedChange ?? now });
    for (const c of cases) await this.refreshQuietly(c);
    return this.panelView(ev.data.key, accountId);
  }

  /* -------------------------------------------------------------- Rovo / MCP */

  /** Project for an action: explicit input, then the Rovo context, then the only case the caller can see. */
  async resolveProject(explicit: string | null, contextProject: string | null, contextIssue: string | null): Promise<string> {
    const pick = explicit || contextProject || (contextIssue && contextIssue.includes('-') ? contextIssue.slice(0, contextIssue.lastIndexOf('-')) : null);
    if (pick) return pick.toUpperCase();
    const cases = await this.deps.store.listCases();
    const visible: string[] = [];
    for (const c of cases) if ((await this.deps.userJira.getProject(c.projectKey)).status === 'ok') visible.push(c.projectKey);
    if (visible.length === 1) return visible[0];
    if (visible.length === 0) throw new WarrantError('NO_CASE', 'No Warrant safety case is visible to you. Open a project\'s Warrant page and seed the AEB sample or import a gsn2x case.');
    throw new WarrantError('NEED_PROJECT', `Several projects have a safety case (${visible.join(', ')}). Pass projectKey.`);
  }

  async caseBundleForUser(projectKey: string): Promise<CaseBundle> {
    await this.visibleProject(projectKey);
    const stored = await this.deps.store.getCase(projectKey);
    if (!stored) throw new WarrantError('NO_CASE', `Project ${projectKey} has no Warrant safety case yet.`);
    const b = await this.bundle(stored, this.deps.userJira);
    await this.refreshQuietly(stored);
    return b;
  }

  /* -------------------------------------------------------------- triggers + sweep (app view) */

  async onIssueEvent(event: IssueEventLike): Promise<{ handled: boolean; reason?: string; recomputed: number }> {
    const key = String(event?.issue?.key ?? '').toUpperCase();
    if (!key) return { handled: false, reason: 'no issue key', recomputed: 0 };
    const labels = (event?.issue?.fields?.labels ?? []).map(String);
    const labelChange = (event?.changelog?.items ?? []).some((i) => String(i.field ?? '').toLowerCase() === 'labels' && /defeater/.test(`${i.fromString ?? ''} ${i.toString ?? ''}`));
    const cases = await this.deps.store.listCases();
    const affected = labels.includes('defeater') || labelChange ? cases : cases.filter((c) => c.boundKeys.includes(key));
    if (!affected.length) return { handled: false, reason: 'issue is not part of a safety case', recomputed: 0 };
    let recomputed = 0;
    for (const c of affected) if ((await this.refreshQuietly(c)) === null) recomputed += 1;
    return { handled: true, recomputed };
  }

  async onLinkEvent(): Promise<{ handled: boolean; recomputed: number }> {
    const cases = await this.deps.store.listCases(25);
    let recomputed = 0;
    for (const c of cases) if ((await this.refreshQuietly(c)) === null) recomputed += 1;
    return { handled: cases.length > 0, recomputed };
  }

  async sweep(): Promise<{ cases: number; written: number; failed: number }> {
    const cases = await this.deps.store.listCases();
    let written = 0;
    let failed = 0;
    for (const c of cases) {
      try {
        written += (await this.refreshIndex(c, { force: true })).written;
      } catch {
        failed += 1;
      }
    }
    return { cases: cases.length, written, failed };
  }
}

export interface IssueEventLike {
  eventType?: string;
  issue?: { id?: string | number; key?: string; fields?: { labels?: string[] } };
  changelog?: { items?: Array<{ field?: string; fromString?: string | null; toString?: string | null }> };
}
