/**
 * Rovo agent + MCP actions (all `actionVerb: GET`). The same four actions are exposed to the
 * `Safety Case Assessor` Rovo agent and to external MCP clients through `rovo:mcp`.
 *
 * Read-only towards Jira content: they never create, edit, transition or link issues. Reading a case
 * may refresh Warrant's own `warrant` issue property so JQL matches what the action reported.
 * `warrant-lint-gsn` touches neither Jira nor storage: it is a pure, deterministic function.
 *
 * `actionHandlers` take `(payload, deps)` so tests call exactly the code Forge runs.
 */

import { explainNode } from '../core/roles';
import { liveUserDeps } from './runtime';
import { ATTENTION_JQL, lintDraft, WarrantError, WarrantService, type WarrantDeps } from './service';

export interface ActionPayload {
  projectKey?: unknown;
  issueKey?: unknown;
  nodeId?: unknown;
  yaml?: unknown;
  context?: { jira?: { projectKey?: unknown; issueKey?: unknown } };
}

type ActionResult = Record<string, unknown> & { ok: boolean };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const OVERLAY_NOTE = 'Evidence-state overlay from live Jira data under conservative AND propagation. It is not a safety verdict and does not replace an independent assessor.';

async function guard(fn: () => Promise<ActionResult> | ActionResult): Promise<ActionResult> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof WarrantError) return { ok: false, error: { code: error.code, message: error.message } };
    console.error(JSON.stringify({ at: 'action', error: (error as Error).message }));
    return { ok: false, error: { code: 'INTERNAL', message: 'Warrant could not complete this request; nothing was changed.' } };
  }
}

async function projectFor(svc: WarrantService, p: ActionPayload): Promise<string> {
  return svc.resolveProject(str(p.projectKey), str(p.context?.jira?.projectKey), str(p.issueKey) ?? str(p.context?.jira?.issueKey));
}

export const actionHandlers = {
  async caseStatus(payload: ActionPayload, deps: WarrantDeps): Promise<ActionResult> {
    return guard(async () => {
      const svc = new WarrantService(deps);
      const projectKey = await projectFor(svc, payload ?? {});
      const b = await svc.caseBundleForUser(projectKey);
      const r = b.result;
      const needsAttention = b.doc.nodes
        .filter((n) => r.nodes[n.id] && ['STALE', 'UNSUPPORTED', 'DEFEATED'].includes(r.nodes[n.id].state) && (n.type === 'Solution' || r.nodes[n.id].state === 'DEFEATED'))
        .map((n) => ({ node: n.id, type: n.type, issue: n.issue ?? null, state: r.nodes[n.id].state, reason: r.nodes[n.id].reason }));
      return {
        ok: true,
        projectKey,
        title: b.stored.title,
        topClaim: { id: r.root, text: b.doc.byId[r.root].text, state: r.rootState },
        headline: r.verdict.headline,
        detail: r.verdict.detail,
        weakestLink: r.path,
        cause: r.cause ?? null,
        evidence: { supported: r.evidenceSupported, total: r.evidenceTotal },
        openDefeaters: r.openDefeaters,
        undeveloped: b.doc.nodes.filter((n) => n.undeveloped).map((n) => n.id),
        needsAttention,
        notVisibleToYou: b.missing,
        jql: ATTENTION_JQL,
        note: OVERLAY_NOTE,
      };
    });
  },

  async claimPaths(payload: ActionPayload, deps: WarrantDeps, accountId = 'rovo'): Promise<ActionResult> {
    return guard(async () => {
      const issueKey = (str(payload?.issueKey) ?? str(payload?.context?.jira?.issueKey))?.toUpperCase();
      if (!issueKey) throw new WarrantError('NEED_ISSUE', 'Pass issueKey, for example AEB-14.');
      const view = await new WarrantService(deps).panelView(issueKey, accountId);
      return {
        ok: true,
        issueKey,
        summary: view.issue.summary,
        status: view.issue.status,
        isDefeater: view.issue.isDefeater,
        roles: view.roles.map((r) => ({
          projectKey: r.projectKey,
          kind: r.kind,
          node: r.node,
          nodeType: r.nodeType,
          nodeText: r.nodeText,
          state: r.state,
          sentence: r.sentence,
          path: r.path,
          reason: r.reason,
          ...(r.independence?.required ? { independence: { level: r.independence.level, ok: r.independence.ok, reason: r.independence.reason } } : {}),
          defeatedBy: r.defeatedBy,
        })),
        cases: view.cases,
        message: view.roles.length ? undefined : `${issueKey} is not bound to any element of a Warrant safety case and defeats none.`,
        note: OVERLAY_NOTE,
      };
    });
  },

  async explainNode(payload: ActionPayload, deps: WarrantDeps): Promise<ActionResult> {
    return guard(async () => {
      const nodeId = str(payload?.nodeId);
      if (!nodeId) throw new WarrantError('NEED_NODE', 'Pass nodeId, for example G3 or Sn4.');
      const svc = new WarrantService(deps);
      const projectKey = await projectFor(svc, payload ?? {});
      const b = await svc.caseBundleForUser(projectKey);
      const e = explainNode(b.doc, b.result, b.issues, b.cfg, nodeId);
      if (!e) throw new WarrantError('UNKNOWN_NODE', `${nodeId} is not an element of the ${projectKey} safety case. Elements: ${b.doc.nodes.map((n) => n.id).join(', ')}.`);
      return { ok: true, projectKey, ...e, note: OVERLAY_NOTE };
    });
  },

  async lintGsn(payload: ActionPayload): Promise<ActionResult> {
    const yaml = typeof payload?.yaml === 'string' ? payload.yaml : '';
    const r = lintDraft(yaml);
    const rules = [...new Set(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.rule))];
    return {
      ok: r.ok,
      errors: r.errors,
      warnings: r.warnings,
      elements: r.elements,
      violations: r.diagnostics,
      summary: r.ok ? `Well-formed: ${r.elements} elements, 0 errors, ${r.warnings} warning(s).` : `${r.errors} error(s): ${rules.join(', ')}.`,
      nextStep: r.ok
        ? 'The draft is well-formed. A project administrator can paste it into the Import gsn2x YAML panel on the Warrant project page.'
        : 'Apply each violation\'s hint, then call warrant-lint-gsn again with the complete document until errors is 0.',
    };
  },
};

// ---- Forge entry points (manifest `function` handlers) ----
interface ForgeActionEvent extends ActionPayload {
  context?: ActionPayload['context'] & { accountId?: string };
}

export const caseStatus = (event: ForgeActionEvent) => actionHandlers.caseStatus(event ?? {}, liveUserDeps());
export const claimPaths = (event: ForgeActionEvent) => actionHandlers.claimPaths(event ?? {}, liveUserDeps(), String(event?.context?.accountId ?? 'rovo'));
export const explainNodeAction = (event: ForgeActionEvent) => actionHandlers.explainNode(event ?? {}, liveUserDeps());
export const lintGsnAction = (event: ForgeActionEvent) => actionHandlers.lintGsn(event ?? {});
