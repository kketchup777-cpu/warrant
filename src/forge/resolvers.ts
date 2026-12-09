/**
 * UI resolvers (`@forge/resolver`) for the project page (`warrant-map`) and the issue panel
 * (`warrant-panel`).
 *
 * Contract: every resolver returns `{ ok: true, data } | { ok: false, error: { code, message, details? } }`.
 * Identity and location come ONLY from the Forge context: the account from `context.accountId`, the
 * issue from `context.extension.issue.key`, the project from `context.extension.project.key`. Anything
 * the payload claims about who or where is ignored.
 *
 * `handlers` is a plain map the demo server and tests call with `(payload, context, deps)`, so the
 * offline harness exercises exactly the code Forge runs.
 */

import ResolverImport from '@forge/resolver';

import { liveUserDeps } from './runtime';
import { resetSample, seedSample } from './sample';
import { WarrantError, WarrantService, type WarrantDeps } from './service';

export interface ResolverContext {
  accountId?: string;
  extension?: {
    issue?: { key?: string; id?: string };
    project?: { key?: string; id?: string };
  };
}

export type ResolverResult<T = unknown> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; details?: unknown } };
export type Handler = (payload: unknown, context: ResolverContext, deps: WarrantDeps) => Promise<ResolverResult>;

function fail(code: string, message: string, details?: unknown): ResolverResult<never> {
  return { ok: false, error: { code, message, ...(details !== undefined ? { details } : {}) } };
}

function issueKeyOf(context: ResolverContext): string | null {
  const key = context?.extension?.issue?.key;
  return typeof key === 'string' && /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(key.trim()) ? key.trim().toUpperCase() : null;
}

function projectKeyOf(context: ResolverContext): string | null {
  const key = context?.extension?.project?.key;
  return typeof key === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(key.trim()) ? key.trim().toUpperCase() : null;
}

function accountOf(context: ResolverContext): string | null {
  const id = context?.accountId;
  return typeof id === 'string' && id.trim() ? id : null;
}

function asObject(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
}

async function run<T>(fn: () => Promise<T> | T): Promise<ResolverResult> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    if (error instanceof WarrantError) return fail(error.code, error.message, error.details);
    console.error(JSON.stringify({ at: 'resolver', error: (error as Error).message }));
    return fail('INTERNAL', 'Warrant could not complete this request. Nothing was changed by the failure; try again.');
  }
}

function withProject(fn: (deps: WarrantDeps, projectKey: string, accountId: string, payload: Record<string, unknown>) => Promise<unknown> | unknown): Handler {
  return async (payload, context, deps) => {
    const accountId = accountOf(context);
    if (!accountId) return fail('NOT_SIGNED_IN', 'Warrant needs a signed-in Jira user.');
    const projectKey = projectKeyOf(context);
    if (!projectKey) return fail('NO_PROJECT', 'This view did not supply a project.');
    return run(() => fn(deps, projectKey, accountId, asObject(payload)));
  };
}

function withIssue(fn: (svc: WarrantService, issueKey: string, accountId: string, payload: Record<string, unknown>) => Promise<unknown>): Handler {
  return async (payload, context, deps) => {
    const accountId = accountOf(context);
    if (!accountId) return fail('NOT_SIGNED_IN', 'Warrant needs a signed-in Jira user.');
    const issueKey = issueKeyOf(context);
    if (!issueKey) return fail('NO_ISSUE', 'This view did not supply an issue.');
    return run(() => fn(new WarrantService(deps), issueKey, accountId, asObject(payload)));
  };
}

export const handlers = {
  getMap: withProject((deps, projectKey, accountId) => new WarrantService(deps).mapView(projectKey, accountId)),
  lintDraft: withProject((deps, _projectKey, _accountId, p) => new WarrantService(deps).lint(p.yaml)),
  importCase: withProject((deps, projectKey, accountId, p) => new WarrantService(deps).importCase(projectKey, accountId, p.yaml, p.title)),
  seedSample: withProject(async (deps, projectKey, accountId) => {
    const seeded = await seedSample(deps, projectKey, accountId);
    return { seeded, map: await new WarrantService(deps).mapView(projectKey, accountId) };
  }),
  resetSample: withProject(async (deps, projectKey, accountId) => {
    const seeded = await resetSample(deps, projectKey, accountId);
    return { seeded, map: await new WarrantService(deps).mapView(projectKey, accountId) };
  }),
  getPanel: withIssue((svc, issueKey, accountId) => svc.panelView(issueKey, accountId)),
  markReviewed: withIssue((svc, issueKey, accountId) => svc.markReviewed(issueKey, accountId)),
} satisfies Record<string, Handler>;

export type ResolverName = keyof typeof handlers;

// `@forge/resolver` ships CommonJS; the constructor is either the default export or its `default`.
const ResolverCtor = ((ResolverImport as unknown as { default?: unknown }).default ?? ResolverImport) as new () => {
  define(key: string, fn: (args: { payload: unknown; context: unknown }) => unknown): void;
  getDefinitions(): unknown;
};

const resolver = new ResolverCtor();
for (const [name, fn] of Object.entries(handlers) as Array<[ResolverName, Handler]>) {
  resolver.define(name, ({ payload, context }) => fn(payload, (context ?? {}) as ResolverContext, liveUserDeps()));
}

/** Manifest: `handler: forge/resolvers.handler`. */
export const handler = resolver.getDefinitions();
