/**
 * Parser for the gsn2x YAML subset Warrant accepts (https://github.com/jonasthewolf/gsn2x format).
 *
 * Supported: top-level element mappings; `text`, `supportedBy`, `inContextOf` (flow `[a, b]` or block
 * `- a` lists), `undeveloped`, `nodeType`, `url`, `classes`; block scalars (`|`, `>`), quoted strings,
 * comments, and a top-level `module:` mapping (`name`, `brief`). Warrant extensions: `issue` (bound
 * Jira issue key) and `independence` (I1 | I2 | I3).
 *
 * Anything else is reported with a rule id and a fix hint, never silently guessed:
 *   GSN-P01 syntax · GSN-P02 duplicate id · GSN-P03 unknown element type
 */

import type { Diagnostic, GsnDoc, GsnModule, GsnNode, NodeType, ParseResult } from './types';

const PREFIXES: Array<[string, NodeType]> = [
  ['Sn', 'Solution'],
  ['G', 'Goal'],
  ['S', 'Strategy'],
  ['C', 'Context'],
  ['A', 'Assumption'],
  ['J', 'Justification'],
];
const NODE_TYPES: NodeType[] = ['Goal', 'Strategy', 'Solution', 'Context', 'Assumption', 'Justification'];
const KNOWN_ATTRS = new Set(['text', 'supportedBy', 'inContextOf', 'undeveloped', 'nodeType', 'url', 'classes', 'issue', 'independence']);
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]*$/;

export function typeFromId(id: string): NodeType | undefined {
  // Counter elements (CG, CSn) belong to the dialectic extension, which this subset does not accept.
  if (/^C(G|Sn)/.test(id)) return undefined;
  for (const [p, t] of PREFIXES) if (id.startsWith(p)) return t;
  return undefined;
}

export function isIssueKey(value: string): boolean {
  return ISSUE_KEY.test(value);
}

