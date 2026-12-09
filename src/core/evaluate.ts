/**
 * Evidence-state overlay over a GSN argument. Conservative AND propagation only: a Goal or Strategy
 * is SUPPORTED only when every supporting child is SUPPORTED. This reports the state of the
 * evidence behind each claim; it is not a safety verdict and never replaces an assessor.
 *
 * Solution states
 *   UNSUPPORTED  unbound, not found / not visible, not Done, or a required independent review is missing
 *   STALE        Done, but a tracked field changed after the review baseline
 *   SUPPORTED    Done, reviewed, unchanged since review
 * Any Goal, Strategy or Solution becomes DEFEATED while an open issue labelled `defeater` links to
 * its bound issue (or carries the label `warrant:<elementId>`), even if all its evidence is green.
 */

import type { CaseResult, EvalConfig, EvidenceIssue, GsnDoc, GsnNode, IndependenceStatus, NodeResult, NodeState } from './types';

export const RANK: Record<NodeState, number> = { SUPPORTED: 0, UNDEVELOPED: 1, STALE: 2, UNSUPPORTED: 3, DEFEATED: 4 };

const ARGUED = new Set(['Goal', 'Strategy', 'Solution']);
const isOpen = (i: EvidenceIssue) => i.statusCategory !== 'done';
const time = (iso: string | undefined) => (iso ? Date.parse(iso) : Number.NaN);

