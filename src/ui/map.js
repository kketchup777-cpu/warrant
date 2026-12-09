/**
 * Warrant project page (`jira:projectPage` warrant-map).
 *
 * Order on screen: verdict sentence → count line → GSN sheet (click any element to inspect) →
 * JQL row → elements that need attention → Import gsn2x YAML (live lint) → sample controls.
 * The SVG comes from the backend renderer (src/core/render.ts); the import panel lints in the browser
 * with the same pure linter the backend and the MCP action use.
 */
import { lintGsn } from '../core/lint';
import { call, openIssue, openSearch } from './shared/api';
import { chain, copyText, h, lozenge, mount, plural, when } from './shared/dom';

const root = document.getElementById('root');
const state = { data: null, selected: null, zoom: 1, centred: false, busy: null, notice: null, draft: null, draftTitle: '', confirmReset: false, loadedAt: null };

const EXAMPLE_DRAFT = `module:
  name: Brake-by-wire
  brief: Draft argument, lint it before saving

G1:
  text: Brake-by-wire is acceptably safe
  supportedBy: [S1]
  inContextOf: [C1]
C1:
  text: Vehicle platform P7
S1:
  text: Argue over each hazard
  supportedBy: [G2, G3]
G2:
  text: Hazard H1 is mitigated
  supportedBy: [Sn1]
G3:
  text: Hazard H2 is mitigated
  undeveloped: true
Sn1:
  text: HIL report
  issue: BBW-7
`;

/* ------------------------------------------------------------------ data */

async function load() {
  state.busy = 'load';
  render();
  try {
    state.data = await call('getMap');
    state.centred = false;
    state.loadedAt = new Date().toISOString();
    if (state.draft === null) state.draft = state.data.hasCase ? state.data.case.yaml : EXAMPLE_DRAFT;
    if (state.selected && !(state.data.explanations || {})[state.selected]) state.selected = null;
  } catch (error) {
    state.data = null;
    state.notice = { kind: 'error', text: error.message };
  } finally {
    state.busy = null;
    render();
  }
}

async function act(name, payload, done) {
  state.busy = name;
  state.notice = null;
  render();
  try {
    const result = await call(name, payload);
    const map = result && result.map ? result.map : result;
    if (map && map.project) state.data = map;
    state.loadedAt = new Date().toISOString();
    state.notice = { kind: 'ok', text: done(result) };
    if (state.data && state.data.hasCase && (name === 'seedSample' || name === 'resetSample')) state.draft = state.data.case.yaml;
  } catch (error) {
    state.notice = { kind: 'error', text: error.message };
  } finally {
    state.busy = null;
    state.confirmReset = false;
    render();
  }
}

/* ------------------------------------------------------------------ pieces */

function verdict(d) {
  const r = d.result;
  const head = r.verdict.headline;
  const i = head.indexOf(r.rootState);
  const failing = r.rootState !== 'SUPPORTED' && r.rootState !== 'UNDEVELOPED';
  const title = i < 0 ? head : [head.slice(0, i), h('span', { class: failing ? 'state-word bad' : 'state-word' }, r.rootState), head.slice(i + r.rootState.length)];
  const defeaters = r.openDefeaters.length;
  return h(
    'header',
    { class: 'verdict' },
    h(
      'div',
      { class: 'verdict-text' },
      h('h1', {}, title),
      h('p', { class: 'detail' }, r.verdict.detail),
      alsoLine(d),
      h(
        'p',
        { class: 'counts' },
        h('span', { class: 'num' }, `${r.evidenceSupported} of ${plural(r.evidenceTotal, 'evidence item')} supported`),
        ' · ',
        h('span', { class: defeaters ? 'num bad' : 'num' }, plural(defeaters, 'open defeater')),
        ' · ',
        `${d.case.title} · ${d.case.elements} elements · computed live from Jira ${state.loadedAt ? when(state.loadedAt) : ''}`,
      ),
    ),
    h(
      'div',
      { class: 'verdict-actions' },
      h('button', { type: 'button', class: 'btn', onclick: downloadSvg, disabled: !!state.busy }, 'Download SVG'),
      h('button', { type: 'button', class: 'btn', onclick: load, disabled: !!state.busy }, state.busy === 'load' ? 'Refreshing…' : 'Refresh'),
    ),
  );
}

const WORD = { STALE: 'stale', UNSUPPORTED: 'unsupported', DEFEATED: 'defeated' };

