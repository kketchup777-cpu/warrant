/**
 * Small parallel batches for independent Jira REST calls.
 *
 * Forge stops a synchronous resolver after 25 seconds. Seeding the AEB sample one call at a time
 * (11 creates, 10 transitions, reviews, link, index) took about 26 seconds on a live site, so the
 * seed runs independent calls a few at a time instead. Results always come back in INPUT order,
 * whatever order Jira answers in, so callers bind each result to its element by position in their
 * own list, never by arrival time.
 */

/** Calls in flight at once. Low enough to stay well inside Jira's per-app rate limits. */
export const JIRA_CONCURRENCY = 5;

/** Splits `items` into consecutive chunks of at most `size`. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error(`chunk size must be a positive integer, got ${size}`);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Runs `fn` over `items`, `size` at a time: one chunk runs in parallel, the next chunk starts when
 * the whole chunk has settled. `afterBatch` (for example a KVS checkpoint) runs between chunks.
 * Returns results in input order. A rejected call rejects the whole run after its chunk settles.
 */
export async function inBatches<T, R>(
  items: readonly T[],
  size: number,
  fn: (item: T, index: number) => Promise<R>,
  afterBatch?: (done: R[]) => Promise<void>,
): Promise<R[]> {
  const results: R[] = [];
  let offset = 0;
  for (const group of chunk(items, size)) {
    const settled = await Promise.allSettled(group.map((item, i) => fn(item, offset + i)));
    const done = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
    results.push(...done);
    if (afterBatch) await afterBatch(done);
    const rejected = settled.find((s): s is PromiseRejectedResult => s.status === 'rejected');
    if (rejected) throw rejected.reason;
    offset += group.length;
  }
  return results;
}
