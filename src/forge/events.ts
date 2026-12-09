/**
 * Trigger handlers (app view, no user).
 *
 *   issueUpdated  avi:jira:updated:issue                         an evidence, claim or defeater issue changed
 *   linkChanged   avi:jira:created:issuelink, …:deleted:issuelink  a defeater was linked or unlinked
 *   sweep         hourly scheduledTrigger                          repairs anything a missed event left behind
 *
 * Event delivery is not guaranteed, so these handlers only make the indexed `warrant` property
 * fresher sooner; every view recomputes from Jira regardless. Logs carry keys and counts only.
 */

import { liveAppDeps } from './runtime';
import { WarrantService, type IssueEventLike, type WarrantDeps } from './service';

function log(kind: string, details: Record<string, unknown>): void {
  console.log(JSON.stringify({ kind, ...details }));
}

export function handleIssueUpdated(event: IssueEventLike, deps: WarrantDeps) {
  return new WarrantService(deps).onIssueEvent(event);
}

export function handleLinkChanged(deps: WarrantDeps) {
  return new WarrantService(deps).onLinkEvent();
}

export function handleSweep(deps: WarrantDeps) {
  return new WarrantService(deps).sweep();
}

export async function issueUpdated(event: IssueEventLike): Promise<unknown> {
  try {
    const result = await handleIssueUpdated(event, liveAppDeps());
    if (result.handled) log('issue-event', { issueKey: String(event?.issue?.key ?? ''), recomputed: result.recomputed });
    return result;
  } catch (error) {
    log('issue-event-failed', { error: (error as Error).message });
    return { handled: false, reason: 'error' };
  }
}

export async function linkChanged(): Promise<unknown> {
  try {
    const result = await handleLinkChanged(liveAppDeps());
    log('link-event', result);
    return result;
  } catch (error) {
    log('link-event-failed', { error: (error as Error).message });
    return { handled: false, reason: 'error' };
  }
}

export async function sweep(): Promise<unknown> {
  try {
    const result = await handleSweep(liveAppDeps());
    log('sweep', result);
    return result;
  } catch (error) {
    log('sweep-failed', { error: (error as Error).message });
    return { cases: 0, error: true };
  }
}