/** The other breaks the headline does not name, so three failures never read as one. */
function alsoLine(d) {
  const others = d.attention.filter((a) => a.node !== d.result.cause);
  if (!others.length) return null;
  return h(
    'p',
    { class: 'detail also' },
    'Also: ',
    others.slice(0, 3).map((a, i) => [i ? ', ' : '', h('button', { type: 'button', class: 'link mono bad', onclick: () => select(a.node) }, a.node), ` ${WORD[a.state] || a.state.toLowerCase()}${a.issue ? ` (${a.issue})` : ''}`]),
    others.length > 3 ? ` and ${others.length - 3} more under Needs attention` : '',
    '.',
  );
}

function downloadSvg() {
  const d = state.data;
  if (!d || !d.downloadSvg) return;
  try {
    const blob = new Blob([d.downloadSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `warrant-${d.project.key.toLowerCase()}-safety-case.svg`, class: 'offscreen' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    state.notice = { kind: 'ok', text: 'SVG downloaded: the map with its verdict banner, 1280 px wide.' };
  } catch {
    state.notice = { kind: 'error', text: 'This browser blocked the download from inside Jira. Use Copy JQL or the Rovo agent instead.' };
  }
  render();
}

function sheet(d) {
  const wrap = h('div', { class: `sheet ${d.mode === 'pan' ? 'pan' : 'fit'}` });
  const canvas = h('div', { class: 'canvas', role: 'group', 'aria-label': `GSN safety case map, ${d.case.elements} elements. Select an element to inspect it.` });
  canvas.innerHTML = d.svg; // generated by src/core/render.ts, every string escaped
  const svg = canvas.querySelector('svg');
  if (svg && d.mode === 'pan') {
    svg.setAttribute('width', String(Math.round(d.svgSize.width * state.zoom)));
    svg.setAttribute('height', String(Math.round(d.svgSize.height * state.zoom)));
  }
  for (const g of canvas.querySelectorAll('g.node')) {
    const id = g.getAttribute('data-id');
    if (id === state.selected) g.classList.add('selected');
    g.addEventListener('click', () => select(id));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        select(id);
      }
    });
  }
  wrap.append(canvas);
  if (d.mode === 'pan') {
    const path = [...d.result.path].reverse();
    wrap.prepend(
      h(
        'div',
        { class: 'zoom', role: 'toolbar', 'aria-label': 'Large case: weakest link and zoom' },
        path.length
          ? h('span', { class: 'zoom-path' }, d.result.rootState === 'UNDEVELOPED' ? 'Open gap: ' : 'Weakest link: ', chain(path, d.result.rootState !== 'UNDEVELOPED'), ' ', h('button', { type: 'button', class: 'btn small', onclick: () => centreOn(d.result.cause, true) }, 'Show'))
          : h('span', { class: 'zoom-path muted' }, `${d.case.elements} elements: scroll or zoom to read the whole case.`),
        h('button', { type: 'button', class: 'btn small', onclick: () => zoom(0.8), 'aria-label': 'Zoom out' }, '−'),
        h('button', { type: 'button', class: 'btn small', onclick: () => zoom(0), 'aria-label': 'Fit width' }, `${Math.round(state.zoom * 100)}%`),
        h('button', { type: 'button', class: 'btn small', onclick: () => zoom(1.25), 'aria-label': 'Zoom in' }, '+'),
      ),
    );
  }
  if (state.selected) wrap.append(drawer(d, state.selected));
  // A scrolled sheet (large case, or a phone) opens on the element that breaks the argument, or on
  // the top claim when nothing is broken, never on its left edge.
  requestAnimationFrame(() => {
    if (!state.centred) {
      state.centred = true;
      centreOn(d.result.cause || d.result.root, false);
    }
  });
  return wrap;
}

function centreOn(id, smooth) {
  const canvas = document.querySelector('.sheet .canvas');
  const svg = canvas && canvas.querySelector('svg');
  const g = id && canvas && canvas.querySelector(`g.node[data-id="${id}"]`);
  if (!svg || !g || canvas.scrollWidth <= canvas.clientWidth + 1) return;
  const box = g.getBoundingClientRect();
  const frame = canvas.getBoundingClientRect();
  const left = canvas.scrollLeft + box.left - frame.left + box.width / 2 - canvas.clientWidth / 2;
  const top = canvas.scrollTop + box.top - frame.top + box.height / 2 - canvas.clientHeight / 2;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  canvas.scrollTo({ left: Math.max(0, left), top: Math.max(0, top), behavior: smooth && !reduce ? 'smooth' : 'auto' });
}

function zoom(factor) {
  const d = state.data;
  if (!d) return;
  if (factor === 0) {
    const width = (root.clientWidth || 1200) - 2;
    state.zoom = Math.min(1, width / d.svgSize.width);
  } else state.zoom = Math.max(0.3, Math.min(2.5, state.zoom * factor));
  render();
}

