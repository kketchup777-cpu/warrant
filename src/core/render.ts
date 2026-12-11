/**
 * SVG renderer: standard GSN shapes in neutral ink, and one crimson accent reserved for the
 * weakest-link path, broken evidence and defeater marks. Pure string output, presentation
 * attributes only (no style attributes), so it renders under Forge's Custom UI content policy and
 * downloads as a self-contained file. Inside the app, src/ui/warrant.css maps every PALETTE hex onto
 * the host's design tokens (CSS outranks presentation attributes), so the map follows Jira's theme;
 * the classes on each element group (node type, s-<state>, on-path, cause) exist for that stylesheet.
 * No label is smaller than 12 px.
 */

import { layoutCase, DIM, textWidth, type Layout, type PlacedNode } from './layout';
import type { CaseResult, EvidenceIssue, GsnDoc, NodeResult } from './types';

export const PALETTE = {
  paper: '#f8f8f5',
  card: '#ffffff',
  ink: '#18212f',
  muted: '#5b6472',
  rule: '#dcdcd5',
  crimson: '#c42a2f',
  crimsonTint: '#fbeceb',
} as const;

const { paper: PAPER, card: CARD, ink: INK, muted: MUTED, rule: RULE, crimson: CRIMSON, crimsonTint: CRIMSON_TINT } = PALETTE;
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, Menlo, 'SF Mono', monospace";
const W = 1280;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (v: number) => (Math.round(v * 10) / 10).toString();

export interface RenderInput {
  doc: GsnDoc;
  result: CaseResult;
  issues: EvidenceIssue[];
  title: string;
}

export interface RenderOptions {
  /** Draw the verdict banner inside the SVG (downloads, screenshots). The app shows it as HTML instead. */
  banner?: boolean;
}

export interface Rendered {
  svg: string;
  layout: Layout;
  width: number;
  height: number;
}

export function renderCase({ doc, result, issues, title }: RenderInput, opts: RenderOptions = {}): Rendered {
  const banner = opts.banner ?? false;
  const top = banner ? 128 : 22;
  const bottom = banner ? 668 : 572;
  const layout = layoutCase(doc, result.root, { width: W, top, bottom, margin: 24, hGap: 22, ctxGap: 16 });
  const width = layout.width;
  // Room under the last row for its status words (REOPENED, STALE) above the legend rule.
  const height = layout.mode === 'fit' ? (banner ? 720 : bottom + 58) : layout.height + 58;
  // An explicit, undeveloped gap is not a break: its path is drawn dashed in ink, never crimson.
  const gap = result.rootState === 'UNDEVELOPED';
  const onPath = new Set(result.path);
  const pathEdges = new Set(result.path.slice(1).map((id, i) => `${result.path[i]}>${id}`));
  const byKey = Object.fromEntries(issues.map((i) => [i.key, i]));
  const out: string[] = [];

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${SANS}" role="img" aria-label="${esc(`${title}: ${result.verdict.headline}`)}">`,
  );
  out.push(`<title>${esc(`${title}: ${result.verdict.headline}`)}</title>`);
  out.push(`<defs>
<marker id="arF" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${INK}"/></marker>
<marker id="arR" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${CRIMSON}"/></marker>
<marker id="arH" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0.8,0.8 L9.2,5 L0.8,9.2 z" fill="${PAPER}" stroke="${INK}" stroke-width="1.2"/></marker>
</defs>`);
  out.push(`<rect width="${width}" height="${height}" fill="${PAPER}"/>`);

  if (banner) out.push(bannerSvg(result, title, width, doc.nodes.length));

  const edgeSvg = (pts: Array<[number, number]>, stroke: string, sw: number, marker: string) =>
    `<polyline points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="none" stroke="${stroke}" stroke-width="${sw}" marker-end="url(#${marker})"/>`;
  out.push(`<g id="edges">`);
  for (const e of layout.edges) {
    if (e.kind === 'inContextOf') out.push(edgeSvg(e.points, INK, 1, 'arH'));
    else if (!pathEdges.has(`${e.from}>${e.to}`)) out.push(edgeSvg(e.points, INK, 1.1, 'arF'));
  }
  for (const e of layout.edges) {
    if (e.kind !== 'supportedBy' || !pathEdges.has(`${e.from}>${e.to}`)) continue;
    out.push(gap ? edgeSvg(e.points, INK, 1.6, 'arF').replace('/>', ' stroke-dasharray="6 4"/>') : edgeSvg(e.points, CRIMSON, 2.6, 'arR'));
  }
  out.push(`</g>`);

  out.push(`<g id="nodes">`);
  for (const p of Object.values(layout.nodes)) out.push(nodeSvg(p, doc, result, gap ? new Set<string>() : onPath, byKey));
  out.push(`</g>`);

  out.push(legend(height - 14, width));
  out.push(`</svg>`);
  return { svg: out.join('\n'), layout, width, height };
}

