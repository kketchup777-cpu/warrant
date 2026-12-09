/**
 * Pure data types shared by the Warrant engine.
 * Nothing in src/core imports Forge, the DOM, node:, a clock or randomness.
 */

export type NodeType = 'Goal' | 'Strategy' | 'Solution' | 'Context' | 'Assumption' | 'Justification';

export interface GsnNode {
  id: string;
  type: NodeType;
  text: string;
  supportedBy: string[];
  inContextOf: string[];
  undeveloped: boolean;
  /** Warrant extension: Jira issue key the element is bound to (evidence for a Solution, claim issue for a Goal). */
  issue?: string;
  /** Warrant extension: ISO 26262-2 independence level required for a confirmation-review Solution. */
  independence?: 'I1' | 'I2' | 'I3';
  /** 1-based source line in the gsn2x YAML. */
  line: number;
}

export interface GsnModule {
  name?: string;
  brief?: string;
}

export interface GsnDoc {
  nodes: GsnNode[];
  byId: Record<string, GsnNode>;
  module: GsnModule;
}

export type Severity = 'error' | 'warning';

export interface Diagnostic {
  rule: string;
  severity: Severity;
  node?: string;
  line?: number;
  message: string;
  /** One concrete edit that resolves the finding. */
  hint?: string;
}

export interface ParseResult {
  doc: GsnDoc;
  diagnostics: Diagnostic[];
}

/** One Jira issue as Warrant sees it. Times are ISO-8601 strings in UTC. */
export interface EvidenceIssue {
  key: string;
  summary: string;
  status: string;
  statusCategory: 'new' | 'indeterminate' | 'done';
  labels: string[];
  /** Keys of issues linked to this one (any link type, either direction). */
  links: string[];
  /** Account id of the evidence author (Jira reporter). */
  author?: string;
  authorName?: string;
  /** Last change to a tracked field (status, resolution, summary, description, attachment, fix version). */
  lastTrackedChange?: string;
  /** Review baseline recorded in Warrant for this issue (from the issue panel or the sample seed). */
  review?: ReviewRecord;
}

export interface ReviewRecord {
  /** Account id of the person who marked the current evidence version as reviewed. */
  reviewer: string;
  reviewerName?: string;
  /** When the baseline was recorded. */
  reviewedAt: string;
  /** The issue's last tracked change at review time; any later tracked change makes the evidence STALE. */
  baselineChange: string;
}

export interface EvalConfig {
  /** Case-wide baseline for evidence without its own review record (the import or seed time). */
  baseline: string;
  /** Optional allow-list of independent assessors for I3 confirmation reviews. Empty: any account other than the author. */
  assessors: string[];
}

export type NodeState = 'SUPPORTED' | 'UNDEVELOPED' | 'STALE' | 'UNSUPPORTED' | 'DEFEATED';

export type IndependenceStatus =
  | { required: false }
  | { required: true; level: 'I1' | 'I2' | 'I3'; ok: boolean; reviewer?: string; author?: string; reason: string };

export interface NodeResult {
  id: string;
  state: NodeState;
  reason: string;
  /** Open defeater issue keys acting on this node. */
  defeatedBy: string[];
  independence?: IndependenceStatus;
}

export interface CaseResult {
  root: string;
  rootState: NodeState;
  nodes: Record<string, NodeResult>;
  /** Weakest-link path, root first. Empty when the root is SUPPORTED. */
  path: string[];
  /** Element at the bottom of the path that causes the failure. */
  cause?: string;
  evidenceTotal: number;
  evidenceSupported: number;
  openDefeaters: string[];
  verdict: { headline: string; detail: string };
}

/** Indexed `warrant` issue property (jira:entityProperty `warrant-index`). */
export interface WarrantProperty {
  state: NodeState;
  topClaim: string;
  pathDepth: number;
}