function select(id) {
  state.selected = state.selected === id ? null : id;
  render();
  if (state.selected) document.querySelector('.drawer .close')?.focus();
}

function drawer(d, id) {
  const e = d.explanations[id];
  if (!e) return null;
  const rows = [];
  if (e.issue) {
    const i = e.issue;
    rows.push(
      h('dt', {}, 'Jira issue'),
      h(
        'dd',
        {},
        h('button', { type: 'button', class: 'link mono', onclick: () => openIssue(i.key) }, i.key),
        i.found ? ` ${i.summary}` : ' not found or not visible to you',
      ),
    );
    if (i.found) {
      rows.push(h('dt', {}, 'Status'), h('dd', {}, i.status, i.statusCategory !== 'done' ? h('span', { class: 'bad' }, ' (not Done)') : null));
      rows.push(h('dt', {}, 'Last change'), h('dd', { class: 'num' }, when(i.lastTrackedChange)));
      if (e.type === 'Solution') {
        rows.push(h('dt', {}, 'Review baseline'), h('dd', { class: 'num' }, when(i.baseline), i.reviewedAt ? ` · recorded ${when(i.reviewedAt)}` : ' · case baseline'));
      }
    }
  }
  if (e.independence && e.independence.required) {
    const ind = e.independence;
    rows.push(
      h('dt', {}, `ASIL D independence (${ind.level})`),
      h('dd', { class: ind.ok ? '' : 'bad' }, ind.ok ? '✓ Reviewer is not the evidence author' : ind.reason),
    );
  }
  if (e.defeatedBy.length) {
    rows.push(
      h('dt', {}, 'Defeated by'),
      h(
        'dd',
        {},
        e.defeatedBy.map((x) => h('div', { class: 'bad' }, h('button', { type: 'button', class: 'link mono bad', onclick: () => openIssue(x.key) }, x.key), ` ${x.summary || ''} (${x.status || 'open'})`)),
      ),
    );
  }
  if (e.supportedBy.length) {
    rows.push(
      h('dt', {}, 'Supported by'),
      h(
        'dd',
        { class: 'kids' },
        e.supportedBy.map((k) => h('button', { type: 'button', class: 'kid', onclick: () => select(k.node) }, h('code', {}, k.node), ' ', lozenge(k.state))),
      ),
    );
  }
  if (e.inContextOf.length) rows.push(h('dt', {}, 'In context of'), h('dd', {}, e.inContextOf.map((c) => h('div', {}, h('code', {}, c.node), ` ${c.text}`))));
  rows.push(h('dt', {}, 'Path to top claim'), h('dd', {}, chain(e.path, e.onWeakestLink && e.state !== 'SUPPORTED')));
  return h(
    'aside',
    { class: 'drawer', 'aria-label': `Element ${id}`, onkeydown: (ev) => ev.key === 'Escape' && select(id) },
    h('div', { class: 'drawer-head' }, h('h2', {}, h('code', {}, e.node), ` ${e.type}`), h('button', { type: 'button', class: 'btn small close', onclick: () => select(id), 'aria-label': 'Close the inspector' }, 'Close')),
    h('p', { class: 'claim' }, e.text),
    h('p', { class: 'state-line' }, lozenge(e.state), e.onWeakestLink && e.state !== 'SUPPORTED' ? h('span', { class: 'bad' }, ' on the weakest link') : null),
    h('p', { class: 'reason' }, capital(e.reason), '.'),
    h('dl', {}, rows),
  );
}

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function jqlRow(d) {
  return h(
    'section',
    { class: 'jql', 'aria-labelledby': 'jql-h' },
    h('h2', { id: 'jql-h' }, 'Find these issues in Jira', h('span', { class: 'muted' }, ' — the warrant issue property is indexed for JQL')),
    h(
      'div',
      { class: 'jql-row' },
      h('input', { class: 'mono', id: 'jql', readonly: true, value: d.jql, 'aria-label': 'JQL for evidence that needs attention', onfocus: (e) => e.target.select() }),
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: async () => {
            const ok = await copyText(d.jql);
            state.notice = ok ? { kind: 'ok', text: 'JQL copied.' } : { kind: 'error', text: 'Copy was blocked here. The JQL field is selected; press Ctrl+C or ⌘C.' };
            render();
            if (!ok) document.getElementById('jql')?.select();
          },
        },
        'Copy JQL',
      ),
      h('button', { type: 'button', class: 'btn primary', onclick: () => openSearch(d.jql) }, 'Open in search'),
    ),
  );
}