function bannerSvg(result: CaseResult, title: string, width: number, elements: number): string {
  const failing = result.rootState !== 'SUPPORTED';
  const [pre, post] = splitHeadline(result.verdict.headline, result.rootState);
  return [
    `<g id="banner">`,
    `<text x="24" y="30" font-size="12" fill="${MUTED}">${esc(title)}</text>`,
    `<text x="${width - 24}" y="30" font-size="12" text-anchor="end" fill="${MUTED}">${esc(rollupNote(result, elements))}</text>`,
    `<text x="24" y="66" font-size="26" font-weight="600" fill="${INK}">${esc(pre)}<tspan fill="${failing && result.rootState !== 'UNDEVELOPED' ? CRIMSON : INK}" font-weight="800">${esc(result.rootState)}</tspan>${esc(post)}</text>`,
    `<text x="24" y="94" font-size="14.5" fill="${INK}">${esc(result.verdict.detail)}</text>`,
    `<line x1="24" y1="110" x2="${width - 24}" y2="110" stroke="${RULE}" stroke-width="1"/>`,
    `</g>`,
  ].join('');
}

export function splitHeadline(h: string, state: string): [string, string] {
  const i = h.indexOf(state);
  return i < 0 ? [h + ' ', ''] : [h.slice(0, i), h.slice(i + state.length)];
}

export function rollupNote(r: CaseResult, elements: number): string {
  const ev = r.evidenceTotal;
  const ok = r.evidenceSupported;
  if (r.openDefeaters.length && ok === ev) return `A plain link rollup says ${ok}/${ev} evidence Done   ·   Warrant: ${r.root} ${r.rootState}`;
  return `${ok} of ${ev} evidence items supported   ·   ${elements} elements   ·   evidence-state overlay, not a safety verdict`;
}

function textBlock(lines: string[], x: number, yTop: number, size: number, lh: number, fill: string, halo: string): string {
  return lines
    .map(
      (l, i) =>
        `<text x="${f(x)}" y="${f(yTop + size + i * lh)}" font-size="${size}" fill="${fill}" text-anchor="middle" paint-order="stroke" stroke="${halo}" stroke-width="3" stroke-linejoin="round">${esc(l)}</text>`,
    )
    .join('');
}

/** Short status word under a broken Solution: REOPENED, IN PROGRESS, STALE, NOT INDEPENDENT, NOT FOUND. */
export function statusWord(res: NodeResult | undefined, ev: EvidenceIssue | undefined): string {
  if (!res) return '';
  if (res.state === 'STALE') return 'STALE';
  if (res.state === 'DEFEATED') return 'DEFEATED';
  if (res.state !== 'UNSUPPORTED') return '';
  if (!ev) return 'NOT FOUND';
  if (ev.statusCategory !== 'done') return ev.status.toUpperCase();
  if (res.independence && res.independence.required && !res.independence.ok) return 'NOT INDEPENDENT';
  return 'UNSUPPORTED';
}

function ariaLabel(p: PlacedNode, doc: GsnDoc, res: NodeResult | undefined): string {
  const n = doc.byId[p.id];
  return `${p.id} ${p.type}${res ? `, ${res.state}` : ''}: ${n.text}${n.issue ? ` (${n.issue})` : ''}`;
}

