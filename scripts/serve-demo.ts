/**
 * Offline review server (zero dependencies, loopback only).
 *
 *   GET  /, /<file>          demo/ (built by `node scripts/build-ui.mjs --demo`); `/` is the review console
 *   POST /__resolver/<name>  { payload, context: { issueKey?, projectKey?, accountId } }
 *                            → the REAL resolver handler over FakeJira + MemoryBackend
 *   GET  /__demo/state       world summary for the console (issues, statuses, JQL hits)
 *   POST /__demo/<op>        a simulated Jira edit made THROUGH FakeJira, so Jira-shaped events fire into
 *                            the real trigger handlers (transition, editDescription, link, unlink,
 *                            dropNextEvent, unseed, reset)
 *
 * Demo day: $DEMO_TODAY or 2027-01-12. Nothing here leaves 127.0.0.1.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';

import { buildDemoWorld, DEMO_TODAY, PEOPLE, type WarrantHarness } from '../fixtures/demo-world';
import { STATUSES } from '../src/forge/fake-jira';
import { handlers, type ResolverContext, type ResolverName } from '../src/forge/resolvers';

const repoRoot = join(import.meta.dirname, '..');
const demoDir = join(repoRoot, 'demo');
const port = Number(process.env.PORT ?? 4527);
const today = process.env.DEMO_TODAY ?? DEMO_TODAY;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

let harness: WarrantHarness = await buildDemoWorld({ today });

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  const parsed = JSON.parse(text) as unknown;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function forgeContext(raw: unknown): ResolverContext {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const issueKey = str(c.issueKey);
  const projectKey = str(c.projectKey);
  return { accountId: str(c.accountId) || undefined, extension: { ...(issueKey ? { issue: { key: issueKey } } : {}), ...(projectKey ? { project: { key: projectKey } } : {}) } };
}

function worldState() {
  const w = harness.world;
  const sample = harness.seeded?.issues ?? {};
  const refByKey = Object.fromEntries(Object.entries(sample).map(([ref, key]) => [key, ref]));
  return {
    today,
    viewers: Object.entries(PEOPLE).map(([id, p]) => ({ id, label: `${p.name} (${p.role})` })),
    issues: [...w.issues.values()]
      .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
      .map((i) => ({ key: i.key, ref: refByKey[i.key] ?? null, summary: i.summary, status: i.status, labels: i.labels, property: i.properties.warrant ?? null })),
    statuses: Object.keys(STATUSES),
    jql: w.searchByPropertyState(['UNSUPPORTED', 'STALE', 'DEFEATED']),
  };
}

function describeEvents(before: number, droppedBefore: number): string {
  const parts: string[] = [];
  if (harness.world.dropped.length > droppedBefore) parts.push('the event was dropped (simulated lost delivery); Refresh the map to watch it recompute and repair the index');
  for (const h of harness.handled.slice(before)) parts.push(`${h.eventType} → ${JSON.stringify(h.result)}`);
  return parts.join('; ') || 'no event fired';
}

const OPS: Record<string, (b: Record<string, unknown>) => Promise<string>> = {
  async transition(b) {
    const who = str(b.viewer) || 'engineer';
    await harness.world.userTransition(who, str(b.key), str(b.status));
    return `${who} moved ${str(b.key)} to ${str(b.status)}`;
  },
  async editDescription(b) {
    const who = str(b.viewer) || 'engineer';
    await harness.world.userEditDescription(who, str(b.key), `Revised ${harness.world.now()}`);
    return `${who} edited the description of ${str(b.key)}`;
  },
  async link(b) {
    await harness.world.userLink(str(b.viewer) || 'engineer', str(b.from), str(b.to));
    return `linked ${str(b.from)} to ${str(b.to)}`;
  },
  async unlink(b) {
    await harness.world.userUnlink(str(b.viewer) || 'engineer', str(b.from), str(b.to));
    return `unlinked ${str(b.from)} from ${str(b.to)}`;
  },
  async dropNextEvent() {
    harness.world.dropNextEvents(1);
    return 'The next Jira event will be lost';
  },
  async unseed() {
    harness = await buildDemoWorld({ today, seed: false });
    return 'Demo world reset without the sample (empty state)';
  },
  async reset() {
    harness = await buildDemoWorld({ today });
    return 'Demo world reset and the AEB sample seeded again';
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  try {
    if (url.pathname.startsWith('/__resolver/')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } });
      const name = decodeURIComponent(url.pathname.slice('/__resolver/'.length));
      if (!Object.hasOwn(handlers, name)) return send(res, 404, { ok: false, error: { code: 'UNKNOWN_RESOLVER', message: `No resolver ${name}.` } });
      const body = await readJson(req);
      const context = forgeContext(body.context);
      return send(res, 200, await handlers[name as ResolverName](body.payload ?? {}, context, harness.depsFor(context.accountId ?? '')));
    }
    if (url.pathname === '/__demo/state') return send(res, 200, worldState());
    if (url.pathname.startsWith('/__demo/')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: { message: 'POST only' } });
      const op = url.pathname.slice('/__demo/'.length);
      if (!Object.hasOwn(OPS, op)) return send(res, 404, { ok: false, error: { message: `Unknown demo op ${op}.` } });
      const body = await readJson(req);
      const before = harness.handled.length;
      const droppedBefore = harness.world.dropped.length;
      const what = await OPS[op](body);
      return send(res, 200, { ok: true, message: op === 'reset' || op === 'unseed' || op === 'dropNextEvent' ? what : `${what}. Events: ${describeEvents(before, droppedBefore)}.` });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: { message: 'GET only' } });
    const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const path = normalize(join(demoDir, requested));
    if (path !== demoDir && !path.startsWith(demoDir + sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    const body = readFileSync(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR') {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
      return;
    }
    send(res, url.pathname.startsWith('/__') ? 400 : 500, { ok: false, error: { code: 'DEMO_ERROR', message: (error as Error).message } });
  }
});

if (!existsSync(join(demoDir, 'index.html'))) console.warn('demo/ is not built yet: run `node scripts/build-ui.mjs --demo` (npm run serve:demo does this).');

server.listen(port, '127.0.0.1', () => {
  const s = harness.seeded;
  console.log(`Warrant offline demo: http://127.0.0.1:${port}/  (demo day ${today})`);
  console.log(`  map.html?project=AEB&viewer=safety-lead   panel.html?issue=${s?.reopenKey}&viewer=engineer`);
});
