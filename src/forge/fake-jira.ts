/**
 * In-memory Jira for tests and the offline demo. It models exactly what Warrant depends on:
 * per-account browse / edit / administer permissions, status categories and transitions, labels,
 * issue links, changelog timestamps, issue properties (with a JQL-style property search), and the
 * `avi:jira:*` events Forge would deliver. Issues are returned in Jira's REST shape and pass through
 * the same `normalizeIssue` as production.
 *
 * Changes made by the app itself emit no events (the manifest sets `filter.ignoreSelf: true`).
 */

import type { EvidenceIssue } from '../core/types';
import type { CreateIssueInput, JiraGateway, JiraIssueType, JiraLinkType, JiraProject, JiraResult, ProjectPermission, StatusCategory } from './jira';
import { normalizeIssue, type RawIssue } from './normalize';

export const APP_ACCOUNT = 'app-warrant';

export const STATUSES: Record<string, StatusCategory> = { 'To Do': 'new', 'In Progress': 'indeterminate', Reopened: 'indeterminate', Done: 'done' };
const CATEGORY_TARGET: Record<StatusCategory, string> = { new: 'To Do', indeterminate: 'In Progress', done: 'Done' };

export interface FakeIssue {
  id: string;
  key: string;
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description: string;
  labels: string[];
  status: string;
  reporter: { accountId: string; displayName: string };
  created: string;
  statusCategoryChanged: string;
  changelog: Array<{ created: string; field: string; from: string | null; to: string | null }>;
  links: Array<{ id: string; typeName: string; other: string }>;
  properties: Record<string, unknown>;
}

export interface Viewer {
  accountId: string;
  displayName: string;
  browse: Set<string>;
  edit: Set<string>;
  admin: Set<string>;
}

export interface FakeEvent {
  eventType: 'avi:jira:updated:issue' | 'avi:jira:created:issuelink' | 'avi:jira:deleted:issuelink';
  issue?: { id: string; key: string; fields: { labels: string[]; status: { name: string } } };
  changelog?: { items: Array<{ field: string; fromString: string | null; toString: string | null }> };
  issueLink?: { id: string; sourceIssueId: string; destinationIssueId: string };
  atlassianId: string;
}

