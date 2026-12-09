/**
 * Warrant storage (Forge KVS, `storage:app`).
 *
 * One key layout, two backends: `KvsBackend` (@forge/kvs) and `MemoryBackend` (tests + offline demo),
 * both behind `WarrantStore`, so the offline suite exercises the layout that ships.
 *
 * Keys
 *   case:<projectKey>     StoredCase: the gsn2x YAML, its baseline, assessor list, bound issue keys
 *   review:<issueKey>     ReviewRecord: who marked the current evidence version as reviewed, and when
 *   sample:<projectKey>   SampleState: ids of the issues the sample seed created (reset deletes only these)
 *   props:<projectKey>    last `warrant` property values written, so unchanged values are not rewritten
 */

import type { ReviewRecord, WarrantProperty } from '../core/types';

export interface StoredCase {
  projectKey: string;
  title: string;
  yaml: string;
  source: 'sample' | 'import';
  /** Case-wide review baseline (seed or import time) for evidence without its own review record. */
  baseline: string;
  /** Optional allow-list of independent assessor account ids for I3 reviews. */
  assessors: string[];
  savedAt: string;
  savedBy: string;
  boundKeys: string[];
}

export interface SampleState {
  projectKey: string;
  projectId: string;
  seededOn: string;
  issues: Record<string, { id: string; key: string }>;
  links: string[];
}

export interface KeyValueBackend {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Entries whose key begins with `prefix`, ascending, at most `limit`, continuing after `cursor`. */
  list<T>(prefix: string, cursor: string | null, limit: number): Promise<{ results: Array<{ key: string; value: T }>; cursor: string | null }>;
}

export class WarrantStore {
  readonly backend: KeyValueBackend;

  constructor(backend: KeyValueBackend) {
    this.backend = backend;
  }

  async getCase(projectKey: string): Promise<StoredCase | null> {
    return (await this.backend.get<StoredCase>(`case:${projectKey}`)) ?? null;
  }

  async putCase(c: StoredCase): Promise<void> {
    await this.backend.set(`case:${c.projectKey}`, c);
  }

  async deleteCase(projectKey: string): Promise<void> {
    await this.backend.delete(`case:${projectKey}`);
  }

  /** Every stored case (bounded: the sweep and triggers process at most `max`). */
  async listCases(max = 50): Promise<StoredCase[]> {
    const out: StoredCase[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 20 && out.length < max; guard++) {
      const page: { results: Array<{ key: string; value: StoredCase }>; cursor: string | null } = await this.backend.list<StoredCase>('case:', cursor, Math.min(25, max - out.length));
      out.push(...page.results.map((r) => r.value));
      if (!page.cursor || page.results.length === 0) break;
      cursor = page.cursor;
    }
    return out;
  }

  async getReview(issueKey: string): Promise<ReviewRecord | null> {
    return (await this.backend.get<ReviewRecord>(`review:${issueKey}`)) ?? null;
  }

  async putReview(issueKey: string, review: ReviewRecord): Promise<void> {
    await this.backend.set(`review:${issueKey}`, review);
  }

  async deleteReview(issueKey: string): Promise<void> {
    await this.backend.delete(`review:${issueKey}`);
  }

  async getSample(projectKey: string): Promise<SampleState | null> {
    return (await this.backend.get<SampleState>(`sample:${projectKey}`)) ?? null;
  }

  async putSample(state: SampleState): Promise<void> {
    await this.backend.set(`sample:${state.projectKey}`, state);
  }

  async deleteSample(projectKey: string): Promise<void> {
    await this.backend.delete(`sample:${projectKey}`);
  }

  async getProps(projectKey: string): Promise<Record<string, WarrantProperty>> {
    return (await this.backend.get<Record<string, WarrantProperty>>(`props:${projectKey}`)) ?? {};
  }

  async putProps(projectKey: string, props: Record<string, WarrantProperty>): Promise<void> {
    await this.backend.set(`props:${projectKey}`, props);
  }

  async deleteProps(projectKey: string): Promise<void> {
    await this.backend.delete(`props:${projectKey}`);
  }
}

/* ------------------------------------------------------------------ memory backend */

export class MemoryBackend implements KeyValueBackend {
  readonly data = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    const v = this.data.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async set(key: string, value: unknown): Promise<void> {
    this.data.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  async list<T>(prefix: string, cursor: string | null, limit: number): Promise<{ results: Array<{ key: string; value: T }>; cursor: string | null }> {
    const keys = [...this.data.keys()].filter((k) => k.startsWith(prefix) && (cursor === null || k > cursor)).sort();
    const slice = keys.slice(0, limit);
    return {
      results: slice.map((key) => ({ key, value: structuredClone(this.data.get(key)) as T })),
      cursor: keys.length > limit ? slice[slice.length - 1] : null,
    };
  }
}

/* ------------------------------------------------------------------ Forge KVS backend */

interface KvsQuery {
  where(property: 'key', condition: unknown): KvsQuery;
  cursor(cursor: string): KvsQuery;
  limit(limit: number): KvsQuery;
  getMany<T>(): Promise<{ results: Array<{ key: string; value: T }>; nextCursor?: string }>;
}

export interface KvsLike {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  query(): KvsQuery;
}

export class KvsBackend implements KeyValueBackend {
  private readonly kvs: KvsLike;
  private readonly beginsWith: (prefix: string) => unknown;

  constructor(kvs: KvsLike, beginsWith: (prefix: string) => unknown) {
    this.kvs = kvs;
    this.beginsWith = beginsWith;
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.kvs.get<T>(key)) ?? undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.kvs.set(key, value);
  }

  async delete(key: string): Promise<void> {
    await this.kvs.delete(key);
  }

  async list<T>(prefix: string, cursor: string | null, limit: number): Promise<{ results: Array<{ key: string; value: T }>; cursor: string | null }> {
    let q = this.kvs.query().where('key', this.beginsWith(prefix)).limit(limit);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<T>();
    return { results: page.results, cursor: page.nextCursor ?? null };
  }
}