function attention(d) {
  if (!d.attention.length && !d.missing.length) return null;
  return h(
    'section',
    { class: 'attention', 'aria-labelledby': 'att-h' },
    h('h2', { id: 'att-h' }, 'Needs attention', h('span', { class: 'muted' }, ` — ${plural(d.attention.length, 'element')}`)),
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Element'), h('th', { scope: 'col' }, 'Issue'), h('th', { scope: 'col' }, 'State'), h('th', { scope: 'col' }, 'Why'))),
      h(
        'tbody',
        {},
        d.attention.map((a) =>
          h(
            'tr',
            {},
            h('td', {}, h('button', { type: 'button', class: 'link mono', onclick: () => select(a.node) }, a.node)),
            h('td', {}, a.issue ? h('button', { type: 'button', class: 'link mono', onclick: () => openIssue(a.issue) }, a.issue) : '—'),
            h('td', {}, lozenge(a.state)),
            h('td', {}, capital(a.reason)),
          ),
        ),
      ),
    ),
    d.missing.length ? h('p', { class: 'muted' }, `Not visible to you, treated as unsupported: ${d.missing.join(', ')}.`) : null,
  );
}

function importPanel(d) {
  const report = lintGsn(state.draft || '');
  const errors = report.diagnostics.filter((x) => x.severity === 'error').length;
  const canSave = d.canAdmin && report.ok && !state.busy;
  return h(
    'section',
    { class: 'import', 'aria-labelledby': 'imp-h' },
    h('h2', { id: 'imp-h' }, 'Import a gsn2x safety case', h('span', { class: 'muted' }, ' — checked against GSN-E01 to GSN-E06 as you type')),
    h(
      'div',
      { class: 'import-grid' },
      h(
        'div',
        { class: 'draft' },
        h('label', { for: 'draft' }, 'gsn2x YAML'),
        h('textarea', {
          id: 'draft',
          class: 'mono',
          spellcheck: 'false',
          rows: '18',
          oninput: (e) => {
            state.draft = e.target.value;
            renderLint();
          },
        }),
        h(
          'div',
          { class: 'save-row' },
          h('label', { for: 'draft-title', class: 'inline' }, 'Title'),
          h('input', { id: 'draft-title', value: state.draftTitle, placeholder: 'Brake-by-wire safety case', oninput: (e) => (state.draftTitle = e.target.value) }),
          h(
            'button',
            { type: 'button', class: 'btn primary', id: 'save', disabled: !canSave, onclick: () => act('importCase', { yaml: state.draft, title: state.draftTitle }, () => 'Saved. The map above now shows this case, evaluated against live Jira.') },
            state.busy === 'importCase' ? 'Saving…' : "Save as this project's safety case",
          ),
        ),
        h('p', { class: 'muted', id: 'save-note' }, d.canAdmin ? (errors ? 'Fix the errors before saving.' : 'Saving replaces the project\'s current case.') : `Only an administrator of ${d.project.key} can save a case. Anyone can lint a draft here.`),
      ),
      h('div', { class: 'lint', id: 'lint', 'aria-live': 'polite' }, lintView(report)),
    ),
  );
}

function lintView(report) {
  const head = report.ok
    ? h('p', { class: 'lint-head' }, `✓ Well-formed: ${plural(report.elements, 'element')}, 0 errors, ${plural(report.warnings, 'warning')}.`)
    : h('p', { class: 'lint-head bad' }, `${plural(report.errors, 'error')}, ${plural(report.warnings, 'warning')} in ${plural(report.elements, 'element')}.`);
  if (!report.diagnostics.length) return [head];
  return [
    head,
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Rule'), h('th', { scope: 'col' }, 'Line'), h('th', { scope: 'col' }, 'Element'), h('th', { scope: 'col' }, 'Finding and fix'))),
      h(
        'tbody',
        {},
        report.diagnostics.slice(0, 60).map((x) =>
          h(
            'tr',
            { class: x.severity === 'error' ? 'err' : 'warn' },
            h('td', { class: 'mono' }, x.rule),
            h('td', { class: 'num' }, x.line ?? '—'),
            h('td', { class: 'mono' }, x.node ?? '—'),
            h('td', {}, x.message, x.hint ? h('div', { class: 'hint' }, 'Fix: ', x.hint) : null),
          ),
        ),
      ),
    ),
  ];
}

let lintTimer = null;
function renderLint() {
  clearTimeout(lintTimer);
  lintTimer = setTimeout(() => {
    const el = document.getElementById('lint');
    if (!el || !state.data) return;
    const report = lintGsn(state.draft || '');
    mount(el, lintView(report));
    const save = document.getElementById('save');
    if (save) save.disabled = !(state.data.canAdmin && report.ok && !state.busy);
    const note = document.getElementById('save-note');
    if (note && state.data.canAdmin) note.textContent = report.ok ? "Saving replaces the project's current case." : 'Fix the errors before saving.';
  }, 120);
}

