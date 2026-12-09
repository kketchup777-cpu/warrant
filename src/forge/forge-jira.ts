/**
 * JiraGateway over Forge's `requestJira`.
 *
 * `createForgeJira('user')` runs every call as the invoking user, so Jira's own browse permissions
 * bound what the project page, issue panel or a Rovo/MCP action can see. `createForgeJira('app')` is
 * used for the writes Warrant owns (the `warrant` issue property, the sample issues after a
 * project-admin check) and for triggers and the hourly sweep, which have no user.
 *
 * Every request is a `route` tagged template with values interpolated, never a whole path.
 * Scopes: read:jira-work (reads, mypermissions, search) and write:jira-work (create, transition,
 * link, delete, issue property). No manage:jira-project: Warrant never creates versions or edits
 * project configuration.
 */

import api, { route } from '@forge/api';
import type { Route } from '@forge/api';

import type { EvidenceIssue } from '../core/types';
import { mapHttpFailure, textToAdf, type CreateIssueInput, type JiraGateway, type JiraIssueType, type JiraLinkType, type JiraProject, type JiraResult, type ProjectPermission, type StatusCategory } from './jira';
import { EVIDENCE_FIELDS, normalizeIssue, type RawIssue } from './normalize';

type Actor = 'user' | 'app';

interface CallResult {
  ok: boolean;
  status: number;
  body: unknown;
}

class ForgeJira implements JiraGateway {
  private readonly actor: Actor;

  constructor(actor: Actor) {
    this.actor = actor;
  }