function nodeSvg(p: PlacedNode, doc: GsnDoc, r: CaseResult, onPath: Set<string>, byKey: Record<string, EvidenceIssue>): string {
  const n = doc.byId[p.id];
  const res = r.nodes[p.id];
  const hot = onPath.has(p.id);
  const defeated = res?.state === 'DEFEATED';
  const stroke = hot || defeated ? CRIMSON : INK;
  const sw = hot || defeated ? 2.4 : 1.25;
  const isCause = r.cause === p.id && r.rootState !== 'UNDEVELOPED';
  const fill = isCause ? CRIMSON_TINT : CARD;
  const x0 = p.x - p.w / 2;
  const y0 = p.y - p.h / 2;
  const font = DIM[p.type].font;
  const cls = `node ${p.type.toLowerCase()}${res ? ` s-${res.state.toLowerCase()}` : ''}${hot ? ' on-path' : ''}${isCause ? ' cause' : ''}`;
  const g: string[] = [`<g class="${cls}" data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(ariaLabel(p, doc, res))}">`];
  const idLabel = (x: number, y: number, anchor = 'start', text = p.id, room = Infinity) =>
    `<text x="${f(x)}" y="${f(y)}" font-family="${MONO}" font-size="12" font-weight="700" fill="${hot || defeated ? CRIMSON : MUTED}" text-anchor="${anchor}"${squeeze(text, 12, room)}>${esc(text)}</text>`;

  if (p.type === 'Goal') {
    g.push(`<rect class="shape" x="${f(x0)}" y="${f(y0)}" width="${f(p.w)}" height="${f(p.h)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`);
    // Defeater slash: drawn under the text at low opacity, clipped to the claim box, so the claim stays legible.
    if (defeated) {
      g.push(`<line x1="${f(x0 + 4)}" y1="${f(y0 + p.h - 4)}" x2="${f(x0 + p.w - 4)}" y2="${f(y0 + 4)}" stroke="${CRIMSON}" stroke-width="5" stroke-linecap="round" opacity="0.32"/>`);
    }
    g.push(idLabel(x0 + 8, y0 + 15));
    if (n.issue) g.push(`<text x="${f(x0 + p.w - 8)}" y="${f(y0 + 15)}" font-family="${MONO}" font-size="12" fill="${MUTED}" text-anchor="end"${squeeze(n.issue, 12, p.w / 2)}>${esc(n.issue)}</text>`);
    g.push(textBlock(p.lines, p.x, y0 + 19, font, font + 3, INK, fill));
    if (n.undeveloped) {
      const by = y0 + p.h;
      g.push(`<path d="M${f(p.x)},${f(by)} l7,8 l-7,8 l-7,-8 z" fill="${PAPER}" stroke="${INK}" stroke-width="1.25"/>`);
    }
    if (defeated) g.push(defeatPill(p.x + 8, y0 + p.h + 6, res.defeatedBy));
  } else if (p.type === 'Strategy') {
    const k = 12;
    g.push(
      `<path class="shape" d="M${f(x0 + k)},${f(y0)} L${f(x0 + p.w)},${f(y0)} L${f(x0 + p.w - k)},${f(y0 + p.h)} L${f(x0)},${f(y0 + p.h)} z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`,
    );
    if (defeated) g.push(`<line x1="${f(x0 + 6)}" y1="${f(y0 + p.h - 4)}" x2="${f(x0 + p.w - 6)}" y2="${f(y0 + 4)}" stroke="${CRIMSON}" stroke-width="5" stroke-linecap="round" opacity="0.32"/>`);
    g.push(idLabel(x0 + k + 6, y0 + 14));
    g.push(textBlock(p.lines, p.x, y0 + 17, font, font + 3, INK, fill));
    if (defeated) g.push(defeatPill(p.x + 8, y0 + p.h + 6, res.defeatedBy));
  } else if (p.type === 'Solution') {
    const rad = p.w / 2;
    g.push(`<circle class="shape" cx="${f(p.x)}" cy="${f(p.y)}" r="${f(rad)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`);
    if (defeated) g.push(`<line x1="${f(p.x - rad * 0.68)}" y1="${f(p.y + rad * 0.68)}" x2="${f(p.x + rad * 0.68)}" y2="${f(p.y - rad * 0.68)}" stroke="${CRIMSON}" stroke-width="5" stroke-linecap="round" opacity="0.32"/>`);
    // One centred block: id line (with the independence level), the text lines, the issue key line.
    const lines = p.lines;
    const lh = font + 2;
    const blockH = 13 + lines.length * lh + 14;
    const top = p.y - blockH / 2;
    // Usable width of the circle at the far edge of a label line, with 4 px clear of the outline.
    const chord = (yEdge: number) => 2 * Math.sqrt(Math.max(0, rad * rad - (yEdge - p.y) ** 2)) - 8;
    g.push(idLabel(p.x, top + 10, 'middle', p.id + (n.independence ? ' · ' + n.independence : ''), chord(top + 1)));
    g.push(textBlock(lines, p.x, top + 13, font, lh, INK, fill));
    const ev = n.issue ? byKey[n.issue] : undefined;
    const good = res?.state === 'SUPPORTED';
    const keyY = top + 13 + lines.length * lh + 12;
    const key = (n.issue ?? 'unbound') + (good ? ' ✓' : '');
    g.push(
      `<text x="${f(p.x)}" y="${f(keyY)}" font-family="${MONO}" font-size="12" fill="${good ? INK : CRIMSON}" text-anchor="middle"${squeeze(key, 12, chord(keyY + 1))}>${esc(key)}</text>`,
    );
    const word = statusWord(res, ev);
    if (word && !defeated) {
      g.push(`<text class="ext" x="${f(p.x)}" y="${f(p.y + rad + 16)}" font-size="12" font-weight="700" fill="${CRIMSON}" text-anchor="middle">${esc(word)}</text>`);
    }
    if (defeated) g.push(defeatPill(p.x - pillWidth(res.defeatedBy) / 2, p.y + rad + 5, res.defeatedBy));
  } else {
    const rx = p.type === 'Context' ? p.h / 2 : p.w / 2;
    g.push(`<rect class="shape" x="${f(x0)}" y="${f(y0)}" width="${f(p.w)}" height="${f(p.h)}" rx="${f(Math.min(rx, p.w / 2))}" ry="${f(p.h / 2)}" fill="${CARD}" stroke="${INK}" stroke-width="1"/>`);
    g.push(textBlock(p.lines, p.x, y0 + 6, font, font + 2.5, MUTED, CARD));
    if (p.type !== 'Context') {
      const letter = p.type === 'Assumption' ? 'A' : 'J';
      g.push(`<text class="ext" x="${f(x0 + p.w - 4)}" y="${f(y0 + p.h + 12)}" font-size="12" font-weight="700" font-style="italic" fill="${INK}">${letter}</text>`);
    }
    g.push(`<text class="ext" x="${f(x0 + 2)}" y="${f(y0 - 4)}" font-family="${MONO}" font-size="12" fill="${MUTED}">${esc(p.id)}</text>`);
  }
  g.push('</g>');
  return g.join('');
}

