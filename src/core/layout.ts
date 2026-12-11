/**
 * Hand-written Reingold–Tilford tidy-tree layout for GSN, with variable node widths and
 * Context/Assumption/Justification "sidecars" placed beside the element that cites them.
 *
 * Two modes:
 *   fit  the whole case fits the frame at scale 1 (the 25-node AEB case in 1280 px: no scroll, no shrink);
 *   pan  the case is wider or deeper than the frame, or has more than 25 elements: it keeps its natural
 *        size and the UI shows it in a pan/zoom viewport instead of shrinking text until it is unreadable.
 *
 * Pure: no DOM. Text width is estimated from a Helvetica-like advance table; the browser QA checks the
 * estimate against real measurements.
 */

import type { GsnDoc, GsnNode, NodeType } from './types';

/** x, y are the centre. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedNode extends Box {
  id: string;
  type: NodeType;
  depth: number;
  lines: string[];
  /** Contextual elements only. */
  side?: 'left' | 'right';
  owner?: string;
}

export interface LayoutEdge {
  kind: 'supportedBy' | 'inContextOf';
  from: string;
  to: string;
  points: Array<[number, number]>;
}

export interface Layout {
  mode: 'fit' | 'pan';
  width: number;
  height: number;
  nodes: Record<string, PlacedNode>;
  edges: LayoutEdge[];
  span: number;
}

export interface LayoutOptions {
  /** Frame width. */
  width: number;
  /** y where the diagram region starts. */
  top: number;
  /** y where it ends in fit mode. */
  bottom: number;
  margin: number;
  hGap: number;
  ctxGap: number;
  /** Elements above this count always use pan mode (default 25). */
  maxFitNodes?: number;
}

/**
 * Text sizes are the smallest that keep the 25-element AEB case in fit mode at 1280 px: the map is
 * shown at about 0.94 scale in a 1200 px Jira frame, so 12 px here is the floor for every label.
 * Solution text cannot go above 12 without widening a circle and pushing the AEB case into pan mode.
 */
export const DIM: Record<NodeType, { w: number; font: number }> = {
  Goal: { w: 156, font: 13 },
  Strategy: { w: 168, font: 13 },
  Solution: { w: 92, font: 12 },
  Context: { w: 120, font: 12.5 },
  Assumption: { w: 120, font: 12.5 },
  Justification: { w: 120, font: 12.5 },
};
export const ROOT_W = 220;
const MIN_V_GAP = 30;
const PAN_V_GAP = 56;

const NARROW = "iljtfr.,:;'!|() ";
/** Approximate rendered width of `s` at `size` px in a Helvetica-like sans. */
export function textWidth(s: string, size: number): number {
  let em = 0;
  for (const c of s) {
    if (NARROW.includes(c)) em += 0.3;
    else if ('mwMW%'.includes(c)) em += 0.86;
    else if (/[A-Z]/.test(c)) em += 0.68;
    else if (/[0-9]/.test(c)) em += 0.56;
    else if ('“”"–—→×'.includes(c)) em += 0.55;
    else if (/[a-z]/.test(c)) em += 0.53;
    else em += 0.6;
  }
  return em * size;
}

