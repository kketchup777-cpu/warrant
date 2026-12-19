# Warrant

**A live GSN safety case on Jira evidence.** Warrant keeps a safety argument (Goal Structuring Notation, the notation ISO 26262 and UL 4600 assessors read) on a Jira project and checks every claim against the Jira issues that hold its evidence. When a test campaign is reopened, a report is edited after review, a confirmation review is signed off by its own author, or an open bug challenges a claim, the top claim stops reading "supported", and Warrant draws the path from the broken evidence up to it.

Codegeist 2026 entry · Apps for Specialized Industries · Best app with Atlassian MCP · Forge, Runs on Atlassian · MIT

## Install on your Jira Cloud site

**[Install Warrant on Jira Cloud (Production v2.5.0)](https://developer.atlassian.com/console/install/5d964781-3a0d-48cc-86d0-6c1a65a7a802?signature=AYABeK3DbLHhkbLUJgk4MtBiELEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB6VbRDAd7GBpD9SdYGyqVhwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDObcuhJhn2xdiGupIQIBEIA7Kzy0NxsBg51rWmZt8ZPh0bWWVdeEH3eYpCuUWdPB5sZneXdK9sluKBu06domqPAz8bfeXbidA%2B0tcHYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGN1Hbf064bHnCmq3iaKJK3AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMpdwTc9BbU%2FtPLGMhAgEQgDuyxuJW%2FitbDKvxizJjpFF1IW6FUiFSWMjeqKKDyjB%2FKSf8BZsfq%2FNUDtsBHoVtk6zMXJtSukcpm6RMmgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAdivRaAr6r0i7RI5qDPypPQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwNDgndxtT8HaYwKTsCARCAOySXoQE8RN8%2Fb2mF%2FQjkPJg9DJdcKFpxt%2Fx71lOEu7XRnf9%2FQ8AYByRUiOLSYW8JmkeN%2BdNPLX7BfZ0oAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGKKU%2BNDC5OPgvZAjAAcryP%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKo6M8%2BfKNaH0Uck6QZU%2BeyGehFK76YNoyH3ry0excQBMBUjjiBMuS1r%2F8D%2F0Cay6ZzYj9t8ukoJbx%2FQU0ANp4zooE%3D&product=jira)**

| | |
|---|---|
| App ID | `ari:cloud:ecosystem::app/5d964781-3a0d-48cc-86d0-6c1a65a7a802` |
| Environment | Production `v2.1.0` |
| Hosting | Runs on Atlassian eligible (`forge eligibility -e production`) |
| Scopes | `read:jira-work`, `write:jira-work`, `storage:app`. No `manage:jira-project`, no Jira admin scope |
| After install | Open any Jira project, choose **Warrant safety case** in the sidebar, click **Seed AEB safety case** |

The link is a Forge sharing link for the Production environment. A Jira site admin approves the three scopes once; seeding the sample then needs only project admin rights on the project you pick.

## Live Production Jira + External MCP + Rovo

Captured on `one-atlas-vfan.atlassian.net` (project `WRNT`, English Jira UI). The four map and panel shots are frames from the Dec 13, 2026 recording with Production `v2.4.0` (sample `WRNT-78`–`WRNT-88`); the JQL, MCP and Rovo captures are from 2026-12-09 with `v2.1.0` (sample `WRNT-12`–`WRNT-22`). All issue data is the synthetic AEB sample.

| | |
|---|---|
| ![Project page: G1 unsupported, G4 outlined in red with a "defeated by WRNT-88" pill while all 9 evidence items still count as supported](docs/img/map-defeated.png) | ![Project page: Sn4 HIL campaign R12 (WRNT-81) reopened; red weakest-link path Sn4 → S2 → G3 → G1](docs/img/map-reopened.png) |
| **Defeater.** Reopened bug `WRNT-88` defeats G4; 9/9 evidence still supported. | **Weakest link.** Reopened `WRNT-81` breaks Sn4 → S2 → G3 → G1. |
| ![Issue panel on WRNT-81: Unsupported, "Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1", review baseline table](docs/img/panel-unsupported.png) | ![Issue panel on WRNT-81 after it returned to Done: Stale, changed after its review baseline, with the Mark reviewed baseline button](docs/img/panel-stale.png) |
| **Issue panel.** `WRNT-81` undermines 3 claims up to G1. | **Stale.** Back to Done after review; **Mark reviewed baseline** clears it. |
| ![Native Jira search: project = WRNT AND issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED") returns WRNT-15 only](docs/img/jql-attention.png) | ![Live external MCP session over https://mcp.atlassian.com/forge/5d964781-3a0d-48cc-86d0-6c1a65a7a802: 4 tools listed and invoked live, warrant-lint-gsn 4 errors to 0](docs/img/mcp-external-live.png) |
| **Native JQL.** The indexed `warrant` property returns exactly `WRNT-15`. | **Live external MCP.** OAuth 2.1 call to `mcp.atlassian.com/forge/<appId>`: 4 tools live, `warrant-lint-gsn` 4 → 0 errors. |

Also captured: [Rovo Safety Case Assessor running `warrant-lint-gsn` (4 errors → 0)](docs/img/rovo-lint-loop.png) and [Safety Case Assessor diagnosing G4 as defeated](docs/img/rovo-assessor-status.png).

## Demo video

**[Watch the 3:08 demo on YouTube](https://youtu.be/s8MgGLuvSEY)** (79.8% genuine live Jira Cloud footage). It embeds the continuous takes recorded on Dec 13, 2026 in our own Jira Cloud site (project `WRNT`, Production v2.4.0) with the pointer, clicks and typing as they happened, and shows: **Reset sample**, reopening the HIL campaign `WRNT-81` (issue panel and weakest-link path), native JQL, Stale evidence and **Mark reviewed baseline**, the `WRNT-88` defeater defeating G4 while 9/9 evidence still count as supported, the gsn2x import linter going from 4 errors to 0 as the draft is typed, and the Rovo Safety Case Assessor explaining the status. Waits for Jira and Rovo play faster where the on-screen label says so. The narration is a synthetic voice. *(The four map and panel screenshots above are frames from this recording, keys `WRNT-81` and `WRNT-88`; the JQL, MCP and Rovo captures come from an earlier reset and show `WRNT-15` and `WRNT-22`.)*

## The problem

A safety case is an argument: *the system is acceptably safe because these claims hold, because this evidence supports them.* The evidence lives in Jira as test campaigns, analyses and reviews. The argument usually lives in a document or a diagram drawn once for an audit. The two come apart quietly: a HIL campaign is reopened, a report is revised after it was reviewed, a field bug contradicts a claim. Nobody redraws the diagram, and a plain "9 of 9 linked issues Done" rollup keeps saying everything is fine.

Warrant makes the argument itself the live object. It reads the evidence from Jira every time the page opens and evaluates the case from scratch.

## What it does

- **Live GSN map.** Standard GSN shapes: goal rectangles, strategy parallelograms, solution circles, context pills, A/J ovals, and the undeveloped diamond. The map is laid out by a hand-written Reingold–Tilford tidy tree; the 25-element sample fits one 1280×720 frame with no scrolling and no overlap. A plain-English verdict sits on top, e.g. *"G1 is UNSUPPORTED: “AEB is acceptably safe in ODD-2” no longer holds. Evidence Sn4 · HIL campaign R12 (WRNT-15) is In Progress, not Done. It undermines 3 claims up to G1: S2 → G3 → G1."* Click any element to inspect its Jira issue, status, last change, review baseline, defeaters and reviewer independence. Larger imported cases switch to pan and zoom and open on the weakest link; text never shrinks below readable size. Download SVG gives the map with its verdict.
- **Conservative AND propagation.** A goal or strategy is SUPPORTED only when every supporting element is. Five states, worst first: DEFEATED, UNSUPPORTED, STALE, UNDEVELOPED, SUPPORTED. The **weakest-link path** follows the worst child from the top goal down to the element that causes the failure. It is drawn in red; the rest of the map is grey.
- **Defeater bugs.** An open issue labelled `defeater` that links to a claim's issue defeats that claim, even when every evidence item under it is green. The map outlines the claim in red and adds a `× defeated by WRNT-88` pill (since v2.5.0, **Download SVG** uses the same outline and pill, without shading or a diagonal line). A link rollup would say 9/9 Done; Warrant says G1 is UNSUPPORTED.
- **STALE evidence.** Each evidence issue has a review baseline. A later change to a tracked field (status, resolution, summary, description, attachments, versions) makes it STALE. Comments, labels and links do not count.
- **ISO 26262 ASIL D independent confirmation review.** A Solution marked `independence: I3` needs a recorded reviewer who is not the evidence issue's reporter (and, optionally, on an assessor allow-list). A confirmation review signed off by its own author leaves the claim UNSUPPORTED.
- **Native JQL.** Every bound issue carries the indexed issue property `warrant` (`state`, `topClaim`, `pathDepth`), so this works in Jira's search, filters and dashboards:
  ```
  issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED")
  ```
- **Issue panel.** On any bound issue: *"Undermines 3 claims up to G1: Sn4 → S2 → G3 → G1"* (or *"Supports …"*), a status dot and the state word, ASIL D independence, active defeaters, and **Mark reviewed baseline**, which records the current version as reviewed by you and requires Jira's Edit issues permission on that issue.
- **gsn2x import with a live linter.** Paste [gsn2x](https://github.com/jonasthewolf/gsn2x) YAML; it is linted as you type and can be saved only when it has 0 errors. Rules `GSN-E01` to `GSN-E06` (invalid parent/child relation, non-leaf Solution, context used as evidence, cycle, unanchored or undeveloped element, missing id or text), each with a concrete fix hint.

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

Forge stops a synchronous resolver call after 25 seconds. In v2 the seed made its Jira calls one at a time and took about 26 seconds on a live site (the work finished, but the button reported a timeout). v2.1.0 runs independent calls in batches of five (`src/forge/batch.ts`): issue creation, transitions, the link beside the review baselines, and the issue-property index. Each issue key is bound to its GSN element from that call's own response, so the bindings do not depend on which call Jira answers first; because creates run in parallel, the key numbers inside one batch may come out in a different order than the element list. The seed's success message and the map always name the real keys.

## Two-minute walkthrough

1. Open **Warrant safety case** in a Jira project's sidebar and click **Seed AEB safety case**. Note the two keys the success message names: the Sn4 HIL campaign to reopen and the closed D1 defeater bug (`WRNT-23` and `WRNT-33` in the demo video; `WRNT-15` and `WRNT-22` in the Production v2.1.0 screenshots above).
2. Open the Sn4 issue in Jira and move it back to **In Progress** (or Reopened). Refresh Warrant: G1 is UNSUPPORTED, the red path runs Sn4 → S2 → G3 → G1, and the Sn4 issue panel reads *"Undermines 3 claims up to G1"*.
3. Click **Open in search** (or paste the JQL): Sn4's issue is listed. Move it to **Done** again: it is now **STALE**, because it changed after review. Open its Warrant issue panel and click **Mark reviewed baseline** (needs Edit issues permission): back to supported, and the JQL is empty.
4. Reopen the D1 bug (labelled `defeater`). G4 is outlined in red with a *× defeated by …* pill naming that bug, while all 9 evidence items still count as supported.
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

Live walkthrough: 2026-12-08 on Production v2 and re-verified on Production v2.1.0 (which adds the batched seed fix and changes no scope).

| Area | State | Evidence |
|---|---|---|
| Pure engine: parser, linter, propagation, defeaters, STALE, ASIL D, layout, SVG | Done | 140 tests pass on Node 22 and Node 26 |
| Forge backend over a permission-aware fake Jira | Done | 7-step judge story script, permission tests |
| Production `v2.1.0`: deployed, installed on both test sites, Runs on Atlassian | Done | `forge deploy -e production`, `forge install list` (Up-to-date), `forge eligibility -e production` |
| `forge lint` | 0 errors, 0 warnings | `./eval.sh` (11/11) |
| Live: 1-click AEB seed on `WRNT` | Verified | `one-atlas-vfan.atlassian.net`; map reads G1 UNDEVELOPED (G5), 9/9 evidence |
| Live: reopened Sn4 (`WRNT-81` in the Dec 13 run): red path Sn4 → S2 → G3 → G1, issue panel "Undermines 3 claims up to G1" | Verified (2026-12-09 with `WRNT-15`; again 2026-12-11 on v2.3.0 and 2026-12-13 on v2.4.0 with `WRNT-81`) | [map](docs/img/map-reopened.png), [panel](docs/img/panel-unsupported.png) |
| Live: native JQL `issue.property[warrant].state in (…)` | Verified | Returned `["WRNT-15"]` on 2026-12-09 ([search](docs/img/jql-attention.png)); `1 of 1`, `WRNT-81`, in the Dec 13 recording |
| Live: Sn4 back to Done → STALE → **Mark reviewed baseline** | Verified | Same JQL returned `[]` afterwards on 2026-12-09 (`WRNT-15`); [panel](docs/img/panel-stale.png) is from the Dec 13 recording (`WRNT-81`) |
| Live: reopened defeater bug `WRNT-88` defeats G4 (red outline and pill) while 9/9 evidence still count as supported | Verified | [map](docs/img/map-defeated.png) |
| Live external MCP (`https://mcp.atlassian.com/forge/5d964781-3a0d-48cc-86d0-6c1a65a7a802`) | Verified live (2026-12-09) | Connected Apps toggle enabled on `one-atlas-vfan`; OAuth 2.1 DCR + PKCE handshake via `npx mcp-remote --transport http-only` (JSON-RPC over stdio); `tools/list` returned all 4 Warrant tools; live `tools/call` verified `warrant-case-status` (`G1 UNSUPPORTED`, 9/9 green, `openDefeaters: ["WRNT-22"]`), `warrant-explain-node` (`G4 DEFEATED`), `warrant-claim-paths` (`WRNT-15`), and `warrant-lint-gsn` (4 errors → 0) ([transcript card](docs/img/mcp-external-live.png), [raw JSON](docs/external-mcp-live.json)) |
| Live Rovo: Safety Case Assessor diagnoses G4 defeated & runs `warrant-lint-gsn` (4 errors → 0) | Verified | [lint loop](docs/img/rovo-lint-loop.png), [status](docs/img/rovo-assessor-status.png) |
| Seed under Forge's 25 s limit | Verified live in v2.1.0 | v2 seed took ~26 s live and hit the limit. v2.1.0 batched **Reset sample** (delete 11 issues + re-seed 11 issues, transitions, link, baselines and JQL index) completed in **14.36 s** live on `WRNT` with 0 errors in `forge logs -e production` |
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

Built with AI coding agents under human direction. Claude Opus 5.5 wrote most of the code, tests, UI and documentation. GPT 6.2 Astra and Gemini 4 took part in the idea panel and the blind review rounds that chose and shaped Warrant. The GSN map layout passed an independent 5-second blind comprehension test by a human reviewer before the build. The demo video narration uses Kokoro v1.0 local neural TTS (`am_michael`). For the replacement demo video (Dec 10, 2026), Claude Opus 5.5 in the pi harness drove the live Jira session in the entrant's own browser, recorded it, and added captions and narration. All sample data is synthetic. The YAML format follows [gsn2x](https://github.com/jonasthewolf/gsn2x) by Jonas Wolf; Warrant's parser is an independent implementation of a subset plus two extensions (`issue`, `independence`).

## License

[MIT](LICENSE)
