/**
 * Plain-English roles of one Jira issue inside a safety case (issue panel, `warrant-claim-paths`)
 * and the explanation of one element (inspector drawer, `warrant-explain-node`).
 */

import { baselineOf, pathToRoot } from './evaluate';
import type { CaseResult, EvalConfig, EvidenceIssue, GsnDoc, IndependenceStatus, NodeState } from './types';

export interface IssueRole {
  kind: 'bound' | 'defeater';
  node: string;
  nodeType: string;
  nodeText: string;
  state: NodeState;
  reason: string;
  /** Element first, root last, e.g. ["Sn4", "S2", "G3", "G1"]. */
  path: string[];
  claimsAbove: number;
  /** "Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1" or "Supports 3 claims up to G1: …". */
  sentence: string;
  independence?: IndependenceStatus;
  defeatedBy: string[];
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function roleSentence(state: NodeState, path: string[], kind: 'bound' | 'defeater'): string {
  const above = path.length - 1;
  const root = path[path.length - 1];
  const chain = path.join(' → ');
  if (kind === 'defeater') return `Defeats ${path[0]}${above ? ` and undermines ${plural(above, 'claim')} up to ${root}: ${chain}` : ''}`;
  if (above === 0) return state === 'SUPPORTED' ? `Supports the top claim ${root}` : `Undermines the top claim ${root}`;
  const verb = state === 'SUPPORTED' ? 'Supports' : state === 'UNDEVELOPED' ? 'Sits under' : 'Undermines';
  return `${verb} ${plural(above, 'claim')} up to ${root}: ${chain}`;
}

export function rolesForIssue(doc: GsnDoc, result: CaseResult, issueKey: string): IssueRole[] {
  const key = issueKey.toUpperCase();
  const roles: IssueRole[] = [];
  for (const n of doc.nodes) {
    const r = result.nodes[n.id];
    if (!r) continue;
    if (n.issue === key) {
      const path = pathToRoot(doc, n.id);
      roles.push({
        kind: 'bound',
        node: n.id,
        nodeType: n.type,
        nodeText: n.text,
        state: r.state,
        reason: r.reason,
        path,
        claimsAbove: path.length - 1,
        sentence: roleSentence(r.state, path, 'bound'),
        ...(r.independence ? { independence: r.independence } : {}),
        defeatedBy: r.defeatedBy,
      });
    }
    if (r.defeatedBy.includes(key)) {
      const path = pathToRoot(doc, n.id);
      roles.push({
        kind: 'defeater',
        node: n.id,
        nodeType: n.type,
        nodeText: n.text,
        state: r.state,
        reason: r.reason,
        path,
        claimsAbove: path.length - 1,
        sentence: roleSentence(r.state, path, 'defeater'),
        defeatedBy: r.defeatedBy,
      });
    }
  }
  return roles;
}

export interface NodeExplanation {
  node: string;
  type: string;
  text: string;
  state: NodeState | 'CONTEXT';
  reason: string;
  issue?: {
    key: string;
    found: boolean;
    summary?: string;
    status?: string;
    statusCategory?: string;
    lastTrackedChange?: string;
    baseline?: string;
    reviewedAt?: string;
    reviewedByOtherThanAuthor?: boolean;
  };
  independence?: IndependenceStatus;
  defeatedBy: Array<{ key: string; summary?: string; status?: string }>;
  supportedBy: Array<{ node: string; state: NodeState | 'CONTEXT' }>;
  inContextOf: Array<{ node: string; text: string }>;
  path: string[];
  onWeakestLink: boolean;
  undeveloped: boolean;
}

export function explainNode(doc: GsnDoc, result: CaseResult, issues: EvidenceIssue[], cfg: EvalConfig, id: string): NodeExplanation | null {
  const n = doc.byId[id];
  if (!n) return null;
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const r = result.nodes[id];
  const ev = n.issue ? byKey[n.issue] : undefined;
  return {
    node: id,
    type: n.type,
    text: n.text,
    state: r ? r.state : 'CONTEXT',
    reason: r ? r.reason : `${n.type} element: gives context, carries no evidence state`,
    ...(n.issue
      ? {
          issue: {
            key: n.issue,
            found: !!ev,
            ...(ev
              ? {
                  summary: ev.summary,
                  status: ev.status,
                  statusCategory: ev.statusCategory,
                  lastTrackedChange: ev.lastTrackedChange,
                  baseline: baselineOf(ev, cfg),
                  reviewedAt: ev.review?.reviewedAt,
                  reviewedByOtherThanAuthor: ev.review ? ev.review.reviewer !== ev.author : undefined,
                }
              : {}),
          },
        }
      : {}),
    ...(r?.independence ? { independence: r.independence } : {}),
    defeatedBy: (r?.defeatedBy ?? []).map((k) => ({ key: k, summary: byKey[k]?.summary, status: byKey[k]?.status })),
    supportedBy: n.supportedBy.filter((k) => doc.byId[k]).map((k) => ({ node: k, state: result.nodes[k]?.state ?? 'CONTEXT' })),
    inContextOf: n.inContextOf.filter((k) => doc.byId[k]).map((k) => ({ node: k, text: doc.byId[k].text })),
    path: pathToRoot(doc, id),
    onWeakestLink: result.path.includes(id),
    undeveloped: n.undeveloped,
  };
}
