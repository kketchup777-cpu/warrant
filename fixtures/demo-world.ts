/**
 * The offline demo world: one FakeJira site with an AEB project, five people with different
 * permissions, a few pre-existing team issues, and (optionally) the AEB sample seeded through the
 * REAL `seedSample` code path. Events from simulated user edits are delivered to the REAL trigger
 * handlers, exactly as Forge would deliver them.
 */

import { handleIssueUpdated, handleLinkChanged } from '../src/forge/events';
import { APP_ACCOUNT, FakeWorld, type FakeEvent } from '../src/forge/fake-jira';
import { seedSample, type SeedResult } from '../src/forge/sample';
import type { WarrantDeps } from '../src/forge/service';
import { MemoryBackend, WarrantStore } from '../src/forge/store';

/** Fixed demo day inside the judging window. The sample is built relative to whatever day is passed. */
export const DEMO_TODAY = '2027-01-12';

export const PEOPLE: Record<string, { name: string; role: string }> = {
  'safety-lead': { name: 'Dana Reyes', role: 'Safety lead, administers AEB' },
  engineer: { name: 'J. Lin', role: 'Test engineer, edits AEB' },
  assessor: { name: 'M. Okafor', role: 'Independent assessor, edits AEB' },
  observer: { name: 'Sam Park', role: 'Observer, browse only' },
  outsider: { name: 'Alex Kim', role: 'Other team, cannot see AEB' },
};

export interface WarrantHarness {
  world: FakeWorld;
  store: WarrantStore;
  today: string;
  depsFor(accountId: string): WarrantDeps;
  appDeps: WarrantDeps;
  handled: Array<{ eventType: string; result: unknown }>;
  seeded: SeedResult | null;
}

export async function buildDemoWorld(opts: { today?: string; seed?: boolean } = {}): Promise<WarrantHarness> {
  const today = opts.today ?? DEMO_TODAY;
  const world = new FakeWorld(`${today}T08:00:00.000Z`);
  world.addProject('AEB', 'AEB Platform');
  world.addProject('FLEET', 'Fleet Operations');
  world.addViewer('safety-lead', PEOPLE['safety-lead'].name, { browse: ['AEB', 'FLEET'], edit: ['AEB', 'FLEET'], admin: ['AEB'] });
  world.addViewer('engineer', PEOPLE.engineer.name, { browse: ['AEB', 'FLEET'], edit: ['AEB', 'FLEET'] });
  world.addViewer('assessor', PEOPLE.assessor.name, { browse: ['AEB'], edit: ['AEB'] });
  world.addViewer('observer', PEOPLE.observer.name, { browse: ['AEB'] });
  world.addViewer('outsider', PEOPLE.outsider.name, { browse: ['FLEET'], edit: ['FLEET'] });

  // Unrelated team work, so the sample keys look like a real project's.
  world.createRaw('engineer', { projectKey: 'AEB', summary: 'Radar mount bracket revision C', status: 'Done' });
  world.createRaw('engineer', { projectKey: 'AEB', summary: 'Update camera calibration procedure', status: 'In Progress' });
  world.createRaw('safety-lead', { projectKey: 'AEB', summary: 'Plan SOTIF triggering-condition workshop' });

  const store = new WarrantStore(new MemoryBackend());
  const clock = () => world.now();
  const depsFor = (accountId: string): WarrantDeps => ({ userJira: world.as(accountId), appJira: world.as(APP_ACCOUNT), store, clock, today: () => today });
  const appDeps: WarrantDeps = { userJira: world.as(APP_ACCOUNT), appJira: world.as(APP_ACCOUNT), store, clock, today: () => today };
  const handled: WarrantHarness['handled'] = [];
  world.onEvent(async (e: FakeEvent) => {
    const result = e.eventType === 'avi:jira:updated:issue' ? await handleIssueUpdated(e, appDeps) : await handleLinkChanged(appDeps);
    handled.push({ eventType: e.eventType, result });
  });

  const harness: WarrantHarness = { world, store, today, depsFor, appDeps, handled, seeded: null };
  if (opts.seed !== false) harness.seeded = await seedSample(depsFor('safety-lead'), 'AEB', 'safety-lead');
  return harness;
}
