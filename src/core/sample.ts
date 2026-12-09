/**
 * The AEB (Autonomous Emergency Braking, ODD-2) sample safety case: 25 GSN elements, 9 evidence
 * issues (Sn1–Sn9), 1 claim issue bound to G4, and 1 closed bug labelled `defeater` linked to G4's
 * claim issue. Reopening that bug in Jira defeats G4 even though every evidence item stays green.
 *
 * `buildAebSample(today)` is pure: every date is computed from the seed day, so a case seeded on any
 * day during judging starts fresh (nothing is stale until someone changes the evidence). All data
 * is synthetic.
 */

import type { EvidenceIssue, ReviewRecord } from './types';

export type SampleRef = 'G4' | 'Sn1' | 'Sn2' | 'Sn3' | 'Sn4' | 'Sn5' | 'Sn6' | 'Sn7' | 'Sn8' | 'Sn9' | 'D1';

export interface SampleIssueDef {
  ref: SampleRef;
  kind: 'claim' | 'evidence' | 'defeater';
  summary: string;
  description: string;
  labels: string[];
  /** Status category the seed leaves the issue in. */
  target: 'new' | 'indeterminate' | 'done';
  /** Refs this issue links to ("relates to"). */
  linksTo: SampleRef[];
  /** Days before the seed day that the work was finished (offline timeline only). */
  finishedDaysAgo: number;
}

export interface AebSample {
  seededOn: string;
  title: string;
  issues: SampleIssueDef[];
  /** gsn2x YAML with each element bound to the real issue keys Jira returned. */
  yaml(keys: Record<SampleRef, string>): string;
}

export const SAMPLE_LABEL = 'warrant-sample';
export const AEB_TITLE = 'AEB safety case · ODD-2';

const DAY = 86_400_000;

function isoDay(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`today must be YYYY-MM-DD, got "${day}"`);
  return Date.parse(`${day}T00:00:00.000Z`);
}

/** `day` + `days` (may be negative) at `hour`:00 UTC, as a full ISO timestamp. */
export function atDay(day: string, days: number, hour = 10): string {
  return new Date(isoDay(day) + days * DAY + hour * 3_600_000).toISOString();
}

export function addDaysIso(day: string, days: number): string {
  return new Date(isoDay(day) + days * DAY).toISOString().slice(0, 10);
}

const ev = (ref: SampleRef, summary: string, description: string, finishedDaysAgo: number): SampleIssueDef => ({
  ref,
  kind: 'evidence',
  summary,
  description,
  labels: [SAMPLE_LABEL, 'safety-evidence'],
  target: 'done',
  linksTo: [],
  finishedDaysAgo,
});

export function buildAebSample(today: string): AebSample {
  isoDay(today);
  const reviewDay = addDaysIso(today, -1);
  const issues: SampleIssueDef[] = [
    {
      ref: 'G4',
      kind: 'claim',
      summary: 'Claim H3: unintended braking is prevented',
      description: `Claim issue for GSN element G4 in the ${AEB_TITLE}. Bugs labelled "defeater" that link here challenge this claim. Synthetic sample data.`,
      labels: [SAMPLE_LABEL, 'safety-claim'],
      target: 'new',
      linksTo: [],
      finishedDaysAgo: 0,
    },
    ev('Sn1', 'Fusion KPI report', 'Pedestrian detection KPI over the ODD-2 scenario catalogue: 98.4% recall at the agreed false-positive rate. Evidence for G6. Synthetic sample data.', 21),
    ev('Sn2', 'Timing analysis', 'End-to-end brake request latency, sensor to actuator: 118 ms worst observed against a 150 ms budget. Evidence for G7. Synthetic sample data.', 19),
    ev('Sn3', 'WCET static check', 'Worst-case execution time analysis of the AEB arbitration task. Evidence for G7. Synthetic sample data.', 18),
    ev('Sn4', 'HIL campaign R12', `HIL rig HB-3, test spec TS-40: 412 late-braking scenarios, 0 failures. Evidence for S2 → G3. Reviewed ${reviewDay}. Synthetic sample data.`, 9),
    ev('Sn5', 'Track test campaign T9', 'Proving-ground runs for full deceleration in time (H2). Evidence for S2 → G3. Synthetic sample data.', 12),
    ev(
      'Sn6',
      'ASIL D confirmation review',
      `ISO 26262-2 confirmation review of the H2 argument, independence I3: the reviewer must be an account other than this issue's reporter. Reviewed ${reviewDay}. Synthetic sample data.`,
      6,
    ),
    ev('Sn7', 'Fleet replay, 120k km', 'Shadow-mode replay of 120,000 km of fleet data for phantom braking. Evidence for G8. Synthetic sample data.', 14),
    ev('Sn8', 'FMEA of false triggers', 'Failure modes and effects analysis of false AEB triggers. Evidence for G8. Synthetic sample data.', 16),
    ev('Sn9', 'Fault-injection run FI-14', 'Fault injection on radar and camera inputs; no unintended brake request. Evidence for S3. Synthetic sample data.', 11),
    {
      ref: 'D1',
      kind: 'defeater',
      summary: 'Phantom braking under overpass shadows',
      description:
        'Fleet report: hard braking under overpass shadows at 50 km/h. Closed as cannot-reproduce. Labelled "defeater" and linked to the G4 claim issue: reopen it and Warrant marks G4 as defeated, even though every evidence item is green. Synthetic sample data.',
      labels: [SAMPLE_LABEL, 'defeater'],
      target: 'done',
      linksTo: ['G4'],
      finishedDaysAgo: 4,
    },
  ];
  return { seededOn: today, title: AEB_TITLE, issues, yaml: (keys) => aebYaml(keys) };
}