const ISSUE_TYPES: JiraIssueType[] = [
  { id: '10001', name: 'Task', subtask: false },
  { id: '10002', name: 'Bug', subtask: false },
  { id: '10003', name: 'Sub-task', subtask: true },
];
const LINK_TYPES: JiraLinkType[] = [
  { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
  { id: '10003', name: 'Relates', inward: 'relates to', outward: 'relates to' },
];

/** ISO → Jira REST timestamp (2027-01-12T08:01:00.000+0000). */
const jiraTime = (iso: string) => iso.replace(/Z$/, '+0000');

export class FakeWorld {
  private clockMs: number;
  private nextId = 10100;
  private nextLinkId = 20000;
  readonly projects = new Map<string, JiraProject & { counter: number }>();
  readonly issues = new Map<string, FakeIssue>();
  readonly viewers = new Map<string, Viewer>();
  readonly emitted: FakeEvent[] = [];
  readonly dropped: FakeEvent[] = [];
  /** Gateway method names that fail with a 503 on their next call (outage simulation). */
  readonly failNext = new Set<string>();
  private listeners: Array<(e: FakeEvent) => Promise<unknown>> = [];
  private dropCount = 0;

  constructor(startIso: string) {
    this.clockMs = Date.parse(startIso);
  }

  now(): string {
    return new Date(this.clockMs).toISOString();
  }

  /** Advances the clock (every mutation moves it one minute) and returns the new time. */
  tick(minutes = 1): string {
    this.clockMs += minutes * 60_000;
    return this.now();
  }

  addProject(key: string, name: string, firstNumber = 1): JiraProject {
    const p = { id: String(10000 + this.projects.size + 1), key, name, counter: firstNumber - 1 };
    this.projects.set(key, p);
    return { id: p.id, key, name };
  }

  addViewer(accountId: string, displayName: string, perms: { browse?: string[]; edit?: string[]; admin?: string[] }): Viewer {
    const v: Viewer = { accountId, displayName, browse: new Set(perms.browse ?? []), edit: new Set(perms.edit ?? []), admin: new Set(perms.admin ?? []) };
    this.viewers.set(accountId, v);
    return v;
  }

  onEvent(fn: (e: FakeEvent) => Promise<unknown>): void {
    this.listeners.push(fn);
  }

  /** The next `n` events are lost, the way a real delivery can be. */
  dropNextEvents(n: number): void {
    this.dropCount += n;
  }

  private async emit(e: FakeEvent): Promise<void> {
    if (this.dropCount > 0) {
      this.dropCount -= 1;
      this.dropped.push(e);
      return;
    }
    this.emitted.push(e);
    for (const l of this.listeners) await l(e);
  }

  issue(key: string): FakeIssue | undefined {
    return this.issues.get(key.toUpperCase());
  }

  issueById(idOrKey: string): FakeIssue | undefined {
    return this.issue(idOrKey) ?? [...this.issues.values()].find((i) => i.id === idOrKey);
  }

  property(key: string, prop = 'warrant'): unknown {
    return this.issue(key)?.properties[prop];
  }

  /** `issue.property[warrant].state in (...)` as Jira's index would answer it. */
  searchByPropertyState(states: string[], prop = 'warrant'): string[] {
    return [...this.issues.values()]
      .filter((i) => states.includes(String((i.properties[prop] as { state?: string } | undefined)?.state)))
      .map((i) => i.key)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }

  displayName(accountId: string): string {
    return accountId === APP_ACCOUNT ? 'Warrant (app)' : this.viewers.get(accountId)?.displayName ?? accountId;
  }

  /* ---------------------------------------------------------- raw mutations */

  createRaw(actor: string, input: { projectKey: string; issueTypeId?: string; summary: string; description?: string; labels?: string[]; status?: string }): FakeIssue {
    const p = this.projects.get(input.projectKey);
    if (!p) throw new Error(`No project ${input.projectKey}`);
    p.counter += 1;
    const at = this.tick();
    const issue: FakeIssue = {
      id: String(this.nextId++),
      key: `${p.key}-${p.counter}`,
      projectKey: p.key,
      issueTypeId: input.issueTypeId ?? '10001',
      summary: input.summary,
      description: input.description ?? '',
      labels: [...(input.labels ?? [])],
      status: input.status ?? 'To Do',
      reporter: { accountId: actor, displayName: this.displayName(actor) },
      created: at,
      statusCategoryChanged: at,
      changelog: [],
      links: [],
      properties: {},
    };
    this.issues.set(issue.key, issue);
    return issue;
  }

  private setStatus(issue: FakeIssue, status: string): { from: string; to: string } {
    const from = issue.status;
    const at = this.tick();
    issue.status = status;
    issue.changelog.push({ created: at, field: 'status', from, to: status });
    if (STATUSES[from] !== STATUSES[status]) issue.statusCategoryChanged = at;
    return { from, to: status };
  }

  private link(a: FakeIssue, b: FakeIssue, typeName: string): string {
    const id = String(this.nextLinkId++);
    a.links.push({ id, typeName, other: b.key });
    b.links.push({ id, typeName, other: a.key });
    this.tick();
    return id;
  }

  private updatedEvent(actor: string, issue: FakeIssue, items: Array<{ field: string; fromString: string | null; toString: string | null }>): FakeEvent {
    return {
      eventType: 'avi:jira:updated:issue',
      issue: { id: issue.id, key: issue.key, fields: { labels: [...issue.labels], status: { name: issue.status } } },
      changelog: { items },
      atlassianId: actor,
    };
  }

  /* ---------------------------------------------------------- user edits (emit events) */

  private requireEdit(actor: string, issue: FakeIssue | undefined, key: string): FakeIssue {
    if (!issue) throw new Error(`No issue ${key}`);
    const v = this.viewers.get(actor);
    if (!v || !v.edit.has(issue.projectKey)) throw new Error(`${actor} cannot edit ${key}`);
    return issue;
  }

  async userTransition(actor: string, key: string, status: string): Promise<void> {
    if (!(status in STATUSES)) throw new Error(`Unknown status ${status}`);
    const issue = this.requireEdit(actor, this.issue(key), key);
    const { from, to } = this.setStatus(issue, status);
    await this.emit(this.updatedEvent(actor, issue, [{ field: 'status', fromString: from, toString: to }]));
  }

  async userEditDescription(actor: string, key: string, text: string): Promise<void> {
    const issue = this.requireEdit(actor, this.issue(key), key);
    const from = issue.description;
    issue.description = text;
    issue.changelog.push({ created: this.tick(), field: 'description', from, to: text });
    await this.emit(this.updatedEvent(actor, issue, [{ field: 'description', fromString: from, toString: text }]));
  }

  async userComment(actor: string, key: string): Promise<void> {
    const issue = this.requireEdit(actor, this.issue(key), key);
    this.tick();
    await this.emit(this.updatedEvent(actor, issue, []));
  }

  async userSetLabels(actor: string, key: string, labels: string[]): Promise<void> {
    const issue = this.requireEdit(actor, this.issue(key), key);
    const from = issue.labels.join(' ');
    issue.labels = [...labels];
    issue.changelog.push({ created: this.tick(), field: 'labels', from, to: labels.join(' ') });
    await this.emit(this.updatedEvent(actor, issue, [{ field: 'labels', fromString: from, toString: labels.join(' ') }]));
  }

  async userCreateIssue(actor: string, projectKey: string, summary: string, labels: string[] = [], status = 'To Do'): Promise<string> {
    const v = this.viewers.get(actor);
    if (!v || !v.edit.has(projectKey)) throw new Error(`${actor} cannot create in ${projectKey}`);
    const issue = this.createRaw(actor, { projectKey, summary, labels, status, issueTypeId: labels.includes('defeater') ? '10002' : '10001' });
    return issue.key;
  }

  async userLink(actor: string, fromKey: string, toKey: string, typeName = 'Relates'): Promise<void> {
    const a = this.requireEdit(actor, this.issue(fromKey), fromKey);
    const b = this.issue(toKey);
    if (!b) throw new Error(`No issue ${toKey}`);
    const id = this.link(a, b, typeName);
    await this.emit({ eventType: 'avi:jira:created:issuelink', issueLink: { id, sourceIssueId: a.id, destinationIssueId: b.id }, atlassianId: actor });
  }

  async userUnlink(actor: string, fromKey: string, toKey: string): Promise<void> {
    const a = this.requireEdit(actor, this.issue(fromKey), fromKey);
    const b = this.issue(toKey);
    if (!b) throw new Error(`No issue ${toKey}`);
    const link = a.links.find((l) => l.other === b.key);
    if (!link) return;
    a.links = a.links.filter((l) => l.id !== link.id);
    b.links = b.links.filter((l) => l.id !== link.id);
    this.tick();
    await this.emit({ eventType: 'avi:jira:deleted:issuelink', issueLink: { id: link.id, sourceIssueId: a.id, destinationIssueId: b.id }, atlassianId: actor });
  }

  /* ---------------------------------------------------------- REST shape */

  raw(issue: FakeIssue, actor: string): RawIssue {
    return {
      id: issue.id,
      key: issue.key,
      fields: {
        summary: issue.summary,
        status: { name: issue.status, statusCategory: { key: STATUSES[issue.status] } },
        labels: [...issue.labels],
        issuelinks: issue.links.filter((l) => this.canBrowse(actor, this.issue(l.other)?.projectKey)).map((l) => ({ outwardIssue: { key: l.other } })),
        reporter: { accountId: issue.reporter.accountId, displayName: issue.reporter.displayName },
        created: jiraTime(issue.created),
        statuscategorychangedate: jiraTime(issue.statusCategoryChanged),
      },
      changelog: { histories: issue.changelog.map((c) => ({ created: jiraTime(c.created), items: [{ field: c.field }] })) },
    };
  }

  canBrowse(actor: string, projectKey: string | undefined): boolean {
    if (!projectKey) return false;
    if (actor === APP_ACCOUNT) return true;
    return this.viewers.get(actor)?.browse.has(projectKey) ?? false;
  }

  as(actor: string): JiraGateway {
    return new FakeGateway(this, actor);
  }
}

class FakeGateway implements JiraGateway {
  private readonly w: FakeWorld;
  private readonly actor: string;

  constructor(world: FakeWorld, actor: string) {
    this.w = world;
    this.actor = actor;
  }

  private outage(method: string): JiraResult<never> | null {
    if (!this.w.failNext.has(method)) return null;
    this.w.failNext.delete(method);
    return { status: 'error', httpStatus: 503, message: 'Service unavailable (simulated)' };
  }

  private visible(key: string): FakeIssue | undefined {
    const i = this.w.issueById(key);
    return i && this.w.canBrowse(this.actor, i.projectKey) ? i : undefined;
  }

  private viewer(): Viewer | undefined {
    return this.w.viewers.get(this.actor);
  }

  private isApp(): boolean {
    return this.actor === APP_ACCOUNT;
  }

  async getProject(projectKey: string): Promise<JiraResult<JiraProject>> {
    const p = this.w.projects.get(projectKey) ?? [...this.w.projects.values()].find((x) => x.id === projectKey);
    if (!p || !this.w.canBrowse(this.actor, p.key)) return { status: 'missing' };
    return { status: 'ok', data: { id: p.id, key: p.key, name: p.name } };
  }

  async hasProjectPermission(projectKey: string, permission: ProjectPermission): Promise<JiraResult<boolean>> {
    if (this.isApp()) return { status: 'ok', data: true };
    const v = this.viewer();
    if (!v) return { status: 'ok', data: false };
    return { status: 'ok', data: permission === 'ADMINISTER_PROJECTS' ? v.admin.has(projectKey) : v.browse.has(projectKey) };
  }

  async hasIssuePermission(issueKey: string, permission: 'EDIT_ISSUES'): Promise<JiraResult<boolean>> {
    void permission;
    const i = this.visible(issueKey);
    if (!i) return { status: 'ok', data: false };
    if (this.isApp()) return { status: 'ok', data: true };
    return { status: 'ok', data: this.viewer()?.edit.has(i.projectKey) ?? false };
  }

  async getEvidence(issueKey: string): Promise<JiraResult<EvidenceIssue>> {
    const down = this.outage('getEvidence');
    if (down) return down;
    const i = this.visible(issueKey);
    if (!i) return { status: 'missing' };
    return { status: 'ok', data: normalizeIssue(this.w.raw(i, this.actor)) };
  }

  async searchOpenDefeaters(): Promise<JiraResult<EvidenceIssue[]>> {
    const down = this.outage('searchOpenDefeaters');
    if (down) return down;
    const list = [...this.w.issues.values()]
      .filter((i) => i.labels.includes('defeater') && STATUSES[i.status] !== 'done' && this.w.canBrowse(this.actor, i.projectKey))
      .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
      .slice(0, 100);
    return { status: 'ok', data: list.map((i) => normalizeIssue(this.w.raw(i, this.actor))) };
  }

  async getIssueTypes(projectId: string): Promise<JiraResult<JiraIssueType[]>> {
    const p = await this.getProject(projectId);
    return p.status === 'ok' ? { status: 'ok', data: ISSUE_TYPES.map((t) => ({ ...t })) } : p;
  }

  async getLinkTypes(): Promise<JiraResult<JiraLinkType[]>> {
    return { status: 'ok', data: LINK_TYPES.map((t) => ({ ...t })) };
  }

  async createIssue(input: CreateIssueInput): Promise<JiraResult<{ id: string; key: string }>> {
    const p = [...this.w.projects.values()].find((x) => x.id === input.projectId);
    if (!p) return { status: 'missing' };
    if (!this.isApp() && !this.viewer()?.edit.has(p.key)) return { status: 'denied' };
    const issue = this.w.createRaw(this.actor, { projectKey: p.key, issueTypeId: input.issueTypeId, summary: input.summary, description: input.description, labels: input.labels });
    return { status: 'ok', data: { id: issue.id, key: issue.key } };
  }

  async transitionToCategory(issueKey: string, category: StatusCategory): Promise<JiraResult<{ status: string }>> {
    const i = this.visible(issueKey);
    if (!i) return { status: 'missing' };
    if (!this.isApp() && !this.viewer()?.edit.has(i.projectKey)) return { status: 'denied' };
    const target = CATEGORY_TARGET[category];
    if (i.status !== target) {
      const from = i.status;
      const at = this.w.tick();
      i.status = target;
      i.changelog.push({ created: at, field: 'status', from, to: target });
      if (STATUSES[from] !== category) i.statusCategoryChanged = at;
    }
    return { status: 'ok', data: { status: target } };
  }

  async createIssueLink(typeName: string, inwardKey: string, outwardKey: string): Promise<JiraResult<null>> {
    const a = this.visible(inwardKey);
    const b = this.visible(outwardKey);
    if (!a || !b) return { status: 'missing' };
    const id = String(Date.parse(this.w.tick()));
    a.links.push({ id, typeName, other: b.key });
    b.links.push({ id, typeName, other: a.key });
    return { status: 'ok', data: null };
  }

  async deleteIssue(issueKeyOrId: string): Promise<JiraResult<null>> {
    const i = this.visible(issueKeyOrId);
    if (!i) return { status: 'missing' };
    if (!this.isApp() && !this.viewer()?.admin.has(i.projectKey)) return { status: 'denied' };
    this.w.issues.delete(i.key);
    for (const other of this.w.issues.values()) other.links = other.links.filter((l) => l.other !== i.key);
    this.w.tick();
    return { status: 'ok', data: null };
  }

  async setIssueProperty(issueKey: string, propertyKey: string, value: unknown): Promise<JiraResult<null>> {
    const i = this.visible(issueKey);
    if (!i) return { status: 'missing' };
    if (!this.isApp() && !this.viewer()?.edit.has(i.projectKey)) return { status: 'denied' };
    i.properties[propertyKey] = structuredClone(value);
    return { status: 'ok', data: null };
  }

  async deleteIssueProperty(issueKey: string, propertyKey: string): Promise<JiraResult<null>> {
    const i = this.visible(issueKey);
    if (!i) return { status: 'missing' };
    if (!(propertyKey in i.properties)) return { status: 'missing' };
    delete i.properties[propertyKey];
    return { status: 'ok', data: null };
  }
}
