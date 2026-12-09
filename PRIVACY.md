# Warrant privacy and data handling

Applies to Warrant Production `v2.1.0` (Forge App ID `ari:cloud:ecosystem::app/5d964781-3a0d-48cc-86d0-6c1a65a7a802`), the version installed through the sharing link in the [README](README.md). Last updated 2026-12-09. v2.1.0 changed how fast the sample is seeded, not what it reads, writes or stores; the scopes are the same three as v2.

Warrant is a Forge app that runs entirely on Atlassian's infrastructure (it is eligible for **Runs on Atlassian**). It has no backend of its own, makes no outbound network calls, and sends nothing to the developer or to any third party.

## Zero external egress

- `manifest.yml` declares no `remotes`, no `permissions.external` and no content-security relaxation.
- The Custom UI bundles (`build/map`, `build/panel`) contain all of their code and CSS. They load no remote scripts, fonts, images or stylesheets.
- Rovo agent and MCP tools call only Warrant's own Forge functions. `warrant-lint-gsn` touches neither Jira nor storage.
- No model calls are made by Warrant itself. The Rovo agent is Atlassian's Rovo, running inside your site.
- `./eval.sh` enforces this on every run (`scripts/check-no-egress.ts` scans the manifest, the sources and the deployed bundles).

## Scopes

| Scope | Used for |
|---|---|
| `read:jira-work` | Reading evidence issues (fields, links, changelog), searching open `defeater` bugs, reading projects, issue types and link types, and checking the caller's permissions (`mypermissions`) |
| `write:jira-work` | The sample only: creating issues, moving them to Done, one "Relates" link, deleting them on Reset. Always: writing and deleting Warrant's own `warrant` issue property |
| `storage:app` | Forge KVS, schema below |

No `manage:jira-project`, no Confluence, user-profile, admin or Teamwork Graph scope.

## Jira endpoints called

All requests go through Forge `requestJira` to your own site.

| Method and path | When | Acting as |
|---|---|---|
| `GET /rest/api/3/project/{key}` | Every project page view and action | user |
| `GET /rest/api/3/mypermissions?projectKey=…&permissions=ADMINISTER_PROJECTS` | Before seed, reset or import | user |
| `GET /rest/api/3/mypermissions?issueKey=…&permissions=EDIT_ISSUES` | Issue panel, before Mark reviewed baseline | user |
| `GET /rest/api/3/issue/{key}?fields=…&expand=changelog` | Reading each bound evidence or claim issue | user for views and actions; app for triggers, sweep and seed |
| `POST /rest/api/3/search/jql` (`labels = defeater AND statusCategory != Done`) | Finding open defeater bugs | as above |
| `GET /rest/api/3/project/{id}?expand=issueTypes`, `GET /rest/api/3/issueLinkType` | Seed only | app |
| `POST /rest/api/3/issue`, `GET`/`POST /rest/api/3/issue/{key}/transitions`, `POST /rest/api/3/issueLink` | Seed only | app, after the user-side admin check |
| `DELETE /rest/api/3/issue/{id}` | Reset only, issues the seed created | app, after the user-side admin check |
| `PUT`/`DELETE /rest/api/3/issue/{key}/properties/warrant` | Keeping the JQL index current | app |

Views and Rovo/MCP actions run **as the signed-in user**, so Jira's own browse permissions bound what each person sees. An evidence issue the user cannot see is reported as "not found or not visible" and counted as unsupported. Its content is never shown. Writes that belong to the app (the issue property, sample issues) run as the app.

## Permission checks

- **Seed AEB safety case, Reset sample, saving an imported case:** the user must hold *Administer projects* (`ADMINISTER_PROJECTS`) on the project, checked as the user.
- **Mark reviewed baseline:** the user must hold *Edit issues* (`EDIT_ISSUES`) on that issue, checked as the user immediately before the write. The issue must be Done and bound to a Solution in the case.
- **Identity and location** come only from the Forge context (`context.accountId`, `context.extension.issue.key`, `context.extension.project.key`). Values in a request payload cannot change who or where the caller is.

## What Warrant stores

### Forge KVS (`storage:app`)

| Key | Value |
|---|---|
| `case:<projectKey>` | `{ projectKey, title, yaml, source: "sample" \| "import", baseline, assessors[], savedAt, savedBy, boundKeys[] }`: the gsn2x YAML of the project's safety case, its case-wide review baseline (ISO timestamp), the optional assessor allow-list (account ids), when it was saved and by which account id, and the issue keys it binds |
| `review:<issueKey>` | `{ reviewer, reviewedAt, baselineChange }`: the account id that marked the evidence version as reviewed, when, and the issue's last tracked change at that moment |
| `sample:<projectKey>` | `{ projectKey, projectId, seededOn, issues: { <ref>: { id, key } }, links[] }`: ids of the issues the seed created, so Reset deletes only those |
| `props:<projectKey>` | `{ <issueKey>: { state, topClaim, pathDepth } }`: the last `warrant` property values written, so unchanged values are not rewritten |

Warrant stores account ids, never names, e-mail addresses or issue content beyond what the safety-case YAML itself contains (element text written by your team).

### Jira issue property `warrant`

On each issue bound to the case:

```json
{ "state": "SUPPORTED | UNDEVELOPED | STALE | UNSUPPORTED | DEFEATED", "topClaim": "G1", "pathDepth": 3 }
```

It is indexed by the `jira:entityProperty` module `warrant-index` (`state` string, `topClaim` string, `pathDepth` number), so `issue.property[warrant].state in ("UNSUPPORTED", "STALE", "DEFEATED")` works in JQL. Like any issue property, it is visible to anyone who can browse the issue. When an issue stops being bound to the case (a new import or a reset), Warrant deletes the property.

## How Reset sample works

1. The admin check runs as the user.
2. For every issue id recorded under `sample:<projectKey>`, Warrant deletes the issue (an already-missing issue is skipped) and its `review:<issueKey>` record.
3. It deletes `sample:<projectKey>`, the stored case if it came from the sample, and `props:<projectKey>`.
4. It seeds again: 11 new issues, one link, review baselines dated today, and a fresh case.

Issues Warrant did not create are never deleted, even if they appear in the case.

## Logs

Trigger and sweep handlers log issue keys and counts only (for example `{"kind":"issue-event","issueKey":"AEB-8","recomputed":1}`). Resolver and action errors log the error message. Summaries, descriptions, labels and account ids are not logged.

## Removing Warrant

Atlassian deletes an app's Forge KVS data after the app is uninstalled, under Forge's data retention rules. Sample issues are ordinary Jira issues (labelled `warrant-sample`) and `warrant` issue properties stay on issues until deleted; to remove them, delete the issues found by the JQL `labels = warrant-sample` before or after uninstalling.

## Contact

Questions about this app's data handling: open an issue on the project's repository.