/**
 * Monospace labels advance 0.6 em per character. A label longer than `room` (a long project key in a
 * small circle) is fitted with textLength instead of spilling over the outline.
 */
function squeeze(text: string, size: number, room: number): string {
  const width = [...text].length * 0.6 * size;
  return width > room && room > 0 ? ` textLength="${f(room)}" lengthAdjust="spacingAndGlyphs"` : '';
}

function pillText(keys: string[]): string {
  return `× defeated by ${keys.join(', ')}`;
}

export function pillWidth(keys: string[]): number {
  return Math.ceil(textWidth(pillText(keys), 12) * 1.06) + 18;
}

/** Crimson pill under a defeated element: "× defeated by AEB-31". */
function defeatPill(x: number, y: number, keys: string[]): string {
  const w = pillWidth(keys);
  return `<g class="ext defeat-pill"><rect x="${f(x)}" y="${f(y)}" width="${w}" height="20" rx="10" fill="${CRIMSON}"/><text x="${f(x + w / 2)}" y="${f(y + 14.2)}" font-size="12" font-weight="700" fill="${CARD}" text-anchor="middle">${esc(pillText(keys))}</text></g>`;
}

function legend(y: number, width: number): string {
  const items: string[] = [];
  let x = 24;
  const label = (t: string) => {
    items.push(`<text x="${x}" y="${y + 4}" font-size="12" fill="${MUTED}">${esc(t)}</text>`);
    x += Math.ceil(textWidth(t, 12)) + 22;
  };
  items.push(`<rect x="${x}" y="${y - 6}" width="16" height="11" fill="${CARD}" stroke="${INK}"/>`);
  x += 22;
  label('Claim (goal)');
  items.push(`<path d="M${x + 3},${y - 6} h15 l-3,11 h-15 z" fill="${CARD}" stroke="${INK}"/>`);
  x += 24;
  label('Strategy');
  items.push(`<circle cx="${x + 6}" cy="${y - 1}" r="6" fill="${CARD}" stroke="${INK}"/>`);
  x += 18;
  label('Evidence (Jira issue)');
  items.push(`<rect x="${x}" y="${y - 6}" width="20" height="11" rx="5.5" fill="${CARD}" stroke="${INK}"/>`);
  x += 26;
  label('Context');
  items.push(`<path d="M${x + 6},${y - 7} l6,6 l-6,6 l-6,-6 z" fill="${PAPER}" stroke="${INK}"/>`);
  x += 18;
  label('Undeveloped');
  items.push(`<line x1="${x}" y1="${y - 1}" x2="${x + 22}" y2="${y - 1}" stroke="${CRIMSON}" stroke-width="2.6"/>`);
  x += 28;
  label('Weakest link');
  items.push(`<rect x="${x}" y="${y - 8}" width="24" height="15" rx="7.5" fill="${CRIMSON}"/><text x="${x + 12}" y="${y + 3.5}" font-size="12" font-weight="700" fill="${CARD}" text-anchor="middle">×</text>`);
  x += 30;
  label('Defeated by an open bug');
  items.push(`<text x="${width - 24}" y="${y + 4}" font-size="12" fill="${MUTED}" text-anchor="end">Evidence-state overlay, not a safety verdict</text>`);
  return `<g id="legend"><line x1="24" y1="${y - 18}" x2="${width - 24}" y2="${y - 18}" stroke="${RULE}"/>${items.join('')}</g>`;
}
