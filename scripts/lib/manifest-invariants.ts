/**
 * Warrant manifest invariants as a pure check over the manifest text. Used by
 * scripts/check-manifest.ts and tests/forge.manifest.test.ts.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

type Obj = Record<string, unknown>;

export const REQUIRED_SCOPES = ['read:jira-work', 'write:jira-work', 'storage:app'];
export const MCP_TOOLS = ['warrant-case-status', 'warrant-claim-paths', 'warrant-explain-node', 'warrant-lint-gsn'];
export const ENTITY_PROPERTY = [
  {
    key: 'warrant-index',
    entityType: 'issue',
    propertyKey: 'warrant',
    values: [
      { path: 'state', type: 'string' },
      { path: 'topClaim', type: 'string' },
      { path: 'pathDepth', type: 'number' },
    ],
  },
];
const EVENTS = ['avi:jira:updated:issue', 'avi:jira:created:issuelink'];
const KNOWN_APP_IDS_OF_OTHER_ENTRIES = ['15aa8bb1', 'b5b0b93d', 'c41adbfd'];

const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

export async function manifestFindings(text: string, repoRoot?: string): Promise<string[]> {
  const findings: string[] = [];
  const m = (parse(text) ?? {}) as Obj;
  const app = (m.app ?? {}) as Obj;
  const modules = (m.modules ?? {}) as Obj;
  const permissions = (m.permissions ?? {}) as Obj;

  const id = String(app.id ?? '');
  if (!/^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/.test(id)) findings.push('app.id must be an ari:cloud:ecosystem::app/<uuid>');
  for (const other of KNOWN_APP_IDS_OF_OTHER_ENTRIES) if (id.includes(other)) findings.push(`app.id reuses another entry's app (${other}…)`);
  if ((app.runtime as Obj | undefined)?.name !== 'nodejs24.x') findings.push('app.runtime.name must be nodejs24.x');
  if (m.remotes !== undefined) findings.push('remotes are not allowed');
  if (permissions.external !== undefined) findings.push('permissions.external is not allowed');
  if (permissions.content !== undefined) findings.push('permissions.content (CSP relaxation) is not allowed');

  const scopes = Array.isArray(permissions.scopes) ? (permissions.scopes as string[]) : [];
  if (scopes.length !== REQUIRED_SCOPES.length || REQUIRED_SCOPES.some((s) => !scopes.includes(s))) {
    findings.push(`scopes must be exactly ${REQUIRED_SCOPES.join(', ')} (got ${scopes.join(', ') || 'none'})`);
  }
  if (scopes.some((s) => /confluence|manage:|admin/i.test(s))) findings.push('no Confluence, manage or admin scope is allowed');
  for (const k of Object.keys(modules)) if (k.startsWith('confluence:')) findings.push(`Confluence module ${k} is not allowed (pure Jira app)`);

  const triggers = arr(modules.trigger);
  for (const event of EVENTS) {
    const t = triggers.find((x) => Array.isArray(x.events) && (x.events as string[]).includes(event));
    if (!t) findings.push(`no trigger subscribes to ${event}`);
  }
  if (JSON.stringify(modules['jira:entityProperty']) !== JSON.stringify(ENTITY_PROPERTY)) findings.push('jira:entityProperty must be exactly the warrant-index fragment (state, topClaim, pathDepth)');
  const sched = arr(modules.scheduledTrigger);
  if (!sched.some((s) => s.key === 'warrant-sweep' && s.interval === 'hour' && typeof s.function === 'string')) findings.push('the hourly warrant-sweep scheduledTrigger is required');

  const functions = arr(modules.function);
  const functionKeys = new Set(functions.map((f) => String(f.key)));
  for (const f of functions) if (String(f.key).length > 23) findings.push(`function key ${f.key} exceeds 23 characters`);
  const refs: Array<[string, unknown]> = [];
  for (const t of triggers) refs.push([`trigger ${t.key}`, t.function]);
  for (const s of sched) refs.push([`scheduledTrigger ${s.key}`, s.function]);
  for (const a of arr(modules.action)) refs.push([`action ${a.key}`, a.function]);
  for (const [kind, key] of [['jira:issuePanel', 'warrant-panel'], ['jira:projectPage', 'warrant-map']]) {
    const list = arr(modules[kind]);
    if (!list.some((u) => u.key === key)) findings.push(`${kind} ${key} missing`);
    for (const u of list) refs.push([`${kind} ${u.key}`, (u.resolver as Obj | undefined)?.function]);
  }
  for (const [where, fn] of refs) if (typeof fn !== 'string' || !functionKeys.has(fn)) findings.push(`${where} references unknown function ${String(fn)}`);

  const actions = arr(modules.action);
  const actionKeys = new Set(actions.map((a) => String(a.key)));
  for (const a of actions) if (a.actionVerb !== 'GET') findings.push(`action ${a.key} must be actionVerb GET`);
  for (const key of MCP_TOOLS) if (!actionKeys.has(key)) findings.push(`action ${key} missing`);
  const mcp = arr(modules['rovo:mcp']);
  if (mcp.length !== 1) findings.push('exactly one rovo:mcp module is required');
  else if (JSON.stringify(mcp[0].tools) !== JSON.stringify(MCP_TOOLS)) findings.push(`rovo:mcp tools must be ${MCP_TOOLS.join(', ')}`);
  const agents = arr(modules['rovo:agent']);
  if (agents.length !== 1) findings.push('exactly one rovo:agent (Safety Case Assessor) is required');
  for (const agent of agents) {
    if (agent.name !== 'Safety Case Assessor') findings.push('the rovo:agent must be named Safety Case Assessor');
    if (JSON.stringify(agent.actions) !== JSON.stringify(MCP_TOOLS)) findings.push('the agent must share exactly the four MCP actions');
  }

  const resources = arr(m.resources);
  for (const [key, path] of [['map', 'build/map'], ['panel', 'build/panel'], ['prompts', 'prompts']]) {
    if (!resources.some((r) => r.key === key && r.path === path)) findings.push(`resource ${key} → ${path} missing`);
  }

  if (repoRoot) {
    for (const agent of agents) {
      const match = /^resource:prompts;(.+)$/.exec(String(agent.prompt ?? ''));
      if (!match) findings.push('agent prompt must be resource:prompts;<file>');
      else if (!existsSync(join(repoRoot, 'prompts', match[1]))) findings.push(`agent prompt file prompts/${match[1]} missing`);
    }
    for (const f of functions) {
      const handler = String(f.handler ?? '');
      const dot = handler.lastIndexOf('.');
      if (dot <= 0 || handler.startsWith('src/')) {
        findings.push(`function ${f.key} handler ${handler} must be <path relative to src>.<export>`);
        continue;
      }
      const file = join(repoRoot, 'src', `${handler.slice(0, dot)}.ts`);
      if (!existsSync(file)) {
        findings.push(`function ${f.key}: ${file} does not exist`);
        continue;
      }
      const mod = (await import(pathToFileURL(file).href)) as Obj;
      const exported = mod[handler.slice(dot + 1)];
      if (typeof exported !== 'function' && !(exported && typeof exported === 'object')) findings.push(`function ${f.key}: ${handler} is not an exported handler`);
    }
  }
  return findings;
}
