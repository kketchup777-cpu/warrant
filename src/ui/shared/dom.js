/**
 * A ten-line DOM builder. The UI is small enough that a framework would cost more bytes than it
 * saves, and plain nodes keep the bundle inspectable inside Forge's content policy.
 *
 *   h('p', { class: 'muted' }, 'text', child)
 *
 * Attributes starting with `on` become listeners; `null`/`false` children are skipped; strings are
 * always inserted as text, never as HTML, so Jira content cannot inject markup. The only HTML the UI
 * inserts is the SVG produced by Warrant's own renderer (src/core/render.ts escapes every string).
 */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Replace the contents of `root` with `children`. */
export function mount(root, ...children) {
  root.replaceChildren();
  append(root, children);
}

/** "1 claim" / "3 claims". */
export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Jan 12, 2027, 09:14" in the viewer's locale and time zone; "unknown" when absent. */
export function when(iso) {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** ok (holds), bad (broken) or quiet (undeveloped, context, unknown). Only broken states carry red. */
export function tone(state) {
  const s = String(state || '').toUpperCase();
  return s === 'SUPPORTED' ? 'ok' : s === 'UNDEVELOPED' || s === 'CONTEXT' || !s ? 'quiet' : 'bad';
}

/** The 8 px status dot that stands before a verdict, a row or a state word. */
export function dot(t) {
  return h('span', { class: `dot ${t || 'quiet'}`, 'aria-hidden': 'true' });
}

/** Sentence-case state word with its dot: "● Unsupported". Red text only when broken. */
export function stateWord(state) {
  const s = String(state || '').toUpperCase();
  const word = s ? s[0] + s.slice(1).toLowerCase() : 'Unknown';
  return h('span', { class: `state ${tone(s)}` }, dot(tone(s)), word);
}

/** "Sn4 → S2 → G3 → G1" as mono chips; the chips of a broken path are tinted red. */
export function chain(path, hot) {
  const out = [];
  path.forEach((id, i) => {
    if (i) out.push(h('span', { class: 'arrow', 'aria-hidden': 'true' }, ' → '));
    out.push(h('code', { class: hot ? 'chip hot' : 'chip' }, id));
  });
  return h('span', { class: 'chain', 'aria-label': path.join(' then ') }, out);
}

/**
 * Copies text with the async clipboard API, falling back to a selected textarea; Forge iframes may
 * deny clipboard-write, so the caller always gets a truthful result to report.
 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h('textarea', { 'aria-hidden': 'true', class: 'offscreen' });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
