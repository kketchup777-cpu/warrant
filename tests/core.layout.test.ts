import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEMO_TODAY } from '../fixtures/demo-world';
import { evaluateCase } from '../src/core/evaluate';
import { parseGsn2x } from '../src/core/gsn2x';
import { layoutCase, type Layout, type PlacedNode } from '../src/core/layout';
import { lintGsn } from '../src/core/lint';
import { PALETTE, renderCase } from '../src/core/render';
import { AEB_KEYS, AEB_TITLE, aebSnapshot, aebYaml, atDay } from '../src/core/sample';
import type { EvidenceIssue, GsnDoc } from '../src/core/types';

const CRIMSON = PALETTE.crimson;
const cfg = { baseline: atDay(DEMO_TODAY, 0, 8), assessors: [] };
const OPTS = { width: 1280, top: 22, bottom: 572, margin: 24, hGap: 22, ctxGap: 16 };

function aeb(edit?: (byKey: Record<string, EvidenceIssue>) => void) {
  const doc = parseGsn2x(aebYaml(AEB_KEYS)).doc;
  const issues = aebSnapshot(DEMO_TODAY);
  if (edit) edit(Object.fromEntries(issues.map((i) => [i.key, i])));
  const result = evaluateCase(doc, issues, cfg);
  return { doc, issues, result };
}

/** Circles are treated as squares of side max(w, h). */
function rect(p: PlacedNode) {
  const w = p.type === 'Solution' ? Math.max(p.w, p.h) : p.w;
  const h = p.type === 'Solution' ? Math.max(p.w, p.h) : p.h;
  return { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2 };
}

function overlaps(layout: Layout): string[] {
  const list = Object.values(layout.nodes);
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = rect(list[i]);
      const b = rect(list[j]);
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) out.push(`${list[i].id}/${list[j].id}`);
    }
  }
  return out;
}

/** A goal with `strategies` strategies, each with `perStrategy` bound solutions. */
function wideCase(strategies: number, perStrategy: number): string {
  const s = Array.from({ length: strategies }, (_, i) => `S${i + 1}`);
  const lines = ['G1:', '  text: The wide system is acceptably safe', `  supportedBy: [${s.join(', ')}]`];
  let n = 0;
  for (const id of s) {
    const kids = Array.from({ length: perStrategy }, () => `Sn${++n}`);
    lines.push(`${id}:`, `  text: Argue over part ${id}`, `  supportedBy: [${kids.join(', ')}]`);
    for (const k of kids) lines.push(`${k}:`, `  text: Report ${k}`, `  issue: WIDE-${k.slice(2)}`);
  }
  return lines.join('\n') + '\n';
}

/** Narrow and shallow: G1 with `contexts` contexts, 5 goals, 2 solutions each. */
function compactCase(contexts: number): string {
  const c = Array.from({ length: contexts }, (_, i) => `C${i + 1}`);
  const lines = ['G1:', '  text: Compact system is safe', '  supportedBy: [G2, G3, G4, G5, G6]', `  inContextOf: [${c.join(', ')}]`];
  for (const id of c) lines.push(`${id}:`, `  text: Context ${id}`);
  let n = 0;
  for (const g of ['G2', 'G3', 'G4', 'G5', 'G6']) {
    const kids = [`Sn${++n}`, `Sn${++n}`];
    lines.push(`${g}:`, `  text: Part ${g} is safe`, `  supportedBy: [${kids.join(', ')}]`);
    for (const k of kids) lines.push(`${k}:`, `  text: Test ${k}`, `  issue: CMP-${k.slice(2)}`);
  }
  return lines.join('\n') + '\n';
}

const docOf = (yaml: string): GsnDoc => {
  const r = lintGsn(yaml);
  assert.equal(r.errors, 0, JSON.stringify(r.diagnostics));
  return parseGsn2x(yaml).doc;
};

/** The SVG fragment for one node group. */
function nodeGroup(svg: string, id: string): string {
  const start = svg.indexOf(`data-id="${id}"`);
  assert.ok(start >= 0, `no node ${id} in svg`);
  return svg.slice(start, svg.indexOf('</g>', start));
}

