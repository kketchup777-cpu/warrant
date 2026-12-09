/**
 * Raw Jira REST issue JSON → EvidenceIssue. No Forge imports, so tests feed it captured shapes.
 *
 * "Tracked change" = the newest changelog entry touching a field that changes what the evidence
 * says (status, resolution, summary, description, attachments, fix versions, affected versions),
 * falling back to `statuscategorychangedate` and then `created`. Comments, labels, links and Warrant's
 * own issue property never count, so linking a defeater or commenting does not make evidence stale.
 */

import type { EvidenceIssue } from '../core/types';

export const TRACKED_FIELDS = new Set(['status', 'resolution', 'summary', 'description', 'attachment', 'fix version', 'fixversions', 'version', 'versions']);

export const EVIDENCE_FIELDS = ['summary', 'status', 'labels', 'issuelinks', 'reporter', 'created', 'statuscategorychangedate', 'project'];

export interface RawIssue {
  id?: string | number;
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    labels?: string[];
    issuelinks?: Array<{ inwardIssue?: { key?: string }; outwardIssue?: { key?: string } }>;
    reporter?: { accountId?: string; displayName?: string } | null;
    created?: string;
    statuscategorychangedate?: string;
  };
  changelog?: { histories?: Array<{ created?: string; items?: Array<{ field?: string; fieldId?: string }> }> };
}

/** Jira timestamps look like 2026-12-09T10:00:00.123+0000; return canonical UTC ISO, or undefined. */
export function toIso(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const fixed = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const ms = Date.parse(fixed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function category(key: string | undefined): EvidenceIssue['statusCategory'] {
  return key === 'done' ? 'done' : key === 'new' ? 'new' : 'indeterminate';
}

export function lastTrackedChange(raw: RawIssue): string | undefined {
  let best: number = Number.NEGATIVE_INFINITY;
  for (const h of raw.changelog?.histories ?? []) {
    const touched = (h.items ?? []).some((i) => TRACKED_FIELDS.has(String(i.field ?? i.fieldId ?? '').toLowerCase()));
    const at = Date.parse(toIso(h.created) ?? '');
    if (touched && Number.isFinite(at) && at > best) best = at;
  }
  // A status-category change is tracked even when the changelog page did not include it.
  const catChange = Date.parse(toIso(raw.fields?.statuscategorychangedate) ?? '');
  if (Number.isFinite(catChange) && catChange > best) best = catChange;
  if (best === Number.NEGATIVE_INFINITY) {
    const created = Date.parse(toIso(raw.fields?.created) ?? '');
    if (Number.isFinite(created)) best = created;
  }
  return best === Number.NEGATIVE_INFINITY ? undefined : new Date(best).toISOString();
}

export function normalizeIssue(raw: RawIssue): EvidenceIssue {
  const f = raw.fields ?? {};
  const links = (f.issuelinks ?? []).map((l) => l.inwardIssue?.key ?? l.outwardIssue?.key).filter((k): k is string => typeof k === 'string' && k.length > 0);
  return {
    key: String(raw.key ?? ''),
    summary: String(f.summary ?? ''),
    status: String(f.status?.name ?? 'Unknown'),
    statusCategory: category(f.status?.statusCategory?.key),
    labels: Array.isArray(f.labels) ? f.labels.map(String) : [],
    links: [...new Set(links)],
    ...(f.reporter?.accountId ? { author: f.reporter.accountId } : {}),
    ...(f.reporter?.displayName ? { authorName: f.reporter.displayName } : {}),
    ...(lastTrackedChange(raw) ? { lastTrackedChange: lastTrackedChange(raw) } : {}),
  };
}
