/**
 * Transport. Deployed: `@forge/bridge` (bundled in by scripts/build-ui.mjs). Offline demo: the same
 * import is aliased to review/demo-bridge.js, which posts to the local review server.
 * Every resolver answers `{ ok: true, data }` or `{ ok: false, error: { code, message, details? } }`.
 */
import { invoke, router } from '@forge/bridge';

export class WarrantUiError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.code = code;
    this.details = details;
  }
}

export async function call(name, payload = {}) {
  let res;
  try {
    res = await invoke(name, payload);
  } catch {
    throw new WarrantUiError('TRANSPORT', 'Warrant could not reach its Forge function. Reload the page to try again.');
  }
  if (res && res.ok === true) return res.data;
  const err = (res && res.error) || {};
  throw new WarrantUiError(err.code || 'UNKNOWN', err.message || 'Warrant returned an unexpected response.', err.details);
}

/** Opens Jira issue search with a JQL query in a new tab. */
export function openSearch(jql) {
  const url = `/issues/?jql=${encodeURIComponent(jql)}`;
  try {
    return router.open(url);
  } catch {
    return undefined;
  }
}

/** Opens an issue by key in a new tab. */
export function openIssue(key) {
  try {
    return router.open(`/browse/${encodeURIComponent(key)}`);
  } catch {
    return undefined;
  }
}