describe('layout and render', () => {
  test('AEB case fits 1280 in fit mode with all 25 nodes', () => {
    const { doc, result } = aeb();
    for (const banner of [false, true]) {
      const r = renderCase({ doc, result, issues: [], title: AEB_TITLE }, { banner });
      assert.equal(r.layout.mode, 'fit');
      assert.equal(r.width, 1280);
      assert.equal(Object.keys(r.layout.nodes).length, 25);
    }
  });

  test('no two AEB node boxes overlap', () => {
    const { doc } = aeb();
    for (const opt of [OPTS, { ...OPTS, top: 128, bottom: 678 }]) {
      assert.deepEqual(overlaps(layoutCase(doc, 'G1', opt)), []);
    }
  });

  test('every AEB node lies inside the frame', () => {
    const { doc } = aeb();
    const l = layoutCase(doc, 'G1', OPTS);
    for (const p of Object.values(l.nodes)) {
      const b = rect(p);
      assert.ok(b.x0 >= 0 && b.x1 <= l.width, `${p.id} x out of frame`);
      assert.ok(b.y0 >= 0 && b.y1 <= l.height, `${p.id} y out of frame`);
    }
  });

  test('contexts sit beside their owner on the same row', () => {
    const { doc } = aeb();
    const l = layoutCase(doc, 'G1', OPTS);
    for (const id of ['C1', 'J1', 'C2', 'C3', 'A1']) {
      const c = l.nodes[id];
      assert.ok(c.owner && c.side, `${id} has an owner`);
      assert.equal(c.depth, l.nodes[c.owner as string].depth);
    }
    assert.equal(l.edges.filter((e) => e.kind === 'inContextOf').length, 5);
    assert.equal(l.edges.filter((e) => e.kind === 'supportedBy').length, 19);
  });

  test('banner render is 1280 by 720', () => {
    const { doc, result, issues } = aeb();
    const r = renderCase({ doc, result, issues, title: AEB_TITLE }, { banner: true });
    assert.ok(r.svg.includes('width="1280" height="720"'));
    assert.ok(r.svg.includes('id="banner"'));
    assert.ok(r.svg.includes('9 of 9 evidence items supported'));
  });

  test('defeated G4 gets a pill and a crimson outline, with no slash and no tinted fill', () => {
    const { doc, result, issues } = aeb((k) => Object.assign(k['AEB-31'], { status: 'Reopened', statusCategory: 'indeterminate' }));
    const { svg } = renderCase({ doc, result, issues, title: AEB_TITLE }, { banner: true });
    const g4 = nodeGroup(svg, 'G4');
    assert.match(g4, /<rect class="shape"[^>]*fill="#ffffff" stroke="#c42a2f"/);
    assert.ok(!svg.includes('opacity='), 'no low-opacity slash anywhere');
    assert.ok(!svg.includes('#fbeceb'), 'no tinted fill anywhere');
    assert.match(svg, /<g class="ext defeat-pill"><rect[^>]*fill="#ffffff" stroke="#c42a2f"/);
    assert.ok(svg.includes('× defeated by AEB-31'));
    assert.match(svg, /G1 is <tspan[^>]*>unsupported<\/tspan>/, 'banner state word is sentence case');
    assert.ok(svg.includes('A plain link rollup says 9/9 evidence Done'));
  });

  test('svg uses no style attributes', () => {
    const { doc, result, issues } = aeb((k) => Object.assign(k['AEB-31'], { status: 'Reopened', statusCategory: 'indeterminate' }));
    for (const banner of [false, true]) {
      const { svg } = renderCase({ doc, result, issues, title: AEB_TITLE }, { banner });
      assert.ok(!/\sstyle=/.test(svg));
    }
  });

  test('weakest-link edges are crimson', () => {
    const { doc, result, issues } = aeb((k) => Object.assign(k['AEB-14'], { status: 'Reopened', statusCategory: 'indeterminate' }));
    const { svg } = renderCase({ doc, result, issues, title: AEB_TITLE });
    const hot = svg.match(new RegExp(`<polyline[^>]*stroke="${CRIMSON}" stroke-width="2.6"`, 'g')) ?? [];
    assert.equal(hot.length, 3, 'G1→G3, G3→S2, S2→Sn4');
    assert.match(nodeGroup(svg, 'Sn4'), />reopened</);
    assert.ok(!svg.includes('#fbeceb'), 'the cause is outlined, not tinted');
    assert.match(nodeGroup(svg, 'Sn5'), /stroke="#18212f"/);
  });

  test('all-green render has no crimson edges', () => {
    const d = docOf('G1:\n  text: Top\n  supportedBy: [Sn1]\nSn1:\n  text: R\n  issue: X-1\n');
    const issues: EvidenceIssue[] = [{ key: 'X-1', summary: 'R', status: 'Done', statusCategory: 'done', labels: [], links: [] }];
    const result = evaluateCase(d, issues, { baseline: '2027-01-01T00:00:00.000Z', assessors: [] });
    assert.equal(result.rootState, 'SUPPORTED');
    const { svg } = renderCase({ doc: d, result, issues, title: 'Tiny' });
    assert.ok(!new RegExp(`<polyline[^>]*stroke="${CRIMSON}"`).test(svg));
    assert.ok(svg.includes('X-1 ✓'));
  });

  test('40-element case pans wider than 1280', () => {
    const d = docOf(wideCase(13, 2));
    assert.equal(d.nodes.length, 40);
    const issues: EvidenceIssue[] = [];
    const result = evaluateCase(d, issues, { baseline: '2027-01-01T00:00:00.000Z', assessors: [] });
    const r = renderCase({ doc: d, result, issues, title: 'Wide' });
    assert.equal(r.layout.mode, 'pan');
    assert.ok(r.width > 1280);
    assert.equal(Object.keys(r.layout.nodes).length, 40);
    assert.deepEqual(overlaps(r.layout), []);
  });

  test('more than 25 elements always pans', () => {
    const d26 = docOf(compactCase(10));
    assert.equal(d26.nodes.length, 26);
    assert.equal(layoutCase(d26, 'G1', { ...OPTS, maxFitNodes: 100 }).mode, 'fit', 'it would fit');
    assert.equal(layoutCase(d26, 'G1', OPTS).mode, 'pan');
    const d25 = docOf(compactCase(9));
    assert.equal(d25.nodes.length, 25);
    assert.equal(layoutCase(d25, 'G1', OPTS).mode, 'fit');
  });
});
