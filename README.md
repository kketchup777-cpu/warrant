# Warrant

**A live GSN safety case on Jira evidence.** Warrant keeps a safety argument (Goal Structuring Notation, the notation ISO 26262 and UL 4600 assessors read) on a Jira project and checks every claim against the Jira issues that hold its evidence. When a test campaign is reopened, a report is edited after review, a confirmation review is signed off by its own author, or an open bug challenges a claim, the top claim stops reading "supported", and Warrant draws the path from the broken evidence up to it.

Codegeist 2026 entry · Apps for Specialized Industries · Best app with Atlassian MCP · Forge, Runs on Atlassian · MIT

![Warrant project page: G1 is UNSUPPORTED because evidence Sn4 (HIL campaign R12) was reopened; the crimson weakest-link path runs Sn4 → S2 → G3 → G1 and the inspector shows the Jira issue, status and review baseline](docs/img/map-reopened-inspector.png)

*Offline demo build at 1200 px (Jira's content width in a 1440 px window), synthetic AEB sample data.*

## The problem

A safety case is an argument: *the system is acceptably safe because these claims hold, because this evidence supports them.* The evidence lives in Jira as test campaigns, analyses and reviews. The argument usually lives in a document or a diagram drawn once for an audit. The two come apart quietly: a HIL campaign is reopened, a report is revised after it was reviewed, a field bug contradicts a claim. Nobody redraws the diagram, and a plain "9 of 9 linked issues Done" rollup keeps saying everything is fine.

Warrant makes the argument itself the live object. It reads the evidence from Jira every time the page opens and evaluates the case from scratch.

## What it does

- **Live GSN map.** Standard GSN shapes: goal rectangles, strategy parallelograms, solution circles, context pills, A/J ovals, and the undeveloped diamond. The map is laid out by a hand-written Reingold–Tilford tidy tree; the 25-element sample fits one 1280×720 frame with no scrolling and no overlap. A plain-English verdict sits on top, e.g. *"G1 is UNSUPPORTED: “AEB is acceptably safe in ODD-2” no longer holds. Evidence Sn4 · HIL campaign R12 (AEB-8) was reopened. It undermines 3 claims up to G1: S2 → G3 → G1."* Click any element to inspect its Jira issue, status, last change, review baseline, defeaters and reviewer independence. Larger imported cases switch to pan and zoom and open on the weakest link; text never shrinks below readable size. Download SVG gives the map with its verdict.
- **Conservative AND propagation.** A goal or strategy is SUPPORTED only when every supporting element is. Five states, worst first: DEFEATED, UNSUPPORTED, STALE, UNDEVELOPED, SUPPORTED. The **weakest-link path** follows the worst child from the top goal down to the element that causes the failure. It is drawn in crimson, the only colour on the page.
- **Defeater bugs.** An open issue labelled `defeater` that links to a claim's issue defeats that claim, even when every evidence item under it is green. The map slashes the claim (a crimson diagonal at low opacity behind its still-legible text) and adds a `× defeated by AEB-14` pill. A link rollup would say 9/9 Done; Warrant says G1 is UNSUPPORTED.
- **STALE evidence.** Each evidence issue has a review baseline. A later change to a tracked field (status, resolution, summary, description, attachments, versions) makes it STALE. Comments, labels and links do not count.
- **ISO 26262 ASIL D independent confirmation review.** A Solution marked `independence: I3` needs a recorded reviewer who is not the evidence issue's reporter (and, optionally, on an assessor allow-list). A confirmation review signed off by its own author leaves the claim UNSUPPORTED.
- **Native JQL.** Every bound issue carries the indexed issue property `warrant` (`state`, `topClaim`, `pathDepth`), so this works in Jira's search, filters and dashboards:
  ```
  issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED")
  ```
- **Issue panel.** On any bound issue: *"Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1"* (or *"Supports …"*), a state lozenge, ASIL D independence, active defeaters, and **Mark reviewed baseline**, which records the current version as reviewed by you and requires Jira's Edit issues permission on that issue.
- **gsn2x import with a live linter.** Paste [gsn2x](https://github.com/jonasthewolf/gsn2x) YAML; it is linted as you type and can be saved only when it has 0 errors. Rules `GSN-E01` to `GSN-E06` (invalid parent/child relation, non-leaf Solution, context used as evidence, cycle, unanchored or undeveloped element, missing id or text), each with a concrete fix hint.

![Defeated claim: all 9 evidence items green, G4 slashed with a “× defeated by AEB-14” pill](docs/img/map-defeated.png)

## The agent loop: `rovo:mcp` + `skill.md`

Warrant exposes four read-only `GET` actions through a Forge `rovo:mcp` server, and the same four to its Rovo agent, **Safety Case Assessor**:

| Tool | Does |
|---|---|
| `warrant-case-status` | Top claim's state, weakest-link path, open defeaters, plain-English verdict |
| `warrant-claim-paths` | For one issue: the elements it is bound to or defeats, with paths to the top goal |
| `warrant-explain-node` | Why one element is in its state: issue, baseline, defeaters, independence |
| `warrant-lint-gsn` | Deterministic GSN well-formedness check of a gsn2x draft. No model, no Jira, no storage |

The tools never create, edit, transition or link Jira issues. Reading a case may refresh Warrant's own `warrant` property so JQL matches what the tool reported.

[`skill.md`](skill.md) is an open skill file for Claude Code, Codex or any MCP agent. It teaches the gsn2x format and the loop: draft the whole document, call `warrant-lint-gsn`, apply each violation's hint, call it again until it reports 0 errors, then hand the YAML to a project admin to import. Because the linter is a pure function, the agent cannot talk its way past it; the test suite replays that loop (5 errors → 0 over five drafts).

## The 25-element AEB sample

**Seed AEB safety case** (project admins only) creates 11 standard Jira issues in the current project: 9 evidence items (Sn1–Sn9), a claim issue for G4, and a closed bug labelled `defeater` linked to it. It also stores the 25-element safety case for Autonomous Emergency Braking in ODD-2 (urban roads up to 60 km/h, daylight, dry). All dates count from the day you click, so a case seeded on any day of judging starts clean. G5 (SOTIF triggering conditions) is deliberately undeveloped, so a freshly seeded case reads *"G1 is UNDEVELOPED: G5 is not argued yet"*, an honest explicit gap.

**Reset sample** deletes only the issues the seed created (tracked by id in app storage) and their review records, then seeds again. Your own issues are never touched.

## Two-minute walkthrough

1. Open **Warrant safety case** in a Jira project's sidebar and click **Seed AEB safety case**. Note the issue keys it lists (Sn4 is the HIL campaign; D1 is the closed defeater bug).
2. Open the Sn4 issue in Jira and move it back to **In Progress** (or Reopened). Refresh Warrant: G1 is UNSUPPORTED, the crimson path runs Sn4 → S2 → G3 → G1, and the Sn4 issue panel reads *"Undermines 3 claims up to G1"*.
3. Click **Open in search** (or paste the JQL): Sn4's issue is listed. Move it to **Done** again: it is now **STALE**, because it changed after review. Open its Warrant issue panel and click **Mark reviewed baseline** (needs Edit issues permission): back to supported, and the JQL is empty.
4. Reopen the D1 bug (labelled `defeater`). G4 is slashed with a *× defeated by …* pill naming that bug, while all 9 evidence items stay green.
5. In Rovo Chat, ask the Safety Case Assessor *"Is the top claim of the AEB safety case still supported?"*, then give it a broken gsn2x draft and ask it to lint and fix it.

## Scopes: three, nothing else

```
read:jira-work   write:jira-work   storage:app
```

`manage:jira-project` is not needed. The sample creates only standard issues, labels and one "Relates" link; it never creates versions, components or project settings. The project-admin check before seeding uses `GET /rest/api/3/mypermissions`, which needs only `read:jira-work`. Issue create/transition/link/delete and the `warrant` issue property need only `write:jira-work`. There is no Confluence module, no `remotes`, no `permissions.external`, and no outbound network call. See [PRIVACY.md](PRIVACY.md) for the endpoint list and storage schema.

## Architecture

```
            Jira Cloud (your site)                         Forge (Runs on Atlassian)
 ┌──────────────────────────────────────┐   requestJira    ┌───────────────────────────────────────────────────┐
 │ evidence issues  (status, changelog) │◀────────────────▶│ src/forge   service.ts: bundle → evaluate → render │
 │ defeater bugs    (label + links)     │   asUser: views  │   resolvers.ts   project page + issue panel        │
 │ issue property   warrant {state,…}   │   asApp: writes  │   actions.ts     4 GET actions (rovo:mcp + agent)  │
 │ JQL index        warrant-index       │                  │   events.ts      updated:issue, issuelink, sweep   │
 └──────────────────────────────────────┘                  │   sample.ts      seed / reset (tracked ids)        │
                    ▲ avi:jira:* events                    │   store.ts       Forge KVS (storage:app)           │
                    └──────────────────────────────────────│ src/core    pure: no I/O, clock or randomness     │
                                                           │   gsn2x.ts  lint.ts  evaluate.ts  roles.ts        │
 Custom UI (iframe, bundled, no remote assets)             │   layout.ts (Reingold–Tilford)  render.ts (SVG)   │
   build/map    jira:projectPage  warrant-map              │   sample.ts buildAebSample(today)                 │
   build/panel  jira:issuePanel   warrant-panel            └───────────────────────────────────────────────────┘
```

**Recompute on read is the source of truth.** Every view and action re-reads the evidence and evaluates from scratch. Triggers (`avi:jira:updated:issue`, `avi:jira:created:issuelink`, `avi:jira:deleted:issuelink`) and an hourly `warrant-sweep` only keep the indexed property fresh between reads, so a lost event never shows a wrong state on screen.

## Status (honest)

| Area | State | Evidence |
|---|---|---|
| Pure engine: parser, linter, propagation, defeaters, STALE, ASIL D, layout, SVG | Done | 132 tests pass on Node 22 and Node 26 |
| Forge backend over a permission-aware fake Jira | Done | 7-step judge story script, permission tests |
| UI: project page + issue panel | Done offline | Rendered and exercised in a browser against the offline demo |
| `forge lint` | 0 errors, 0 warnings | `./eval.sh` |
| Production deploy, Runs on Atlassian eligibility, installs | Done | `forge eligibility -e production`, `forge install list` |
| Live Jira check of the walkthrough (real JQL index, triggers, issue panel) | **Next** | Not yet verified on a live site |
| Live Rovo Chat and external MCP client calls | **Next** | Not yet verified live |
| Large cases (> 25 elements) | Pan/zoom fallback | Exercised offline with a 40-element case |

Warrant reports the state of the evidence behind each claim. It is not a safety verdict, does not certify anything, and does not replace an independent assessor.

## Run it locally

Node 22.6 or newer. The lint check also needs `@forge/cli` (Forge supports Node 22 or 24 for the CLI).

```
npm ci
./eval.sh              # 11 checks: tests on Node 22 + 26, judge story, tsc, core purity, manifest,
                       # vocabulary, UI build, zero egress, real forge lint
npm run serve:demo     # offline review console: real resolvers + triggers over an in-memory Jira
                       # http://127.0.0.1:4527/  (map.html?project=AEB&viewer=safety-lead)
```

The offline demo never leaves 127.0.0.1; its `@forge/bridge` shim lives in `review/` and is never part of the deployed bundles.

## AI disclosure

Built with AI coding agents under human direction. Claude Opus 5.5 wrote most of the code, tests, UI and documentation. GPT 6.2 Astra and Gemini 4 took part in the idea panel and the blind review rounds that chose and shaped Warrant. The GSN map layout passed an independent 5-second blind comprehension test by a human reviewer before the build. All sample data is synthetic. The YAML format follows [gsn2x](https://github.com/jonasthewolf/gsn2x) by Jonas Wolf; Warrant's parser is an independent implementation of a subset plus two extensions (`issue`, `independence`).

## License

[MIT](LICENSE)
