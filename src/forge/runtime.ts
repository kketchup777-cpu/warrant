/**
 * Live dependencies inside Forge. Tests and the offline demo build `WarrantDeps` from FakeJira +
 * MemoryBackend instead and never call these.
 */

import { kvs, WhereConditions } from '@forge/kvs';

import { createForgeJira } from './forge-jira';
import type { WarrantDeps } from './service';
import { KvsBackend, WarrantStore, type KvsLike } from './store';

function store(): WarrantStore {
  return new WarrantStore(new KvsBackend(kvs as unknown as KvsLike, (prefix: string) => WhereConditions.beginsWith(prefix)));
}

const clock = (): string => new Date().toISOString();
const today = (): string => new Date().toISOString().slice(0, 10);

/** UI resolvers and Rovo/MCP actions: reads bounded by the invoking user's Jira permissions. */
export function liveUserDeps(): WarrantDeps {
  return { userJira: createForgeJira('user'), appJira: createForgeJira('app'), store: store(), clock, today };
}

/** Triggers and the hourly sweep run without a user; the app's view is the only view. */
export function liveAppDeps(): WarrantDeps {
  const app = createForgeJira('app');
  return { userJira: app, appJira: app, store: store(), clock, today };
}
