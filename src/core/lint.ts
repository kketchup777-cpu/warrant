/**
 * GSN well-formedness linter. Deterministic, no model calls; every finding carries a stable rule id
 * and a one-line fix hint, so an agent can iterate on a draft until it reports 0 errors.
 *
 *   GSN-E01  Invalid parent/child relation: supportedBy or inContextOf names an unknown element,
 *            itself, the same element twice, or a pair the GSN standard does not allow
 *            (only Goals and Strategies take inContextOf; only Context/Assumption/Justification
 *            go there; a Context/Assumption/Justification is never supported by anything)
 *   GSN-E02  Solution is not a leaf (a Solution lists supportedBy children)
 *   GSN-E03  Context, Assumption or Justification used as evidence (listed under supportedBy)
 *   GSN-E04  Cycle in the supportedBy graph
 *   GSN-E05  Unanchored or undeveloped: a Goal/Strategy with no support that is not marked
 *            `undeveloped: true` (or marked undeveloped while listing support), an element that is
 *            not reachable from the single top-level Goal, or a top level that is not exactly one Goal
 *   GSN-E06  Missing id or text: an element with empty `text`, or an empty id in a reference list
 *   GSN-W01  Solution without an `issue:` binding (Warrant cannot check it, so it shows UNSUPPORTED)
 *   GSN-P01..P03  parse errors from gsn2x.ts (syntax, duplicate id, unknown element type)
 */

import { parseGsn2x } from './gsn2x';
import type { Diagnostic, GsnDoc, GsnNode } from './types';

const CONTEXTUAL = new Set(['Context', 'Assumption', 'Justification']);

export const RULES: Record<string, string> = {
  'GSN-E01': 'Invalid parent/child relation',
  'GSN-E02': 'Solution is not a leaf',
  'GSN-E03': 'Context used as evidence',
  'GSN-E04': 'Cycle in supportedBy',
  'GSN-E05': 'Unanchored or undeveloped element',
  'GSN-E06': 'Missing id or text',
  'GSN-W01': 'Solution not bound to a Jira issue',
  'GSN-P01': 'YAML syntax',
  'GSN-P02': 'Duplicate element id',
  'GSN-P03': 'Unknown element type',
};

const isContextual = (n: GsnNode | undefined) => !!n && CONTEXTUAL.has(n.type);