/** Open issues labelled `defeater` that link to the element's bound issue or name it in a `warrant:<id>` label. */
export function defeatersFor(node: GsnNode, issues: EvidenceIssue[]): string[] {
  if (!ARGUED.has(node.type)) return [];
  return issues
    .filter((i) => isOpen(i) && i.labels.includes('defeater') && i.key !== node.issue)
    .filter((i) => (node.issue !== undefined && i.links.includes(node.issue)) || i.labels.includes(`warrant:${node.id}`))
    .map((i) => i.key)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * ISO 26262-2 confirmation-review independence. Every level needs a recorded reviewer who is not the
 * evidence author; I3 (ASIL D) additionally needs the reviewer on the assessor list when one is configured.
 */
export function independenceOf(node: GsnNode, ev: EvidenceIssue | undefined, cfg: EvalConfig): IndependenceStatus {
  if (!node.independence) return { required: false };
  const level = node.independence;
  const reviewer = ev?.review?.reviewer;
  const author = ev?.author;
  const base = { required: true as const, level, reviewer, author };
  if (!ev) return { ...base, ok: false, reason: `${level} review cannot be checked: the issue is not visible` };
  if (!reviewer) return { ...base, ok: false, reason: `${level} confirmation review ${ev.key} has no recorded reviewer` };
  if (author && reviewer === author) {
    return { ...base, ok: false, reason: `${level} confirmation review ${ev.key} was reviewed by its own author` };
  }
  if (level === 'I3' && cfg.assessors.length > 0 && !cfg.assessors.includes(reviewer)) {
    return { ...base, ok: false, reason: `${level} confirmation review ${ev.key}: the reviewer is not on the independent-assessor list` };
  }
  return { ...base, ok: true, reason: `${level} confirmation review ${ev.key} was reviewed by an account other than its author` };
}

/** Baseline instant for one evidence issue: its own review record, else the case-wide baseline. */
export function baselineOf(ev: EvidenceIssue, cfg: EvalConfig): string {
  return ev.review?.baselineChange ?? cfg.baseline;
}

export function isStale(ev: EvidenceIssue, cfg: EvalConfig): boolean {
  const changed = time(ev.lastTrackedChange);
  const base = time(baselineOf(ev, cfg));
  return Number.isFinite(changed) && Number.isFinite(base) && changed > base;
}

function solutionState(node: GsnNode, byKey: Record<string, EvidenceIssue>, cfg: EvalConfig): [NodeState, string, IndependenceStatus] {
  const ev = node.issue ? byKey[node.issue] : undefined;
  const ind = independenceOf(node, ev, cfg);
  if (!node.issue) return ['UNSUPPORTED', `${node.id} is not bound to a Jira issue`, ind];
  if (!ev) return ['UNSUPPORTED', `${node.issue} was not found or is not visible to you`, ind];
  if (ev.statusCategory !== 'done') {
    return ['UNSUPPORTED', `${ev.key} “${ev.summary}” is ${ev.status}${/reopen/i.test(ev.status) ? '' : ', not Done'}`, ind];
  }
  if (ind.required && !ind.ok) return ['UNSUPPORTED', ind.reason, ind];
  if (isStale(ev, cfg)) return ['STALE', `${ev.key} changed after its review baseline`, ind];
  return ['SUPPORTED', `${ev.key} is ${ev.status} and unchanged since review`, ind];
}

/** The single top-level Goal (lint guarantees one for a clean document). */
export function rootOf(doc: GsnDoc): string {
  const referenced = new Set(doc.nodes.flatMap((n) => [...n.supportedBy, ...n.inContextOf]));
  const root = doc.nodes.find((n) => !referenced.has(n.id) && n.type === 'Goal');
  if (!root) throw new Error('No top-level Goal; lint the case first');
  return root.id;
}

/** Assumes a lint-clean (acyclic, single-root) document. */
export function evaluateCase(doc: GsnDoc, issues: EvidenceIssue[], cfg: EvalConfig): CaseResult {
  const byKey: Record<string, EvidenceIssue> = Object.fromEntries(issues.map((i) => [i.key, i]));
  const results: Record<string, NodeResult> = {};

  const evalNode = (id: string, trail: Set<string>): NodeResult => {
    if (results[id]) return results[id];
    const node = doc.byId[id];
    let state: NodeState;
    let reason: string;
    let independence: IndependenceStatus | undefined;
    if (node.type === 'Solution') {
      [state, reason, independence] = solutionState(node, byKey, cfg);
    } else if (node.undeveloped) {
      state = 'UNDEVELOPED';
      reason = `${id} is marked undeveloped: the argument for it is not written yet`;
    } else {
      const kids = node.supportedBy.filter((k) => doc.byId[k] && ARGUED.has(doc.byId[k].type) && !trail.has(k));
      let worst: NodeResult | null = null;
      const next = new Set(trail).add(id);
      for (const k of kids) {
        const r = evalNode(k, next);
        if (!worst || RANK[r.state] > RANK[worst.state]) worst = r;
      }
      if (!worst) {
        state = 'UNSUPPORTED';
        reason = `${id} has no supporting element`;
      } else if (worst.state === 'SUPPORTED') {
        state = 'SUPPORTED';
        reason = `all ${kids.length} supporting element${kids.length === 1 ? ' is' : 's are'} supported`;
      } else {
        // A defeated child leaves its parent unsupported; the defeat itself stays on the child.
        state = worst.state === 'DEFEATED' ? 'UNSUPPORTED' : worst.state;
        reason = `${worst.id} is ${worst.state.toLowerCase()}`;
      }
    }
    const defeatedBy = defeatersFor(node, issues);
    if (defeatedBy.length) {
      state = 'DEFEATED';
      reason = `open defeater ${defeatedBy.join(', ')} challenges ${id}`;
    }
    const r: NodeResult = { id, state, reason, defeatedBy, ...(independence ? { independence } : {}) };
    results[id] = r;
    return r;
  };

  const root = rootOf(doc);
  const rootRes = evalNode(root, new Set());
  for (const n of doc.nodes) if (ARGUED.has(n.type)) evalNode(n.id, new Set());

  // Weakest-link path: follow the worst child; the first in supportedBy order breaks ties.
  const path: string[] = [];
  if (rootRes.state !== 'SUPPORTED') {
    let cur = root;
    path.push(cur);
    for (;;) {
      const r = results[cur];
      const node = doc.byId[cur];
      if (r.state === 'DEFEATED' || node.type === 'Solution' || node.undeveloped) break;
      let next: string | null = null;
      for (const k of node.supportedBy) {
        if (!results[k] || path.includes(k)) continue;
        if (!next || RANK[results[k].state] > RANK[results[next].state]) next = k;
      }
      if (!next || results[next].state === 'SUPPORTED') break;
      path.push(next);
      cur = next;
    }
  }
  const cause = path.length ? path[path.length - 1] : undefined;

  const solutions = doc.nodes.filter((n) => n.type === 'Solution');
  const supported = solutions.filter((n) => results[n.id].state === 'SUPPORTED').length;
  const openDefeaters = [...new Set(Object.values(results).flatMap((r) => r.defeatedBy))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return {
    root,
    rootState: rootRes.state,
    nodes: results,
    path,
    cause,
    evidenceTotal: solutions.length,
    evidenceSupported: supported,
    openDefeaters,
    verdict: verdictText(doc, results, root, path, byKey, solutions.length, supported),
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function verdictText(
  doc: GsnDoc,
  res: Record<string, NodeResult>,
  root: string,
  path: string[],
  byKey: Record<string, EvidenceIssue>,
  total: number,
  supported: number,
): { headline: string; detail: string } {
  const top = doc.byId[root];
  const state = res[root].state;
  if (state === 'SUPPORTED') {
    return {
      headline: `${root} is SUPPORTED by current evidence`,
      detail: `All ${plural(total, 'evidence item')} are Done, independently reviewed where required, and unchanged since review.`,
    };
  }
  const cause = doc.byId[path[path.length - 1]];
  const claimsAbove = path.slice(0, -1).reverse();
  const chain = claimsAbove.join(' → ');
  const cr = res[cause.id];
  const reach = claimsAbove.length ? ` It undermines ${plural(claimsAbove.length, 'claim')} up to ${root}: ${chain}.` : '';

  if (cr.state === 'DEFEATED') {
    const d = byKey[cr.defeatedBy[0]];
    const allGreen = supported === total;
    const name = d ? `${d.key} “${d.summary}”` : cr.defeatedBy[0];
    return {
      headline: `${root} is ${state}: claim ${cause.id} is defeated by an open bug`,
      detail: `${name} (label: defeater) defeats ${cause.id} “${cause.text}”${allGreen ? `, even though all ${plural(total, 'evidence item')} are green` : ''}.${claimsAbove.length ? ` Weakest link: ${[cause.id, ...claimsAbove].join(' → ')}.` : ''}`,
    };
  }
  if (cr.state === 'UNDEVELOPED') {
    return {
      headline: `${root} is ${state}: ${cause.id} is not argued yet`,
      detail: `${cause.id} “${cause.text}” is marked undeveloped. ${supported} of ${plural(total, 'evidence item')} are supported; the open gap is explicit, not hidden.`,
    };
  }
  if (cause.type === 'Solution') {
    const ev = cause.issue ? byKey[cause.issue] : undefined;
    const ind = cr.independence;
    let what: string;
    if (!cause.issue) what = 'is not bound to a Jira issue';
    else if (!ev) what = 'was not found or is not visible to you';
    else if (ev.statusCategory !== 'done') what = /reopen/i.test(ev.status) ? 'was reopened' : `is ${ev.status}, not Done`;
    else if (ind && ind.required && !ind.ok) what = ind.reviewer && ind.reviewer === ind.author ? 'was reviewed by its own author, so the ASIL D independence check fails' : `fails the ${ind.level} independence check`;
    else what = 'changed after its review baseline';
    const headline = cr.state === 'STALE' ? `${root} is ${state}: evidence ${cause.id} changed after review` : `${root} is ${state}: “${top.text}” no longer holds`;
    return { headline, detail: `Evidence ${cause.id} · ${cause.text}${cause.issue ? ` (${cause.issue})` : ''} ${what}.${reach}` };
  }
  return {
    headline: `${root} is ${state}: ${cause.id} is ${cr.state.toLowerCase()}`,
    detail: `${cause.id} “${cause.text}”: ${cr.reason}.${reach}`,
  };
}

/** Breadcrumb from an element up to the root (first parent wins). Used by the issue panel and MCP. */
export function pathToRoot(doc: GsnDoc, id: string): string[] {
  const parent: Record<string, string> = {};
  for (const n of doc.nodes) for (const k of n.supportedBy) if (!(k in parent)) parent[k] = n.id;
  for (const n of doc.nodes) for (const k of n.inContextOf) if (!(k in parent)) parent[k] = n.id;
  const out = [id];
  const seen = new Set(out);
  for (let p = parent[id]; p && !seen.has(p); p = parent[p]) {
    out.push(p);
    seen.add(p);
  }
  return out;
}

/** The value written to the `warrant` issue property for an element bound to an issue. */
export function propertyFor(doc: GsnDoc, result: CaseResult, id: string): { state: NodeState; topClaim: string; pathDepth: number } {
  return { state: result.nodes[id]?.state ?? 'UNSUPPORTED', topClaim: result.root, pathDepth: pathToRoot(doc, id).length - 1 };
}
