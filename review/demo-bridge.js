/**
 * Offline review shim for `@forge/bridge`, used ONLY by the demo build (scripts/build-ui.mjs aliases
 * the import to this file for demo/). It posts to the local review server (scripts/serve-demo.ts) on
 * the same origin, which runs the real resolvers over an in-memory Jira. build/ never contains it.
 *
 *   map.html?project=AEB&viewer=safety-lead     panel.html?issue=AEB-8&viewer=engineer     (&delay=3000)
 */
const params = new URLSearchParams(window.location.search);

function context() {
  return { issueKey: params.get('issue') || undefined, projectKey: params.get('project') || undefined, accountId: params.get('viewer') || 'safety-lead' };
}

export async function invoke(name, payload = {}) {
  // ?delay=ms holds the first answer back so the loading state can be reviewed.
  const delay = Number(params.get('delay') || 0);
  if (delay > 0 && !invoke.waited) {
    invoke.waited = true;
    await new Promise((r) => setTimeout(r, delay));
  }
  const res = await fetch(`/__resolver/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload, context: context() }),
  });
  return res.json();
}

export const view = {
  async getContext() {
    const c = context();
    return { accountId: c.accountId, extension: { issue: c.issueKey ? { key: c.issueKey } : undefined, project: c.projectKey ? { key: c.projectKey } : undefined } };
  },
  /** Jira injects its --ds-* theme tokens here; offline there are none, so warrant.css uses its light fallbacks. */
  theme: {
    async enable() {},
  },
};

/** In the review console, navigation is reported to the parent page instead of leaving it. */
export const router = {
  navigate(url) {
    window.parent.postMessage({ warrant: 'navigate', url }, '*');
  },
  open(url) {
    window.parent.postMessage({ warrant: 'navigate', url }, '*');
  },
};