function sampleSection(d) {
  const seeded = d.sample;
  const body = [];
  if (!d.canAdmin) {
    body.push(h('p', { class: 'muted' }, `Only an administrator of ${d.project.key} can seed or reset the sample.`));
  } else if (!seeded) {
    body.push(
      h('p', {}, 'Creates 11 Jira issues in this project (9 evidence items, 1 claim, 1 closed bug labelled defeater), one link, and the 25-element AEB ODD-2 safety case. Dates count from today.'),
      h('button', { type: 'button', class: 'btn primary', disabled: !!state.busy, onclick: seed }, state.busy === 'seedSample' ? 'Seeding…' : 'Seed AEB safety case'),
    );
  } else {
    body.push(
      h('p', {}, `Seeded ${seeded.seededOn}: `, Object.entries(seeded.issues).map(([ref, key], i) => [i ? ', ' : '', h('code', {}, ref), ' ', h('button', { type: 'button', class: 'link mono', onclick: () => openIssue(key) }, key)])),
      h(
        'p',
        { class: 'muted' },
        'Try it: reopen ',
        h('code', {}, seeded.issues.Sn4),
        ' (HIL campaign R12) in Jira, or reopen ',
        h('code', {}, seeded.issues.D1),
        ' (the closed defeater bug), then Refresh.',
      ),
      state.confirmReset
        ? h(
            'div',
            { class: 'confirm' },
            h('span', {}, 'Delete the 11 sample issues and seed them again? Your own issues are not touched.'),
            h('button', { type: 'button', class: 'btn danger', onclick: () => act('resetSample', {}, (r) => `Reset: removed ${r.seeded.removed.issues} sample issues and seeded ${Object.keys(r.seeded.issues).length} new ones.`) }, state.busy === 'resetSample' ? 'Resetting…' : 'Delete and re-seed'),
            h('button', { type: 'button', class: 'btn', onclick: () => ((state.confirmReset = false), render()) }, 'Cancel'),
          )
        : h('button', { type: 'button', class: 'btn', disabled: !!state.busy, onclick: () => ((state.confirmReset = true), render()) }, 'Reset sample'),
    );
  }
  return h('section', { class: 'sample', 'aria-labelledby': 'sample-h' }, h('h2', { id: 'sample-h' }, 'Sample safety case', h('span', { class: 'muted' }, ' — AEB, ODD-2, synthetic data')), body);
}

function seed() {
  act('seedSample', {}, (r) => `Seeded ${r.seeded.newlyCreated.issues} issues. Reopen ${r.seeded.reopenKey} or ${r.seeded.defeaterKey} in Jira to watch the case respond.`);
}

function noticeBar() {
  if (!state.notice) return h('p', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  return h('p', { class: `notice ${state.notice.kind}`, role: state.notice.kind === 'error' ? 'alert' : 'status' }, state.notice.text);
}

function empty(d) {
  return h(
    'header',
    { class: 'verdict' },
    h(
      'div',
      { class: 'verdict-text' },
      h('h1', {}, `No safety case in ${d.project.key} yet`),
      h('p', { class: 'detail' }, d.canAdmin ? 'Seed the AEB sample to see a live GSN safety case on real Jira issues in one click, or import your own gsn2x YAML below.' : `Ask an administrator of ${d.project.key} to seed the AEB sample or import a gsn2x safety case.`),
    ),
  );
}

/* ------------------------------------------------------------------ render */

function render() {
  const d = state.data;
  const active = document.activeElement && document.activeElement.id;
  if (!d) {
    mount(root, h('main', { class: 'page' }, state.busy ? h('p', { class: 'loading', role: 'status' }, 'Reading the evidence from Jira…') : null, noticeBar(), !state.busy ? h('button', { type: 'button', class: 'btn', onclick: load }, 'Try again') : null));
    return;
  }
  const parts = d.hasCase ? [verdict(d), noticeBar(), sheet(d), jqlRow(d), attention(d), importPanel(d), sampleSection(d)] : [empty(d), noticeBar(), d.canAdmin ? sampleSection(d) : null, importPanel(d)];
  mount(root, h('main', { class: 'page' }, parts));
  const area = document.getElementById('draft');
  if (area) area.value = state.draft ?? '';
  if (active) document.getElementById(active)?.focus();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.selected) {
    state.selected = null;
    render();
  }
});

load();
