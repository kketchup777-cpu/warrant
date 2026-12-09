/**
 * Warrant issue panel (`jira:issuePanel` warrant-panel).
 *
 * Order: the role sentence ("Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1") with a state
 * lozenge, then ASIL D reviewer independence, active defeaters, and the review baseline with the one
 * action this panel offers: Mark reviewed baseline (requires Edit issues on this issue).
 */
import { call, openIssue, openSearch } from './shared/api';
import { chain, h, lozenge, mount, when } from './shared/dom';

const root = document.getElementById('root');
const state = { data: null, busy: false, notice: null };

async function load() {
  state.busy = true;
  render();
  try {
    state.data = await call('getPanel');
    state.notice = null;
  } catch (error) {
    state.data = null;
    state.notice = { kind: 'error', text: error.message };
  } finally {
    state.busy = false;
    render();
  }
}

async function markReviewed() {
  state.busy = true;
  render();
  try {
    state.data = await call('markReviewed');
    state.notice = { kind: 'ok', text: 'Review baseline recorded for the current version of this evidence.' };
  } catch (error) {
    state.notice = { kind: 'error', text: error.message };
  } finally {
    state.busy = false;
    render();
  }
}

function roleBlock(r) {
  const hot = r.state !== 'SUPPORTED' && r.state !== 'UNDEVELOPED';
  const verb = r.sentence.split(':')[0];
  return h(
    'section',
    { class: `role ${hot ? 'hot' : ''}` },
    h('p', { class: 'role-sentence' }, lozenge(r.state), ' ', h('strong', {}, verb), r.path.length > 1 ? ':' : ''),
    r.path.length > 1 ? h('p', { class: 'role-path' }, chain(r.path, hot)) : null,
    h('p', { class: 'role-node' }, h('code', {}, r.node), ` ${r.nodeType}: ${r.nodeText}`),
    h('p', { class: 'muted' }, r.reason[0].toUpperCase() + r.reason.slice(1), '.'),
    r.defeatedBy.length && r.kind === 'bound'
      ? h('p', { class: 'bad' }, 'Defeated by ', r.defeatedBy.map((k, i) => [i ? ', ' : '', h('button', { type: 'button', class: 'link mono bad', onclick: () => openIssue(k) }, k)]))
      : null,
  );
}

function independenceBlock(ind) {
  if (!ind) return null;
  return h(
    'section',
    { class: 'facts' },
    h('h2', {}, `ASIL D independence (${ind.level})`),
    h('p', { class: ind.ok ? '' : 'bad' }, ind.ok ? '✓ The reviewer is an account other than the evidence author.' : `${ind.reason[0].toUpperCase()}${ind.reason.slice(1)}.`),
  );
}

function reviewBlock(d) {
  const bound = d.roles.some((r) => r.kind === 'bound' && r.nodeType === 'Solution');
  if (!bound) return null;
  const rv = d.review;
  return h(
    'section',
    { class: 'facts' },
    h('h2', {}, 'Review baseline'),
    h(
      'dl',
      {},
      h('dt', {}, 'Last change'),
      h('dd', { class: 'num' }, when(d.issue.lastTrackedChange)),
      h('dt', {}, 'Reviewed version'),
      h('dd', { class: 'num' }, d.baseline ? when(d.baseline) : 'none'),
      h('dt', {}, 'Reviewed by'),
      h('dd', { class: rv && rv.reviewerIsAuthor ? 'bad' : '' }, rv ? `${rv.reviewer}, ${when(rv.reviewedAt)}` : 'nobody yet'),
      d.issue.authorName ? [h('dt', {}, 'Evidence author'), h('dd', {}, d.issue.authorName)] : null,
    ),
    d.stale ? h('p', { class: 'bad' }, 'Changed after its review baseline: the claims above treat it as STALE.') : null,
    d.canMarkReviewed
      ? [h('button', { type: 'button', class: 'btn primary', disabled: state.busy, onclick: markReviewed }, state.busy ? 'Recording…' : 'Mark reviewed baseline'), h('p', { class: 'muted small' }, d.markReviewedReason)]
      : h('p', { class: 'small' }, d.markReviewedReason),
  );
}

function render() {
  const d = state.data;
  const notice = state.notice ? h('p', { class: `notice ${state.notice.kind}`, role: state.notice.kind === 'error' ? 'alert' : 'status' }, state.notice.text) : null;
  if (!d) {
    mount(root, h('main', { class: 'panel' }, state.busy ? h('p', { class: 'loading', role: 'status' }, 'Checking this issue against the safety case…') : null, notice, !state.busy ? h('button', { type: 'button', class: 'btn', onclick: load }, 'Try again') : null));
    return;
  }
  if (!d.roles.length) {
    mount(
      root,
      h(
        'main',
        { class: 'panel' },
        h('p', { class: 'role-sentence' }, h('strong', {}, `${d.issue.key} is not part of a Warrant safety case.`)),
        h('p', { class: 'muted' }, 'Bind it as evidence with "issue: ', d.issue.key, '" under a Solution in the gsn2x YAML, or label an open bug "defeater" and link it to a claim\'s issue to challenge that claim.'),
        notice,
      ),
    );
    return;
  }
  const c = d.cases[0];
  mount(
    root,
    h(
      'main',
      { class: 'panel' },
      d.roles.map(roleBlock),
      independenceBlock(d.independence),
      reviewBlock(d),
      notice,
      c
        ? h(
            'p',
            { class: 'case-line muted small' },
            `${c.title} (${c.projectKey}): top claim ${c.root} is `,
            h('span', { class: c.rootState === 'SUPPORTED' || c.rootState === 'UNDEVELOPED' ? '' : 'bad' }, c.rootState),
            '. ',
            h('button', { type: 'button', class: 'link', onclick: () => openSearch(d.jql) }, 'Find all evidence that needs attention'),
          )
        : null,
      h('button', { type: 'button', class: 'btn small', onclick: load, disabled: state.busy }, 'Refresh'),
    ),
  );
}

load();