function stripComment(line: string): string {
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

function unquote(v: string): string {
  const t = v.trim();
  if (t.length >= 2 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'")))) {
    return t.slice(1, -1).replace(/\\"/g, '"');
  }
  return t;
}

interface RawNode {
  id: string;
  line: number;
  attrs: Record<string, string | string[] | boolean>;
}

export function parseGsn2x(source: string): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const err = (line: number, message: string, hint: string, rule = 'GSN-P01', node?: string) =>
    diagnostics.push({ rule, severity: 'error', line, message, hint, ...(node ? { node } : {}) });

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const raws: RawNode[] = [];
  const seen = new Set<string>();
  const module: GsnModule = {};
  let cur: RawNode | null = null;
  let inModule = false;
  let listKey: string | null = null;
  /** Set after a top-level line was rejected: its indented attributes are skipped, not re-reported. */
  let skipping = false;

  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const raw = stripComment(lines[i]).replace(/\s+$/, '');
    if (!raw.trim()) continue;
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    if (lead.includes('\t')) {
      err(n, 'Tabs are not allowed for indentation', 'Indent with two spaces instead of a tab.');
      continue;
    }
    const indent = lead.length;
    const body = raw.trim();

    if (indent === 0) {
      listKey = null;
      skipping = false;
      const m = body.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
      if (!m) {
        err(n, `Expected "<ElementId>:" but found "${body}"`, 'Start each element with its id and a colon, e.g. "G1:", then indent its attributes.');
        cur = null;
        skipping = true;
        continue;
      }
      const [, id, rest] = m;
      if (id === 'module') {
        inModule = true;
        cur = null;
        continue;
      }
      inModule = false;
      if (rest) {
        err(n, `Element ${id} must be a mapping with a "text:" attribute`, `Write "${id}:" on its own line and put "  text: ${rest}" on the next line.`, 'GSN-P01', id);
        cur = null;
        skipping = true;
        continue;
      }
      if (seen.has(id)) {
        err(n, `Duplicate element id ${id}`, `Rename the second ${id} to an unused id (for example ${id}a) and update references to it.`, 'GSN-P02', id);
        cur = null;
        skipping = true;
        continue;
      }
      seen.add(id);
      cur = { id, line: n, attrs: {} };
      raws.push(cur);
      continue;
    }

    if (inModule) {
      const kv = body.match(/^(name|brief):\s*(.*)$/);
      if (kv) module[kv[1] as 'name' | 'brief'] = unquote(kv[2]);
      continue;
    }
    if (!cur && skipping) continue;
    if (!cur) {
      err(n, 'Indented line outside an element', 'Move this line under an element id such as "G1:", or remove it.');
      continue;
    }

    const item = body.match(/^-\s+(.+)$/);
    if (item) {
      const list = listKey ? cur.attrs[listKey] : undefined;
      if (!listKey || !Array.isArray(list)) {
        err(n, 'List item without a list attribute', 'Put the item under "supportedBy:" or "inContextOf:", or use the flow form [A, B].', 'GSN-P01', cur.id);
        continue;
      }
      list.push(unquote(item[1]));
      continue;
    }

    const kv = body.match(/^([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/);
    if (!kv) {
      err(n, `Cannot parse "${body}"`, 'Each attribute line must look like "key: value".', 'GSN-P01', cur.id);
      continue;
    }
    const [, key, value] = kv;
    listKey = null;
    if (!KNOWN_ATTRS.has(key)) {
      err(n, `Unsupported attribute "${key}" on ${cur.id}`, 'Use text, supportedBy, inContextOf, undeveloped, nodeType, url, issue or independence.', 'GSN-P01', cur.id);
      continue;
    }

    if (value === '|' || value === '>' || value === '|-' || value === '>-') {
      const block: string[] = [];
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        const nextIndent = next.match(/^ */)?.[0].length ?? 0;
        if (next.trim() && nextIndent <= indent) break;
        block.push(next.trim());
        i++;
      }
      cur.attrs[key] = value.startsWith('|') ? block.join('\n').trim() : block.filter(Boolean).join(' ');
    } else if (value.startsWith('[')) {
      if (!value.endsWith(']')) {
        err(n, `Unterminated list for ${key}`, `Close the list with "]", e.g. ${key}: [G2, G3].`, 'GSN-P01', cur.id);
        continue;
      }
      const inner = value.slice(1, -1).trim();
      // Empty items are kept so the linter can report them (GSN-E06) instead of hiding a typo.
      cur.attrs[key] = inner ? inner.split(',').map((s) => unquote(s)) : [];
    } else if (value === '') {
      cur.attrs[key] = [];
      listKey = key;
    } else if (value === 'true' || value === 'false') {
      cur.attrs[key] = value === 'true';
    } else {
      cur.attrs[key] = unquote(value);
    }
  }

  const nodes: GsnNode[] = [];
  const byId: Record<string, GsnNode> = {};
  for (const r of raws) {
    const a = r.attrs;
    let type: NodeType | undefined;
    if (typeof a.nodeType === 'string') {
      type = NODE_TYPES.find((t) => t === a.nodeType);
      if (!type) {
        err(r.line, `Unknown nodeType "${a.nodeType}" on ${r.id}`, `Use one of ${NODE_TYPES.join(', ')}.`, 'GSN-P03', r.id);
        continue;
      }
    } else {
      type = typeFromId(r.id);
      if (!type) {
        err(r.line, `${r.id} has no known GSN prefix (G, S, Sn, C, A, J) and no nodeType`, `Rename ${r.id} with a GSN prefix (G1, S1, Sn1, C1, A1, J1) or add "nodeType: Goal".`, 'GSN-P03', r.id);
        continue;
      }
    }
    const list = (k: string): string[] => {
      const v = a[k];
      if (v === undefined) return [];
      if (Array.isArray(v)) return v;
      err(r.line, `${k} of ${r.id} must be a list`, `Write ${k}: [${String(v)}]`, 'GSN-P01', r.id);
      return [];
    };
    const independence = typeof a.independence === 'string' ? a.independence : undefined;
    if (independence !== undefined && !['I1', 'I2', 'I3'].includes(independence)) {
      err(r.line, `independence of ${r.id} must be I1, I2 or I3`, 'ISO 26262-2 confirmation reviews for ASIL D use independence: I3.', 'GSN-P01', r.id);
    }
    const issue = typeof a.issue === 'string' ? a.issue.trim().toUpperCase() : undefined;
    if (issue !== undefined && !isIssueKey(issue)) {
      err(r.line, `issue of ${r.id} is not a Jira issue key: "${a.issue}"`, 'Bind the element to a key such as AEB-14.', 'GSN-P01', r.id);
    }
    const node: GsnNode = {
      id: r.id,
      type,
      text: typeof a.text === 'string' ? a.text : '',
      supportedBy: list('supportedBy'),
      inContextOf: list('inContextOf'),
      undeveloped: a.undeveloped === true,
      issue: issue && isIssueKey(issue) ? issue : undefined,
      independence: independence === 'I1' || independence === 'I2' || independence === 'I3' ? independence : undefined,
      line: r.line,
    };
    nodes.push(node);
    byId[node.id] = node;
  }
  const doc: GsnDoc = { nodes, byId, module };
  return { doc, diagnostics };
}

/** Serialises a document back to gsn2x YAML (used for the sample case and round-trip tests). */
export function toGsn2x(doc: GsnDoc): string {
  const q = (s: string) => (/[:#[\]{}",']|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  const out: string[] = [];
  if (doc.module.name || doc.module.brief) {
    out.push('module:');
    if (doc.module.name) out.push(`  name: ${q(doc.module.name)}`);
    if (doc.module.brief) out.push(`  brief: ${q(doc.module.brief)}`);
    out.push('');
  }
  for (const n of doc.nodes) {
    out.push(`${n.id}:`);
    if (n.text.includes('\n')) {
      out.push('  text: |');
      for (const line of n.text.split('\n')) out.push(`    ${line}`);
    } else out.push(`  text: ${q(n.text)}`);
    if (n.supportedBy.length) out.push(`  supportedBy: [${n.supportedBy.join(', ')}]`);
    if (n.inContextOf.length) out.push(`  inContextOf: [${n.inContextOf.join(', ')}]`);
    if (n.undeveloped) out.push('  undeveloped: true');
    if (n.issue) out.push(`  issue: ${n.issue}`);
    if (n.independence) out.push(`  independence: ${n.independence}`);
  }
  return out.join('\n') + '\n';
}