export function wrap(text: string, maxW: number, size: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (textWidth(next, size) <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/** Inner text width available inside a shape. */
export function innerWidth(type: NodeType, w: number): number {
  // The two text lines sit within 12 px of a circle's centre, where its chord is still about w - 4.
  if (type === 'Solution') return w - 12;
  if (type === 'Strategy') return w - 34;
  if (type === 'Context' || type === 'Assumption' || type === 'Justification') return w - 26;
  return w - 16;
}

/** Height of a shape; a Solution is a circle, so its height is its width. */
export function shapeHeight(type: NodeType, lines: number, width = DIM[type].w): number {
  if (type === 'Solution') return width;
  const f = DIM[type].font;
  if (type === 'Goal') return 22 + lines * (f + 3) + 8;
  if (type === 'Strategy') return 20 + lines * (f + 3) + 6;
  return 12 + lines * (f + 2.5) + 6;
}

/** Long solution texts get a wider circle (the smallest that keeps them to two, then three lines). */
export function solutionWidth(text: string): number {
  const fits = (w: number, max: number) => wrap(text, innerWidth('Solution', w), DIM.Solution.font).length <= max;
  if (fits(DIM.Solution.w, 2)) return DIM.Solution.w;
  for (const w of [108, 124, 140, 160, 184]) if (fits(w, 3)) return w;
  for (const w of [184, 208, 240]) if (fits(w, 4)) return w;
  return 240;
}

function widthOf(n: GsnNode, root: string): number {
  if (n.id === root) return ROOT_W;
  if (n.type === 'Solution') return solutionWidth(n.text);
  return DIM[n.type].w;
}

interface TNode {
  n: GsnNode;
  w: number;
  h: number;
  depth: number;
  leftExt: number;
  rightExt: number;
  kids: TNode[];
  off: number;
  x: number;
  ctxLeft: GsnNode[];
  ctxRight: GsnNode[];
}

interface Contour {
  l: number[];
  r: number[];
}

const at = (a: number[], d: number) => (d < a.length ? a[d] : a[a.length - 1]);

/**
 * Tries both sides for every element with exactly one contextual sidecar and keeps the narrowest
 * layout (ties keep the right side). Never shrinks text: a case that does not fit is laid out at its
 * natural size in pan mode.
 */
export function layoutCase(doc: GsnDoc, root: string, opt: LayoutOptions): Layout {
  const maxFit = opt.maxFitNodes ?? 25;
  const flexible = doc.nodes.filter((n) => n.inContextOf.length === 1).map((n) => n.id);
  let best: Layout | null = null;
  if (flexible.length > 10) best = layoutWithSides(doc, root, opt, new Set());
  else {
    for (let mask = 0; mask < 1 << flexible.length; mask++) {
      const left = new Set(flexible.filter((_, i) => mask & (1 << i)));
      const l = layoutWithSides(doc, root, opt, left);
      if (!best || l.span < best.span - 0.5) best = l;
    }
  }
  const chosen = best as Layout;
  if (chosen.mode === 'fit' && doc.nodes.length > maxFit) return { ...chosen, mode: 'pan' };
  return chosen;
}

function layoutWithSides(doc: GsnDoc, root: string, opt: LayoutOptions, leftSingles: Set<string>): Layout {
  const ctxW = DIM.Context.w;
  const firstParent: Record<string, string> = {};
  for (const n of doc.nodes) for (const k of n.supportedBy) if (doc.byId[k] && !(k in firstParent) && k !== root) firstParent[k] = n.id;

  const visiting = new Set<string>();
  const build = (id: string, depth: number): TNode => {
    visiting.add(id);
    const n = doc.byId[id];
    const w = widthOf(n, root);
    const lines = wrap(n.text, innerWidth(n.type, w), DIM[n.type].font);
    const ctx = n.inContextOf.map((c) => doc.byId[c]).filter((c): c is GsnNode => Boolean(c));
    // First context goes right, second left, then alternate.
    const flip = leftSingles.has(id);
    const ctxRight = ctx.filter((_, i) => (i % 2 === 0) !== flip);
    const ctxLeft = ctx.filter((_, i) => (i % 2 === 1) !== flip);
    const kids = n.supportedBy
      .filter((k) => doc.byId[k] && firstParent[k] === id && !visiting.has(k) && !['Context', 'Assumption', 'Justification'].includes(doc.byId[k].type))
      .map((k) => build(k, depth + 1));
    return {
      n,
      w,
      h: shapeHeight(n.type, lines.length, w),
      depth,
      leftExt: w / 2 + (ctxLeft.length ? opt.ctxGap + ctxW : 0),
      rightExt: w / 2 + (ctxRight.length ? opt.ctxGap + ctxW : 0),
      kids,
      off: 0,
      x: 0,
      ctxLeft,
      ctxRight,
    };
  };
  const tree = build(root, 0);

  // Bottom-up contour merge. A shallow subtree's last level is extended downward, so a leaf never
  // ends up hovering above a deeper, unrelated subtree.
  const contour = (t: TNode): Contour => {
    if (!t.kids.length) return { l: [-t.leftExt], r: [t.rightExt] };
    const cs = t.kids.map(contour);
    let merged: Contour = { l: [...cs[0].l], r: [...cs[0].r] };
    t.kids[0].off = 0;
    for (let i = 1; i < cs.length; i++) {
      const c = cs[i];
      const depthN = Math.max(merged.r.length, c.l.length);
      let shift = -Infinity;
      for (let d = 0; d < depthN; d++) shift = Math.max(shift, at(merged.r, d) - at(c.l, d) + opt.hGap);
      t.kids[i].off = shift;
      const l: number[] = [];
      const r: number[] = [];
      for (let d = 0; d < depthN; d++) {
        l.push(Math.min(at(merged.l, d), at(c.l, d) + shift));
        r.push(Math.max(at(merged.r, d), at(c.r, d) + shift));
      }
      merged = { l, r };
    }
    const mid = (t.kids[0].off + t.kids[t.kids.length - 1].off) / 2;
    for (const k of t.kids) k.off -= mid;
    return { l: [-t.leftExt, ...merged.l.map((v) => v - mid)], r: [t.rightExt, ...merged.r.map((v) => v - mid)] };
  };
  contour(tree);

  const all: TNode[] = [];
  const place = (t: TNode, x: number) => {
    t.x = x;
    all.push(t);
    for (const k of t.kids) place(k, x + k.off);
  };
  place(tree, 0);

  // Rows: each depth gets the height of its tallest element (or stacked sidecars); spare height becomes even gaps.
  const maxDepth = Math.max(...all.map((t) => t.depth));
  const rowH: number[] = [];
  for (let d = 0; d <= maxDepth; d++) {
    rowH.push(
      Math.max(
        ...all
          .filter((t) => t.depth === d)
          .map((t) => {
            const stack = (list: GsnNode[]) =>
              list.reduce((s, c, i) => s + shapeHeight(c.type, wrap(c.text, innerWidth(c.type, ctxW), DIM[c.type].font).length) + (i ? 6 : 0), 0);
            return Math.max(t.h, stack(t.ctxLeft), stack(t.ctxRight));
          }),
      ),
    );
  }
  const minX = Math.min(...all.map((t) => t.x - t.leftExt));
  const maxX = Math.max(...all.map((t) => t.x + t.rightExt));
  const span = maxX - minX;
  const avail = opt.bottom - opt.top;
  const sumRows = rowH.reduce((a, b) => a + b, 0);
  const fitGap = maxDepth ? Math.min(72, (avail - sumRows) / maxDepth) : 0;
  const fitsWide = span <= opt.width - 2 * opt.margin;
  const fitsTall = fitGap >= MIN_V_GAP || maxDepth === 0;
  const mode: 'fit' | 'pan' = fitsWide && fitsTall ? 'fit' : 'pan';
  const vGap = mode === 'fit' ? fitGap : PAN_V_GAP;
  const rowY: number[] = [];
  let y = opt.top;
  for (let d = 0; d <= maxDepth; d++) {
    rowY.push(y + rowH[d] / 2);
    y += rowH[d] + vGap;
  }
  const width = mode === 'fit' ? opt.width : Math.max(opt.width, Math.ceil(span + 2 * opt.margin));
  const height = mode === 'fit' ? opt.bottom : Math.ceil(y - vGap + 24);
  const dx = (width - span) / 2 - minX;
  const X = (v: number) => v + dx;

  const nodes: Record<string, PlacedNode> = {};
  const edges: LayoutEdge[] = [];
  for (const t of all) {
    const n = t.n;
    const cy = rowY[t.depth];
    nodes[n.id] = { id: n.id, type: n.type, depth: t.depth, x: X(t.x), y: cy, w: t.w, h: t.h, lines: wrap(n.text, innerWidth(n.type, t.w), DIM[n.type].font) };
    for (const [list, side] of [[t.ctxRight, 'right'], [t.ctxLeft, 'left']] as const) {
      const sized = list.map((c) => {
        const lines = wrap(c.text, innerWidth(c.type, ctxW), DIM[c.type].font);
        return { c, lines, h: shapeHeight(c.type, lines.length) };
      });
      const total = sized.reduce((s, e, i) => s + e.h + (i ? 6 : 0), 0);
      let top = cy - total / 2;
      for (const { c, lines, h } of sized) {
        if (nodes[c.id]) continue; // a context cited twice is drawn beside its first owner only
        const cx = side === 'right' ? X(t.x) + t.w / 2 + opt.ctxGap + ctxW / 2 : X(t.x) - t.w / 2 - opt.ctxGap - ctxW / 2;
        const ccy = top + h / 2;
        nodes[c.id] = { id: c.id, type: c.type, depth: t.depth, x: cx, y: ccy, w: ctxW, h, lines, side, owner: n.id };
        const x0 = side === 'right' ? X(t.x) + t.w / 2 : X(t.x) - t.w / 2;
        const x1 = side === 'right' ? cx - ctxW / 2 : cx + ctxW / 2;
        edges.push({ kind: 'inContextOf', from: n.id, to: c.id, points: Math.abs(ccy - cy) < 0.5 ? [[x0, cy], [x1, cy]] : [[x0, cy], [(x0 + x1) / 2, cy], [(x0 + x1) / 2, ccy], [x1, ccy]] });
        top += h + 6;
      }
    }
  }
  for (const t of all) {
    const p = nodes[t.n.id];
    for (const k of t.kids) {
      const c = nodes[k.n.id];
      const y0 = p.y + p.h / 2;
      const y1 = c.y - c.h / 2;
      const ym = y0 + (rowY[t.depth + 1] - rowH[t.depth + 1] / 2 - y0) / 2;
      edges.push({
        kind: 'supportedBy',
        from: p.id,
        to: c.id,
        points: Math.abs(p.x - c.x) < 0.5 ? [[p.x, y0], [c.x, y1]] : [[p.x, y0], [p.x, ym], [c.x, ym], [c.x, y1]],
      });
    }
  }
  // Shared evidence (an element supporting two parents) is drawn under its first parent; the other
  // parents get a direct edge so no supportedBy relation disappears from the picture.
  for (const t of all) {
    for (const k of t.n.supportedBy) {
      const p = nodes[t.n.id];
      const c = nodes[k];
      if (!c || firstParent[k] === t.n.id || c.side) continue;
      const y0 = p.y + p.h / 2;
      const y1 = c.y - c.h / 2;
      edges.push({ kind: 'supportedBy', from: p.id, to: c.id, points: [[p.x, y0], [p.x, y0 + 10], [c.x, y1 - 10], [c.x, y1]] });
    }
  }
  return { mode, width, height, nodes, edges, span };
}