  private async call(path: Route, init: { method?: string; body?: unknown } = {}): Promise<CallResult> {
    const client = this.actor === 'user' ? api.asUser() : api.asApp();
    const res = await client.requestJira(path, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    let body: unknown = null;
    if (res.status !== 204) {
      const text = await res.text();
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
    }
    return { ok: res.ok, status: res.status, body };
  }

  private static map<T>(r: CallResult, pick: (body: unknown) => T): JiraResult<T> {
    if (!r.ok) {
      const msg = (r.body as { errorMessages?: string[] } | null)?.errorMessages?.[0];
      return mapHttpFailure(r.status, typeof msg === 'string' ? msg : undefined);
    }
    return { status: 'ok', data: pick(r.body) };
  }

  async getProject(projectKey: string): Promise<JiraResult<JiraProject>> {
    const r = await this.call(route`/rest/api/3/project/${projectKey}`);
    return ForgeJira.map(r, (d) => {
      const p = d as { id?: string | number; key?: string; name?: string };
      return { id: String(p.id ?? ''), key: String(p.key ?? ''), name: String(p.name ?? '') };
    });
  }

  async hasProjectPermission(projectKey: string, permission: ProjectPermission): Promise<JiraResult<boolean>> {
    const r = await this.call(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=${permission}`);
    return ForgeJira.map(r, (d) => (d as { permissions?: Record<string, { havePermission?: boolean }> }).permissions?.[permission]?.havePermission === true);
  }

  async hasIssuePermission(issueKey: string, permission: 'EDIT_ISSUES'): Promise<JiraResult<boolean>> {
    const r = await this.call(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${permission}`);
    return ForgeJira.map(r, (d) => (d as { permissions?: Record<string, { havePermission?: boolean }> }).permissions?.[permission]?.havePermission === true);
  }

  async getEvidence(issueKey: string): Promise<JiraResult<EvidenceIssue>> {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}?fields=${EVIDENCE_FIELDS.join(',')}&expand=changelog`);
    return ForgeJira.map(r, (d) => normalizeIssue(d as RawIssue));
  }

  async searchOpenDefeaters(): Promise<JiraResult<EvidenceIssue[]>> {
    const r = await this.call(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: { jql: 'labels = defeater AND statusCategory != Done ORDER BY key ASC', maxResults: 100, fields: EVIDENCE_FIELDS },
    });
    return ForgeJira.map(r, (d) => ((d as { issues?: RawIssue[] }).issues ?? []).map(normalizeIssue));
  }

  async getIssueTypes(projectId: string): Promise<JiraResult<JiraIssueType[]>> {
    const r = await this.call(route`/rest/api/3/project/${projectId}?expand=issueTypes`);
    return ForgeJira.map(r, (d) =>
      ((d as { issueTypes?: Array<{ id?: string | number; name?: string; subtask?: boolean; hierarchyLevel?: number }> }).issueTypes ?? []).map((t) => ({
        id: String(t.id ?? ''),
        name: String(t.name ?? ''),
        subtask: t.subtask === true || (typeof t.hierarchyLevel === 'number' && t.hierarchyLevel < 0),
      })),
    );
  }

  async getLinkTypes(): Promise<JiraResult<JiraLinkType[]>> {
    const r = await this.call(route`/rest/api/3/issueLinkType`);
    return ForgeJira.map(r, (d) =>
      ((d as { issueLinkTypes?: Array<{ id?: string | number; name?: string; inward?: string; outward?: string }> }).issueLinkTypes ?? []).map((t) => ({
        id: String(t.id ?? ''),
        name: String(t.name ?? ''),
        inward: String(t.inward ?? ''),
        outward: String(t.outward ?? ''),
      })),
    );
  }

  async createIssue(input: CreateIssueInput): Promise<JiraResult<{ id: string; key: string }>> {
    const r = await this.call(route`/rest/api/3/issue`, {
      method: 'POST',
      body: {
        fields: {
          project: { id: input.projectId },
          issuetype: { id: input.issueTypeId },
          summary: input.summary,
          description: textToAdf(input.description),
          labels: input.labels,
        },
      },
    });
    return ForgeJira.map(r, (d) => {
      const c = d as { id?: string | number; key?: string };
      return { id: String(c.id ?? ''), key: String(c.key ?? '') };
    });
  }

  async transitionToCategory(issueKey: string, category: StatusCategory): Promise<JiraResult<{ status: string }>> {
    const list = await this.call(route`/rest/api/3/issue/${issueKey}/transitions`);
    if (!list.ok) return mapHttpFailure(list.status);
    const transitions = ((list.body as { transitions?: Array<{ id?: string; to?: { name?: string; statusCategory?: { key?: string } } }> }).transitions ?? []).filter(
      (t) => t.to?.statusCategory?.key === category,
    );
    const pick = transitions.find((t) => /^(done|closed|resolved)$/i.test(String(t.to?.name ?? ''))) ?? transitions[0];
    if (!pick?.id) return { status: 'error', message: `No transition into a ${category} status is available for ${issueKey}` };
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body: { transition: { id: pick.id } } });
    return ForgeJira.map(r, () => ({ status: String(pick.to?.name ?? category) }));
  }

  async createIssueLink(typeName: string, inwardKey: string, outwardKey: string): Promise<JiraResult<null>> {
    const r = await this.call(route`/rest/api/3/issueLink`, {
      method: 'POST',
      body: { type: { name: typeName }, inwardIssue: { key: inwardKey }, outwardIssue: { key: outwardKey } },
    });
    return ForgeJira.map(r, () => null);
  }

  async deleteIssue(issueKeyOrId: string): Promise<JiraResult<null>> {
    const r = await this.call(route`/rest/api/3/issue/${issueKeyOrId}`, { method: 'DELETE' });
    return ForgeJira.map(r, () => null);
  }

  async setIssueProperty(issueKey: string, propertyKey: string, value: unknown): Promise<JiraResult<null>> {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, { method: 'PUT', body: value });
    return ForgeJira.map(r, () => null);
  }

  async deleteIssueProperty(issueKey: string, propertyKey: string): Promise<JiraResult<null>> {
    const r = await this.call(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, { method: 'DELETE' });
    return ForgeJira.map(r, () => null);
  }
}

export function createForgeJira(actor: Actor): JiraGateway {
  return new ForgeJira(actor);
}
