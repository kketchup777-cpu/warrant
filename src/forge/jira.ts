/**
 * JiraGateway: the only surface Warrant uses to talk to Jira.
 *
 * Two implementations share it:
 *   forge-jira.ts  `api.asUser()` / `api.asApp()` `requestJira(route…)` inside Forge;
 *   fake-jira.ts   an in-memory Jira for tests and the offline demo.
 *
 * Every call needs only read:jira-work or write:jira-work (see PRIVACY.md for the endpoint list).
 * Permission outcomes are values, never exceptions. Jira answers 404 for an issue the caller cannot
 * browse, so `missing` is also what an unauthorised viewer gets; callers treat both as "unknown",
 * never as green.
 */

import type { EvidenceIssue } from '../core/types';

export type JiraFailure = { status: 'denied' } | { status: 'missing' } | { status: 'error'; httpStatus?: number; message?: string };
export type JiraResult<T> = { status: 'ok'; data: T } | JiraFailure;

export interface JiraProject {
  id: string;
  key: string;
  name: string;
}

export interface JiraIssueType {
  id: string;
  name: string;
  subtask: boolean;
}

export interface JiraLinkType {
  id: string;
  name: string;
  inward: string;
  outward: string;
}

export interface CreateIssueInput {
  projectId: string;
  issueTypeId: string;
  summary: string;
  description: string;
  labels: string[];
}

export type ProjectPermission = 'ADMINISTER_PROJECTS' | 'BROWSE_PROJECTS';
export type StatusCategory = 'new' | 'indeterminate' | 'done';

export interface JiraGateway {
  getProject(projectKey: string): Promise<JiraResult<JiraProject>>;
  /** `GET /rest/api/3/mypermissions?projectKey=…` for the caller. */
  hasProjectPermission(projectKey: string, permission: ProjectPermission): Promise<JiraResult<boolean>>;
  /** `GET /rest/api/3/mypermissions?issueKey=…` for the caller. */
  hasIssuePermission(issueKey: string, permission: 'EDIT_ISSUES'): Promise<JiraResult<boolean>>;
  /** One issue with its tracked-change time (from the changelog). */
  getEvidence(issueKey: string): Promise<JiraResult<EvidenceIssue>>;
  /** Open issues labelled `defeater` that the caller can see (at most 100). */
  searchOpenDefeaters(): Promise<JiraResult<EvidenceIssue[]>>;
  getIssueTypes(projectId: string): Promise<JiraResult<JiraIssueType[]>>;
  getLinkTypes(): Promise<JiraResult<JiraLinkType[]>>;
  createIssue(input: CreateIssueInput): Promise<JiraResult<{ id: string; key: string }>>;
  /** Moves the issue along the first available transition into `category`. */
  transitionToCategory(issueKey: string, category: StatusCategory): Promise<JiraResult<{ status: string }>>;
  createIssueLink(typeName: string, inwardKey: string, outwardKey: string): Promise<JiraResult<null>>;
  deleteIssue(issueKeyOrId: string): Promise<JiraResult<null>>;
  setIssueProperty(issueKey: string, propertyKey: string, value: unknown): Promise<JiraResult<null>>;
  deleteIssueProperty(issueKey: string, propertyKey: string): Promise<JiraResult<null>>;
}

export function mapHttpFailure(status: number, message?: string): JiraFailure {
  if (status === 401 || status === 403) return { status: 'denied' };
  if (status === 404) return { status: 'missing' };
  return { status: 'error', httpStatus: status, message };
}

export function isOk<T>(r: JiraResult<T>): r is { status: 'ok'; data: T } {
  return r.status === 'ok';
}

/** Minimal ADF document for a plain-text description. */
export function textToAdf(text: string): unknown {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
  };
}
