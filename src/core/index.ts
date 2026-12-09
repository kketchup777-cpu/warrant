/** Public surface of the pure Warrant engine. */
export * from './types';
export { parseGsn2x, toGsn2x, typeFromId, isIssueKey } from './gsn2x';
export { lintDoc, lintGsn, RULES, type LintReport } from './lint';
export { evaluateCase, defeatersFor, independenceOf, isStale, baselineOf, rootOf, pathToRoot, propertyFor, RANK } from './evaluate';
export { layoutCase, textWidth, wrap, DIM, type Layout, type PlacedNode, type LayoutEdge } from './layout';
export { renderCase, splitHeadline, rollupNote, statusWord, PALETTE, type Rendered } from './render';
export { rolesForIssue, explainNode, roleSentence, type IssueRole, type NodeExplanation } from './roles';
export { buildAebSample, aebYaml, aebSnapshot, atDay, addDaysIso, AEB_KEYS, AEB_TITLE, AEB_AUTHOR, AEB_REVIEWER, SAMPLE_LABEL, type AebSample, type SampleIssueDef, type SampleRef } from './sample';
