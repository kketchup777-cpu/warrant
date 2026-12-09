// Offline review console: drives the in-memory Jira and reloads the two real UI frames.
const $ = (id) => document.getElementById(id);
const log = (text) => {
  const li = document.createElement('li');
  li.textContent = text;
  $('log').prepend(li);
};
let state = null;

async function post(op, body = {}) {
  const res = await fetch(`/__demo/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  log(json.message || (json.error && json.error.message) || op);
  await refresh(true);
}

function frames() {
  const viewer = $('viewer').value;
  const mapW = Number($('width').value);
  // Jira's sidebar and page padding take about 240 px of a 1440 px window.
  $('map-frame').width = String(mapW === 1440 ? 1200 : mapW === 1280 ? 1040 : 800);
  $('map-frame').src = `map.html?project=AEB&viewer=${viewer}`;
  $('panel-frame').src = `panel.html?issue=${$('issue').value}&viewer=${viewer}`;
}

function button(label, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn small';
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

async function refresh(reloadFrames) {
  state = await (await fetch('/__demo/state')).json();
  if (!$('viewer').options.length) {
    for (const v of state.viewers) $('viewer').add(new Option(v.label, v.id));
  }
  const keep = $('issue').value;
  $('issue').replaceChildren(...state.issues.map((i) => new Option(`${i.key}${i.ref ? ` (${i.ref})` : ''} ${i.summary}`, i.key)));
  const sn4 = state.issues.find((i) => i.ref === 'Sn4');
  $('issue').value = keep && state.issues.some((i) => i.key === keep) ? keep : sn4 ? sn4.key : state.issues[0].key;
  $('jql').textContent = state.jql.length ? state.jql.join(', ') : 'no issues';
  const edits = $('edits');
  edits.replaceChildren();
  for (const i of state.issues.filter((x) => x.ref)) {
    const row = document.createElement('div');
    row.className = 'edit-row';
    const what = document.createElement('span');
    what.className = 'what';
    what.textContent = `${i.key} ${i.ref} · ${i.summary} · ${i.status}`;
    row.append(what);
    for (const s of state.statuses.filter((s) => s !== i.status)) row.append(button(s, () => post('transition', { key: i.key, status: s, viewer: 'engineer' })));
    if (i.ref !== 'D1' && i.ref !== 'G4') row.append(button('Edit description', () => post('editDescription', { key: i.key, viewer: 'engineer' })));
    edits.append(row);
  }
  if (reloadFrames) frames();
}

$('viewer').addEventListener('change', frames);
$('width').addEventListener('change', frames);
$('issue').addEventListener('change', frames);
$('drop').addEventListener('click', () => post('dropNextEvent'));
$('reset').addEventListener('click', () => post('reset'));
window.addEventListener('message', (e) => e.data && e.data.warrant === 'navigate' && log(`(would open in Jira) ${e.data.url}`));
await refresh(false);
frames();
