---
name: warrant-gsn
description: Draft a GSN (Goal Structuring Notation) safety case in gsn2x YAML, bind its evidence to Jira issues, and iterate against Warrant's deterministic `warrant-lint-gsn` tool until it reports 0 errors. Use when asked to write, fix or review a safety-case argument for a Jira project that has the Warrant app installed, or any gsn2x file.
license: MIT
---

# Drafting a gsn2x safety case with Warrant

Warrant is a Jira app that keeps a GSN safety case on a Jira project and checks every claim against the live Jira issues that hold its evidence. It exposes four read-only tools over MCP (`rovo:mcp`) and to its Rovo agent, the Safety Case Assessor:

| Tool | Input | Returns |
|---|---|---|
| `warrant-lint-gsn` | `yaml` (the whole document) | `ok`, `errors`, `warnings`, `violations[]` with `rule`, `line`, `node`, `message`, `hint` |
| `warrant-case-status` | `projectKey` (optional) | top claim state, weakest-link path, open defeaters, plain-English verdict |
| `warrant-claim-paths` | `issueKey` | each element bound to (or defeated by) the issue, with its path to the top goal |
| `warrant-explain-node` | `nodeId`, `projectKey` (optional) | why one element is SUPPORTED, STALE, UNSUPPORTED, UNDEVELOPED or DEFEATED |

`warrant-lint-gsn` is a pure function: no model, no Jira, no storage. The same input always gives the same output, so you can call it as often as you like.

## The loop

1. Ask for, or read, the system, its hazards and the Jira keys of the evidence (test reports, analyses, reviews).
2. Write the complete gsn2x document (format below).
3. Call `warrant-lint-gsn` with the whole document.
4. If `errors > 0`, apply every violation's `hint` (they are concrete edits), then go back to step 3 with the whole revised document. Do not send fragments.
5. Stop when `errors` is 0. Treat `warnings` (GSN-W01: a Solution without `issue:`) as gaps to report, not to hide.
6. Give the user the final YAML and the final lint summary verbatim. A project administrator pastes it into **Import a gsn2x safety case** on the Warrant project page in Jira, which lints it again before saving.

Never say a draft is well-formed without a lint result that says `ok: true`. Never say a system is safe: Warrant reports the state of the evidence, and an independent assessor decides.

## gsn2x format

```yaml
module:
  name: Brake-by-wire
  brief: Hazard-based argument

G1:
  text: Brake-by-wire is acceptably safe in ODD-1
  supportedBy: [S1]
  inContextOf: [C1, J1]
C1:
  text: "ODD-1: highways, dry, daylight"
J1:
  text: HARA rates H1 and H2 as ASIL D
S1:
  text: Argue over each hazard
  supportedBy: [G2, G3]
G2:
  text: "H1 loss of braking is prevented"
  supportedBy: [Sn1, Sn2]
G3:
  text: "H2 unintended braking is prevented"
  undeveloped: true
Sn1:
  text: HIL campaign R4
  issue: BBW-14
Sn2:
  text: ASIL D confirmation review
  issue: BBW-16
  independence: I3
```

- **Ids** carry the element type: `G` goal (a claim), `S` strategy, `Sn` solution (evidence), `C` context, `A` assumption, `J` justification. Use `nodeType:` only for ids without a prefix.
- **text** is one sentence. Quote it when it contains `:` or `#`.
- **supportedBy** lists the goals, strategies or solutions that support a goal or strategy.
- **inContextOf** lists the contexts, assumptions and justifications of a goal or strategy.
- **undeveloped: true** marks a goal or strategy whose argument is not written yet. Warrant shows it as UNDEVELOPED, an explicit gap.
- **issue: KEY-123** (Warrant extension) binds a solution to the Jira issue holding its evidence. A goal may also carry `issue:`; open bugs labelled `defeater` that link to that issue defeat the claim.
- **independence: I1 | I2 | I3** (Warrant extension) marks a confirmation review that ISO 26262-2 requires to be independent. For ASIL D use `I3`: Warrant then requires a recorded reviewer who is not the issue's reporter.

## Rules the linter checks

| Rule | Meaning | Typical fix |
|---|---|---|
| GSN-E01 | Invalid parent/child relation: unknown target, self reference, duplicate, or a pair GSN does not allow | Define the missing element, or move it to the right list |
| GSN-E02 | A Solution lists `supportedBy` (solutions are leaves) | Delete `supportedBy` from the solution |
| GSN-E03 | A Context, Assumption or Justification is listed as evidence | Move it from `supportedBy` to `inContextOf` |
| GSN-E04 | Cycle in `supportedBy` | Remove the edge that closes the loop |
| GSN-E05 | Unanchored or undeveloped: a goal/strategy with no support and no `undeveloped: true`, an element not connected to the top goal, or not exactly one top-level goal | Add support, mark it undeveloped, or connect it |
| GSN-E06 | Missing id or text: empty `text`, or an empty id in a list (a stray comma) | Add the text, remove the comma |
| GSN-W01 | Warning: a Solution without `issue:` | Bind it to the Jira issue that holds the evidence |
| GSN-P01..P03 | Parse errors: YAML syntax, duplicate id, unknown element type | Follow the hint |

## How Warrant evaluates a saved case (so you can explain results)

Conservative AND propagation over five states, worst first: DEFEATED, UNSUPPORTED, STALE, UNDEVELOPED, SUPPORTED. A goal or strategy is SUPPORTED only when every supporting element is. Evidence is SUPPORTED when its issue is Done, unchanged since its recorded review baseline, and, where `independence` is set, reviewed by someone other than its reporter. The weakest-link path follows the worst child from the top goal down to the element that causes the failure, for example `Sn4 → S2 → G3 → G1`.

Each bound issue carries the indexed property `warrant` (`state`, `topClaim`, `pathDepth`), so this JQL lists the evidence that needs attention:

```
issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED")
```

## Connecting an external MCP client

Warrant's MCP server is the Forge `rovo:mcp` module named **Warrant** (key `warrant-mcp`), exposed over Atlassian's Forge MCP endpoint:

```text
https://mcp.atlassian.com/forge/5d964781-3a0d-48cc-86d0-6c1a65a7a802
```

1. In **Atlassian Administration → Apps → Sites → \<your site\> → Connected apps → Warrant → Details → Tools**, a site admin enables **Expose tools to MCP-compatible apps**.
2. Connect any OAuth 2.1 MCP client (for example `claude mcp add --transport http warrant https://mcp.atlassian.com/forge/5d964781-3a0d-48cc-86d0-6c1a65a7a802` or `npx -y mcp-remote https://mcp.atlassian.com/forge/5d964781-3a0d-48cc-86d0-6c1a65a7a802 --transport http-only`) and complete the Atlassian OAuth 2.1 consent flow for your site.
3. `tools/list` returns all four Warrant tools (`warrant-case-status`, `warrant-claim-paths`, `warrant-explain-node`, `warrant-lint-gsn`). Every call runs with that user's Jira permissions; evidence they cannot see is reported as not visible and counted as unsupported. Verified live on `one-atlas-vfan.atlassian.net` on 2026-12-09 via `mcp-remote` (`initialize`, `tools/list`, and `tools/call` on all four tools; verbatim responses in `docs/external-mcp-live.json`).