export function aebYaml(keys: Record<SampleRef, string>): string {
  return `# Warrant sample: AEB safety case (gsn2x). Synthetic data.
module:
  name: AEB
  brief: Autonomous Emergency Braking, ODD-2

G1:
  text: AEB is acceptably safe in ODD-2
  supportedBy: [G2, G3, G4, G5]
  inContextOf: [C1, J1]
C1:
  text: "ODD-2: urban roads up to 60 km/h, daylight, dry"
J1:
  text: HARA rates hazards H1 to H3 as ASIL D
G2:
  text: "H1 missed obstacle: AEB brakes when needed"
  supportedBy: [S1]
G3:
  text: "H2 late braking: full deceleration in time"
  supportedBy: [S2]
G4:
  text: H3 unintended braking is prevented
  issue: ${keys.G4}
  supportedBy: [S3]
  inContextOf: [C3]
G5:
  text: SOTIF triggering conditions are covered
  undeveloped: true
C3:
  text: "False-positive budget: under 1 per million km"
S1:
  text: Argue over the detection and actuation chain
  supportedBy: [G6, G7]
  inContextOf: [A1]
S2:
  text: Argue over HIL and track test evidence
  supportedBy: [Sn4, Sn5, Sn6]
  inContextOf: [C2]
C2:
  text: HIL rig HB-3, test spec TS-40
S3:
  text: Argue over false-positive control
  supportedBy: [G8, Sn9]
G6:
  text: Fusion detects pedestrians in 98% of ODD-2 cases
  supportedBy: [Sn1]
A1:
  text: Sensor calibration stays within spec
G7:
  text: Brake request reaches the actuator within 150 ms
  supportedBy: [Sn2, Sn3]
G8:
  text: Phantom-braking rate is within budget
  supportedBy: [Sn7, Sn8]
Sn1:
  text: Fusion KPI report
  issue: ${keys.Sn1}
Sn2:
  text: Timing analysis
  issue: ${keys.Sn2}
Sn3:
  text: WCET static check
  issue: ${keys.Sn3}
Sn4:
  text: HIL campaign R12
  issue: ${keys.Sn4}
Sn5:
  text: Track test campaign T9
  issue: ${keys.Sn5}
Sn6:
  text: Confirmation review
  issue: ${keys.Sn6}
  independence: I3
Sn7:
  text: Fleet replay, 120k km
  issue: ${keys.Sn7}
Sn8:
  text: FMEA of false triggers
  issue: ${keys.Sn8}
Sn9:
  text: Fault-injection run FI-14
  issue: ${keys.Sn9}
`;
}

/** The keys used by the offline fixtures and the K1 screenshots. */
export const AEB_KEYS: Record<SampleRef, string> = {
  G4: 'AEB-4',
  Sn1: 'AEB-11',
  Sn2: 'AEB-12',
  Sn3: 'AEB-13',
  Sn4: 'AEB-14',
  Sn5: 'AEB-15',
  Sn6: 'AEB-16',
  Sn7: 'AEB-17',
  Sn8: 'AEB-18',
  Sn9: 'AEB-19',
  D1: 'AEB-31',
};

export const AEB_AUTHOR = 'acc-j-lin';
export const AEB_REVIEWER = 'acc-m-okafor';

/**
 * Offline snapshot of the sample as Jira would return it right after seeding on `today`: evidence
 * finished on its own day in the past, each reviewed (baseline = its last change) by an account that
 * is not its author. Used by tests, the demo and the screenshot renderer.
 */
export function aebSnapshot(today: string, keys: Record<SampleRef, string> = AEB_KEYS): EvidenceIssue[] {
  const sample = buildAebSample(today);
  return sample.issues.map((d) => {
    const lastChange = atDay(today, -d.finishedDaysAgo);
    const review: ReviewRecord | undefined =
      d.kind === 'evidence' ? { reviewer: AEB_REVIEWER, reviewerName: 'M. Okafor', reviewedAt: atDay(today, -1, 9), baselineChange: lastChange } : undefined;
    return {
      key: keys[d.ref],
      summary: d.summary,
      status: d.target === 'done' ? 'Done' : d.target === 'new' ? 'To Do' : 'In Progress',
      statusCategory: d.target,
      labels: [...d.labels],
      links: d.linksTo.map((r) => keys[r]),
      author: AEB_AUTHOR,
      authorName: 'J. Lin',
      lastTrackedChange: lastChange,
      ...(review ? { review } : {}),
    };
  });
}