export function lintDoc(doc: GsnDoc): Diagnostic[] {
  const out: Diagnostic[] = [];
  const add = (rule: string, node: string, message: string, hint: string, severity: 'error' | 'warning' = 'error') =>
    out.push({ rule, severity, node, line: doc.byId[node]?.line, message, hint });

  for (const n of doc.nodes) {
    if (!n.text.trim()) add('GSN-E06', n.id, `${n.id} has no text`, `Add a line "  text: <claim, strategy or evidence in one sentence>" under ${n.id}.`);
    for (const [attr, list] of [['supportedBy', n.supportedBy], ['inContextOf', n.inContextOf]] as const) {
      if (list.some((t) => !t.trim())) add('GSN-E06', n.id, `${n.id} lists an empty id under ${attr}`, `Remove the stray comma in ${attr} of ${n.id}, or name the missing element.`);
    }

    const seenSb = new Set<string>();
    for (const t of n.supportedBy.filter((x) => x.trim())) {
      const target = doc.byId[t];
      if (n.type === 'Solution') continue; // reported once below as GSN-E02
      if (isContextual(n)) {
        add('GSN-E01', n.id, `${n.type} ${n.id} cannot be supported by ${t}`, `Delete supportedBy from ${n.id}; a ${n.type} only gives context to a Goal or Strategy.`);
        continue;
      }
      if (t === n.id) {
        add('GSN-E01', n.id, `${n.id} is supported by itself`, `Remove ${n.id} from its own supportedBy list.`);
        continue;
      }
      if (seenSb.has(t)) {
        add('GSN-E01', n.id, `${n.id} lists ${t} twice under supportedBy`, `Keep one ${t} in supportedBy of ${n.id}.`);
        continue;
      }
      seenSb.add(t);
      if (!target) {
        add('GSN-E01', n.id, `${n.id} is supported by unknown element ${t}`, `Define ${t} (with text) or remove it from supportedBy of ${n.id}.`);
        continue;
      }
      if (isContextual(target)) {
        add('GSN-E03', n.id, `${target.type} ${t} is used as evidence for ${n.id}`, `Move ${t} from supportedBy to inContextOf of ${n.id}.`);
      }
    }
    if (n.type === 'Solution' && n.supportedBy.length > 0) {
      add('GSN-E02', n.id, `Solution ${n.id} must be a leaf but is supported by ${n.supportedBy.join(', ')}`, `Delete supportedBy from ${n.id}; if ${n.supportedBy[0]} argues something, attach it to a Goal or Strategy instead.`);
    }

    for (const t of n.inContextOf.filter((x) => x.trim())) {
      const target = doc.byId[t];
      if (n.type !== 'Goal' && n.type !== 'Strategy') {
        add('GSN-E01', n.id, `${n.type} ${n.id} cannot be in context of ${t}`, `Move ${t} to the inContextOf list of the Goal or Strategy that ${n.id} supports.`);
        continue;
      }
      if (!target) {
        add('GSN-E01', n.id, `${n.id} is in context of unknown element ${t}`, `Define ${t} as a Context (C…), Assumption (A…) or Justification (J…), or remove it.`);
        continue;
      }
      if (!isContextual(target)) {
        add('GSN-E01', n.id, `${n.id} is in context of ${target.type} ${t}`, `Move ${t} to supportedBy of ${n.id}; inContextOf takes Contexts, Assumptions or Justifications only.`);
      }
    }

    if (n.type === 'Goal' || n.type === 'Strategy') {
      const support = n.supportedBy.filter((t) => doc.byId[t] && !isContextual(doc.byId[t]));
      if (n.undeveloped && n.supportedBy.length > 0) {
        add('GSN-E05', n.id, `${n.id} is marked undeveloped but lists supportedBy ${n.supportedBy.join(', ')}`, `Remove "undeveloped: true" from ${n.id}, or remove its supportedBy list.`);
      } else if (!n.undeveloped && support.length === 0) {
        add('GSN-E05', n.id, `${n.type} ${n.id} has no supporting Goal, Strategy or Solution`, `Add supportedBy to ${n.id}, or mark it "undeveloped: true" so the gap is explicit.`);
      }
    }

    if (n.type === 'Solution' && !n.issue) {
      add('GSN-W01', n.id, `Solution ${n.id} is not bound to a Jira issue`, `Add "  issue: <KEY-123>" under ${n.id} so Warrant can read the evidence status.`, 'warning');
    }
  }

  // GSN-E04: cycles, one finding per cycle, reported on the first element of the cycle.
  const color: Record<string, 0 | 1 | 2> = {};
  const stack: string[] = [];
  const reported = new Set<string>();
  const visit = (id: string) => {
    color[id] = 1;
    stack.push(id);
    for (const t of doc.byId[id]?.supportedBy ?? []) {
      if (!doc.byId[t] || t === id) continue;
      if (color[t] === 1) {
        const cyc = stack.slice(stack.indexOf(t));
        const key = [...cyc].sort().join(',');
        if (!reported.has(key)) {
          reported.add(key);
          const last = cyc[cyc.length - 1];
          add('GSN-E04', t, `supportedBy cycle: ${[...cyc, t].join(' → ')}`, `Remove ${t} from supportedBy of ${last}; an argument cannot support itself.`);
        }
      } else if (!color[t]) visit(t);
    }
    stack.pop();
    color[id] = 2;
  };
  for (const n of doc.nodes) if (!color[n.id]) visit(n.id);

  // GSN-E05 (anchoring): exactly one top-level element, it is a Goal, and every element hangs off it.
  const referenced = new Set(doc.nodes.flatMap((n) => [...n.supportedBy, ...n.inContextOf]));
  const roots = doc.nodes.filter((n) => !referenced.has(n.id));
  const goals = roots.filter((r) => r.type === 'Goal');
  if (doc.nodes.length > 0 && roots.length === 0) {
    out.push({ rule: 'GSN-E05', severity: 'error', message: 'No top-level Goal: every element is referenced by another', hint: 'Break the cycle so one Goal (usually G1) is referenced by nobody.' });
  }
  for (const r of roots) {
    if (roots.length === 1 && r.type === 'Goal') continue;
    if (r.type !== 'Goal') {
      add('GSN-E05', r.id, `${r.type} ${r.id} is not connected to the argument`, `Reference ${r.id} from the Goal or Strategy it belongs to, or delete it.`);
    } else if (r !== goals[0]) {
      add('GSN-E05', r.id, `${r.id} is a second top-level Goal (the first is ${goals[0].id})`, `Put ${r.id} under supportedBy of ${goals[0].id}, or move it to its own case.`);
    }
  }
  return out;
}

export interface LintReport {
  ok: boolean;
  errors: number;
  warnings: number;
  elements: number;
  diagnostics: Diagnostic[];
}

/** Parse + lint in one call. This is what `warrant-lint-gsn` and the import panel return. */
export function lintGsn(yaml: string): LintReport {
  const { doc, diagnostics } = parseGsn2x(yaml);
  const all = [...diagnostics, ...lintDoc(doc)].sort((a, b) => (a.line ?? 0) - (b.line ?? 0) || a.rule.localeCompare(b.rule) || (a.node ?? '').localeCompare(b.node ?? ''));
  const errors = all.filter((d) => d.severity === 'error').length;
  return { ok: errors === 0, errors, warnings: all.length - errors, elements: doc.nodes.length, diagnostics: all };
}
