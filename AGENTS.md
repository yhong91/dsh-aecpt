# dsh-aecpt

**2026-12-17, v0.3.2, released on GitHub and npm.** The Host reports both the
installed plugin version and the running DSH release version to the AeCpt
server on every token-authenticated request. The DSH version comes from the
Host web boot graph (`clientModules.graph().release.version`), falling back
to Desktop's `DSH_CLIENT_VERSION`; when neither is a valid semver the DSH
header is omitted. The server records the two versions independently and
supervisors see both in the student status panel. Tests 100/100, build
1368378 bytes. Real in-host desktop acceptance of the new header remains
pending; see `../research.md` section 39.

**2026-12-17, v0.3.1, released on GitHub and npm.** Progress is created by
concrete date and multiple records fold by teaching week. The teaching week is
only a grouping; the same day or week can hold independent records.
Store v3 preserves v2 ids/aliases and adds `local-legacy-*` retry identities;
submissions send `entry_date` + `client_id`, and the server derives the
teaching week from the date. Summary collection targets an explicit draft or
the latest same-day draft. The server keeps accepting older weekly clients and
converts their submissions to dated records. Tests 95/95; DSH 0.3.0-rc.3
compatibility passed. In-host desktop acceptance of the dated panel has not
been done. Server release `20261216-233034-multi-date`; see
`../research.md` section 38.

For DSH compatibility, consult `~/Documents/projects/global_configs/agents/dot-agents/DSH-PLUGIN-COMPAT.md` when available. Preserve the student baseline `0.2.2-rc.5`, test current and candidate hosts, and check the lockfile, session isolation, and first installation of the shared library. Change shared sources in `../dsh-aecpt-library` and test generated clients together.

Student client of AeCpt, delivered as an independently installable
DeepSeek Harness (DSH) plugin. Supervisors use the separately installable
workbench under `../dsh-aecpt-supervisor/`. Both workbenches share the
AeCpt server. Student devices need DSH installed. The product name
comes from Aesthetic Computing (AE + COMPUTE).

## Contributing to the student client

Use a branch in this repository for a focused change. Run `npm ci`,
`npm test`, and `npm run build` before proposing a pull request. Describe
which student workflow changed and how it was verified. Use only
fictional accounts, fixtures, and screenshots. The server and supervisor
bundle have separate review scopes. The repository is public at
`https://github.com/yhong91/dsh-aecpt` with issues and pull requests
enabled.

## Status

**DSH compatibility, 2026-12-15, local only.** Desktop `0.3.0-rc.1` rejected the original `^0.2.2-rc.5 || ^0.2.3-alpha.2` range. The lockfile still listed `^0.2.3-alpha.2`. The student manifest and lockfile now declare `>=0.2.2-rc.5` without an upper bound. Keep the verified minimum. Only exclude a host version when a documented incompatibility cannot be handled safely at runtime. The separate library requires `>=0.2.3-alpha.2`.

Run `npm run test:compat -- <DSH CLI dir>`. The script uses the target's `evaluatePluginCompatibility` and a fresh Cordis context. It checks the `aecpt` tool and skill, disconnected read refusal, explicit `auth: 'required'` on `/aecpt-api`, status read and 403 guard, unload/reload, isolated storage and simulated client registration and fallback. Passed on `0.2.2-rc.5`, `0.2.3-alpha.2`, `0.3.0-rc.1` and `0.3.0-rc.2`. Manifest-only simulations accept `0.3.0`, `0.3.1`, `0.4.0-alpha.1`, `0.4.0` and `1.0.0` and reject `0.2.2-rc.4`. Runtime behavior on those simulated versions is unverified.

Offline tests passed 87/87 and `npm run check:clients` passed. The prior build was 1364284 bytes and `npm pack --dry-run` listed 24 files. This check preserved the build, disabled state and stored data. No real account, server write or publication was involved. Browser panel, PDF and citation interaction on 0.3.x and registry installs and updates remain unverified. To roll back, restore the prior verified manifest, lockfile, route configuration, test and documentation with the matching host. No storage migration is needed.

Isolated real-host acceptance (2026-12-08): Ran the actual student bundle in a fresh DSH `0.2.3-alpha.2` web profile under a dedicated `DSH_HOME`, against a dedicated PostgreSQL database with fictional papers and accounts. The first attempt found a real regression: `main` crashed with `cannot get property "sessions" without inject` after citation support began reading `ctx.sessions`; `export const inject` now declares `['slots', 'sessions']`, with a regression assertion in `tests/library-sidebar.test.js`. After rebuilding and restarting, the workbench and independent right-sidebar library both opened without a new slot crash. Verified in the real browser: OAuth authorization, guide discovery and opening of `AeCpt 文献库`, approved-paper search, PDF request 200 and download notice, one real `conversation.send`, a cross-search two-paper citation, copy-only fallback without a bound Session, offline `fetch failed` with a retry, and successful reload after the server returned. Library-scoped axe reported zero violations (17 contrast checks were incomplete because an overlapping element prevented background determination; the wider DSH shell has unrelated existing findings). Final unit suite `77/77`, build `1337522` bytes. No production server, current DSH profile, real account or real npm install/update was touched. A second isolated visual pass exercised the light theme, the 390px layout, split view, and fullscreen enter/exit: the library had no horizontal overflow and all of those modes worked. The light-theme, library-scoped axe run again found zero violations (the same incomplete contrast checks caused by host overlap). The narrow 640px host view clipped parts of the shell's left navigation, but the library itself stayed inside the viewport; this is not a library overflow. While setting up that pass, an expected account-switch confirmation appeared because the isolated server differed from the previous cached one; accepting it completed the connection, so that prompt is not an authorization defect.

Independent library sidebar + citations (2026-12-08, pending release): Added an independently openable right-sidebar「AeCpt 文献库」tab through the official two-stage public path verified against the installed `@deepseek-ai/dsh-client-ui-sidebar-right` (README + `tab-registry.ts`/`contract/slots.ts`) and live `cordis_inspect` Slots: `ctx.sidebarRightTabs.register({ id:'aecpt-library', kind:'aecpt-library', title, guide entry, keepMounted })` plus the keyed `sidebar.right.pane.tab` body and `sidebar.right.pane.tab.title` chip under the same id. The registration rides `ctx.inject(['sidebarRightTabs','sessions','layout'])` so older DSH without the tab registry keeps the workbench panel and simply skips this surface. The body reuses `LibraryPanel` and the same Host proxy/binding contract (shared `src/client/api.js`), loads its own `/status`, echoes the binding id and reloads on `binding_changed`; no Agentero source was copied. Per-paper and multi-select「引用到对话」send a concise real citation (author/year/title/venue + DOI/arXiv/url links) through the verified seam `ctx.sessions.scope(sessionId).get('conversation').send(text)` only on an explicit click; without a bound session the button is「复制引用」, and a failed send never claims success (it falls back to copying the same text or a manual-copy box). BibTeX copy/export stays distinct. Pure formatting and the send seam live in `src/host/citation.js` (no DOM/React/Node builtins, shared by the Host and the browser bundle). Agent-facing `aecpt_library` gained a `cite` action (q/tag/ids, optional style plain|markdown) returning formatted citation(s) + BibTeX as text only — never writes a file; ids are validated as integers and capped at 20, search results capped at 20, unknown ids/styles rejected honestly. Skill flows/summary and README/DETAIL updated. UI review fixes (same day, no blockers): M1 multi-citation now covers ALL selected ids in selection order (cross-search choices included) via the pure `resolveSelectedPapers` helper, fetching papers missing from the current results through the allowlisted `GET /library/papers/<id>/`, refusing >20 with an explicit notice (never silent truncation), and the toolbar count/title agree; M2 the main workbench `LibraryPanel` also receives `sessionId`+`sendCitation` (same official seam, `ctx.sessions` forwarded by the slot entries) so it sends when a Session is bound and copies only without one; L1 the sidebar shows a retryable `role=alert` error when a refresh fails after load; L2 `useTabInfo()` is called unconditionally as a stable hook; L3 an inactive body attaches no focus listener; L4 the manual-copy box is `role=alert` and auto-focuses/selects its textarea; L5 send-fallback copy and no-session copy use the same `citationMessage` text. Verified with `77/77` tests (8 citation formatting/send-failure/host-cite + 3 `resolveSelectedPapers` selection-order/missing-fetch/explicit-cap; 5 sidebar registration/degradation/factory/wiring + 1 review-fix wiring), `npm run build` (1337511 bytes, 113 notices) and `npm pack --dry-run` (21 files). In-host rendering of the right-sidebar tab and guide entry, and a real conversation send, remain unverified. No version bump, publish, commit, install or deploy was performed.

Local-only drafts + native plugin update (2026-12-08, pending release): Finished the local-only draft rewrite. New/edit/manual summaries/AI summary/compile/undo persist only in `~/.aecpt/dsh/<account>.json` (migration keeps old `localContent`/`payload.content` and old id aliases); server drafts are ignored, never merged or uploaded. `syncNow` posts `{ mode: 'published_only' }` with only cached submitted copies and applies `pull`/`noop`/`delete` tasks. Submission is one atomic `POST /api/v1/reports/submit/` with `{ period, project, content, summary_records }`: 201 first, 200 idempotent retry, 409 `report_submission_conflict` caches the server snapshot, lost/unconfirmed replies keep the draft (503/502); no legacy fallback (retired server draft routes answer 410 `report_client_upgrade_required`). Every authenticated call carries `X-Aecpt-Student-Plugin-Version` from package.json (`server-headers.js`). `aecpt_report` ids are single-type strings (`local-…` or numeric), edit revision optional; the conflict/pending UI was removed and the panel adapted to `draftCount`/`unsubmittedSummaries`. New version reminder follows the dsh-context pattern: Host `GET /aecpt-api/plugin-version` asks the DSH-native `pluginManager.listVersions('dsh-aecpt')` (verified contract via cordis_inspect; no direct npm lookup, no `/meta` latest field, no dismissal persistence) and the header shows a «新版本 ↑ vX» button only for a newer stable, compatible, non-deprecated bundle version; clicking opens a confirmation dialog and only «立即更新» posts `/aecpt-api/plugin-update`, which re-verifies the recommended target and calls `updateBundle`, reporting applied/restart-required/failed (with diagnostics and restore) and a neutral HMR-reload notice when the response is cut off. Linked/path installs (`refused: not-updatable`), registry failures and older DSH without the service stay quiet. UI review fixes (same day): the version check is a reusable `load` re-run on mount, hourly, and after every dialog close/update; a successful `applied` update hides the stale button, `restart-required` shows a «vX 待重启» entry instead of offering another update, and a failed attempt keeps the error readable while retry reads the refreshed target; the updating dialog offers 「后台继续并关闭」 (Host install continues, header keeps a status entry); focus moves to the new primary action on phase change; submit `409 report_submission_conflict` auto-refreshes the list (server copy + preserved draft both visible, draft never overwritten) with guidance to compare and choose; the submit hint shows on both report tabs. Pure panel logic lives in `src/client/panel-logic.js` (update-entry state machine, conflict notice, submit hint) and is unit-tested without DOM. Verified with `60/60` tests (8 rewritten store-engine, 8 new plugin-update against a contract-faithful fake — no real install on the dev machine, 8 new panel-logic), `npm run build`, and docs refresh (README, SERVER_API, DETAIL). In-host rendering of the update button and a real registry update remain unverified. No version bump, publish, commit or install was performed.

Source tree consolidation (2026-12-01, pending release): Moved the 20 flat root modules into `src/host/` (index, binding, store, diff3, feeds, library, prompts), `src/client/` (client, session-popover, overview/report/plan/feeds/library panels, report-markdown/report-math, and the three stylesheets), and `scripts/build-client.js`. Package export `.` now resolves to `./src/host/index.js`; `files` ships `src/host/` plus `dist/`; the esbuild entry is `src/client/client.js`. Relative imports inside each group are unchanged, so no module code was edited; only test import paths, the build script root, and package.json paths moved. Verified with `44/44` tests, a byte-identical client bundle (1325311 bytes, 113 notices), `npm pack --dry-run` (18 files), and a live isolated `0.2.2-rc.5` web profile: the moved Host entry loaded, `/aecpt-api/status` responded, the client bundle stayed listed by the module loader, and the startup log was clean. No runtime behavior change; linked installs need a version bump and a DSH restart to pick up the new tree.

DSH 0.2.2-rc.5 compatibility (2026-12-01, released in v0.2.1): Widened `engines.dsh` from `^0.2.3-alpha.2` to `^0.2.2-rc.5 || ^0.2.3-alpha.2` because the desktop stable channel ships `0.2.2-rc.5` (npm `latest`) and students were refused with `incompatible-version`. A plain `^0.2.2-rc.5` would reject the supervisor-side `0.2.3-alpha.2` prerelease (semver prerelease tuples), so the range is a union. Verified every Host/Client API the plugin touches against the actual `0.2.2-rc.5` npm packages: `dsh-tools` contracts and JSON-Schema assertion, credentials `readRecord/modifyRecord/deleteRecord`, `authorization.registerFlow` types, `skills` `SkillRegistration`, `webServer` prefix routes and `(req,res)` handler, `llm` `GenerateOptions`/`StreamChunk`, session `snapshotEvents`/`requestContext`/`header.cwd`, `agentDefaultModel.currentSelection`, all four client slot declarations, all 17 `--dsw-alias-*` theme tokens, and the `dsh.client` manifest (`platform: web`, `immediately`) are identical or compatible; the 0.2.2 host provides React 18 while the plugin uses only `createElement` plus basic hooks and its bundled editors accept React >=16.8/>=18. Live smoke test on an isolated `0.2.2-rc.5` web profile (`DSH_HOME` sandbox, link-installed plugin): install passed the engines gate, Host proxy `/aecpt-api/status` and guarded routes responded, the client bundle was listed and served by the module loader, startup log clean, `44/44` tests and production build pass. In-browser panel rendering and the model-facing tool/skill catalog on 0.2.2 were not re-accepted.

v0.2.0 (2026-11-30, released on GitHub and npm): Replaced the eight registered `aecpt_*` agent tools with one `aecpt` dispatcher (`action: find|call`) plus an on-demand `aecpt` skill, and shipped the unified Achromatic-ledger UI shared with the supervisor and server. The eight operation names and their server-side permission checks are unchanged; sessions started before the upgrade keep their old tool list until a new DSH session or restart. Verified with `44/44` tests, CI syntax/build/test/`npm pack --dry-run`, and fictional-data browser harnesses at 1440/768/390 in light and dark. In-host DSH rendering of the dispatcher was not re-accepted in this release.

Unified UI (2026-11-28, released in v0.2.0): Replaced the two earlier appended visual layers in `workbench.css` and `plan-panel.css` with one Achromatic-ledger system shared with the supervisor and server (taste skill seed 1770044467). Ink now carries navigation, primary actions and selection; the teal brand remains on the mark, current week/day and unread data. The overview uses an explicit two-column grid, all surfaces share the 8/6px radius scale, and light/dark tokens and compact type are aligned across reports, plans, feeds and the library. Verified with `44/44` tests, production build, real-Chrome fictional-data harnesses at 1440/768/390 in light/dark, and a final axe scan with zero violations. This is not a fresh in-host DSH acceptance.

UI refresh (2026-11-27, released in v0.2.0): Re-themed the whole workbench through appended layers in `workbench.css`/`plan-panel.css` instead of rewriting component rules: AeCpt teal/mint identity (`#0f6b5e` brand, `#e4f3ee` tint, dark `#67dcc4`), mint header band, teal actions/tabs/week code, pale status pills, 8px flat surfaces (6px controls), a 12–20px type scale, no index numerals on feed rows, a branded first-run connect card and dialog, and semantic plan-group tones (overdue red, today brand, completed green).  Verified with `npm run build`, `44/44` tests, and a Chrome harness at 1200/768/390 plus light/dark (fictional fixtures, `/aecpt-api` mocked); rendering inside the real DSH host is still unverified.

Progressive tool loading (2026-11-28, released in v0.2.0): Replaced the eight registered `aecpt_*` agent tools with one dispatcher tool `aecpt` (`action: find|call`) plus a runtime skill `aecpt` registered through `ctx.skills.register`. `find` lists operations with required arguments; `call` validates arguments against each operation's JSON Schema and delegates to the original handler, so the model-facing tool list starts at one entry point instead of eight. The skill carries the workflow, parameter reference and constraints and is loaded on demand; its catalog summary is one line. Tests now exercise operations through the dispatcher (`44/44`); the live dispatcher and `find` were confirmed with a fresh agent. Existing sessions keep the tool list captured at their start, so a new DSH session (or restart) shows the new surface.

v0.1.2 (2026-11-26, published on npm): Fixed all 8 `ctx.tools.register` tool `parameters` to emit standard JSON Schema Draft 2020-12 (`{ type: "object", additionalProperties: false, properties: {...}, required?: [...] }`), removing the uncompiled DSH shorthand map (whose root-level `title` parameter on `aecpt_library`/`aecpt_plan` and missing root `type: "object"` triggered HTTP 400 on strict LLM gateways), and added regression tests validating every registered tool's JSON Schema.

v0.1.1 (2026-11-26, published on npm): Added Scheme B zero-copy-paste PKCE auto-polling (`/authorize/poll` + `POST /api/v1/auth/plugin-sessions/`) and one-hop invitation chaining (`/invitations/<token>/?oauth_next=/oauth/authorize/...`) so students paste a supervisor invitation link, click once to register/accept/authorize in browser, and return to an already-connected workbench (with collapsible manual one-time code fallback); replaced the header Settings text button with a gear icon button (`44/44` tests).

v0.1.0 (2026-11-25, initial public release baseline + GitHub Actions): Reset all package versions to `0.1.0` for initial public release and added GitHub Actions workflows: `.github/workflows/ci.yml` (syntax check, build, unit tests, `npm pack --dry-run` on `main` push/PR) and `.github/workflows/publish-npm.yml` (tag/version guard, automatic `repository` metadata injection for `--provenance` on public repos, prerelease `next` tag handling, dual OIDC Trusted Publishing / `NPM_TOKEN` npm publish, and automatic GitHub Release creation).

v0.26.0 (2026-11-25, npm publish ready): Renamed package from `@local/dsh-aecpt` to public npm name `dsh-aecpt` (removed `"private": true`, synced `cordis.patch.yml`, `build-client.js`, `client.js` config slot key, added `keywords` and `prepublishOnly`). Removed all hardcoded server IPs (`DEFAULT_SERVER_URL = ''`, no `serverUrl` in `cordis.patch.yml`): students paste their supervisor's invitation link (or server URL) in the connect modal, DSH auth flow, or `aecpt_authorize` tool, and `parseServerInput`/`resolveServerBase` automatically extracts the HTTP(S) origin while offering a direct link to open the invitation for first-time registration.

v0.25.0 (2026-11-25, open-source student release ready): Prepared `dsh-aecpt` for MIT open-source distribution to students: (1) added `README.md`, `LICENSE` (MIT), `docs/SERVER_API.md` (student server API + Host proxy reference), refreshed `docs/DETAIL.md` & `locale/*.json`, and updated `.gitignore`; (2) extracted AI prompts into standalone `prompts.js` with multi-week (>7d) span awareness, incremental fusion that passes only existing body + uncompiled fragments (preventing resurrection of student-deleted text), and no-code override via `~/.aecpt/dsh/prompts.json`; (3) expanded student programmatic surface: Host proxy now forwards `GET /meta/`, `aecpt_me` includes `student_number`, `current_period` and `projects`, added `aecpt_plan` tool (`list`/`create`/`update`/`projects`, keeping supervisor sharing as a manual UI action), and upgraded `aecpt_report` (`periods`/`summaries`/`add_summary`, removing supervisor-only `feedback`).

v0.24.3 (2026-11-25, local only, awaiting desktop verification): Added the inline geometric AeCpt brand mark to the main header title (`aecpt-wb-title`) and aligned header line-height/subtitle spacing with `dsh-aecpt-supervisor` v0.5.3.

v0.24.2 (2026-11-25, local only, awaiting desktop verification): Redesigned the student workbench logo (`icon.svg` + `AeCptIcon` in `client.js` for the sidebar and topbar 进展总结 button) as a pure geometric Aesthetic ∩ Computing interlocking dual-ring + central spark mark paired with `dsh-aecpt-supervisor`'s tri-ring logo family.

v0.24.1 (2026-11-25, local only, awaiting desktop verification): Simplified the **进展总结** session popover (`session-popover.js`, `workbench.css`, `index.js`, `store.js`): removed the manual "归属教学周" selector (Host now auto-resolves the current teaching week from `/academic-periods/` with local cache fallback, shown quietly in the header status line); replaced the confusing two-tab "当前会话 / 工作区过往" switcher with one flat, relevance-ordered checklist (`relation`: `session` → `workspace` matched via `session.header.cwd` → collapsible `other` recent records) so all checked items are visible together; flattened nested borders into clean hairline sections. Tests: 40/40 pass (`npm test`).

v0.24.0 (2026-11-25, local only, awaiting desktop verification): Replaced the top-right session header popover with a focused **进展总结** popover (`session-popover.js`, removing unrelated overview/plan/feeds/library tabs from the popover; those stay in the sidebar workbench). Added `GET /summarize/context?sessionId=...` returning unsummarized message/turn counts, multi-day span, current-session prior fragments (`sessionFragments`), and workspace prior fragments (`workspaceFragments`), and upgraded `POST /summarize` to accept explicit `referenceIds` (checked fragments from current session or workspace, up to 10, sorted chronologically) and prompt the model to preface follow-up fragments with a 1-sentence `> 承接前序：…` bridge of earlier progress and open issues while keeping new bullets non-repetitive. Unchecking all references produces a standalone summary; deleting the newly created fragment inside the popover rolls back the session checkpoint for instant re-summarization. Tests: 40/40 pass (`npm test`).

v0.23.1 (2026-11-25, local only, awaiting desktop verification): Refined the Session progress-fragment prompt and context extraction (`index.js` + `store.js`, `POST /summarize`): extracts DSH event timestamps (`event.time`) to annotate messages and detect multi-day / >7-day multi-week sessions; replaces naive `.slice(-60000)` with message-boundary head+tail truncation; injects the previous summary for the same `sessionId` (`latestSessionSummary`) on incremental follow-ups with explicit non-repeat and `已修正 / 已解决 / 已完成` markers; rolls back the session checkpoint when the latest fragment for that session is deleted so users can cleanly re-summarize. Tests: 40/40 pass (`npm test`).

v0.23.0 (2026-11-25, local only, awaiting desktop verification): Two-layer weekly progress workflow separating fragment collection from full report synthesis. Clicking **记入本周汇总** in a DSH session (`POST /summarize`) now stores a concise progress fragment (`### <headline>` + bullets) in the teaching week's `summary_records` pool instead of concatenating repetitive Markdown into `content`; drafts sync `summary_records` to the server on `POST`/`PATCH /api/v1/reports/` (with legacy-server fallback at submit time). The **科研进展** reader (`report-fragments.js` + `client.js`) switches between **完整周报** and **本周汇总 (N)** via a segmented control (drafts with fragments and no compiled body default to **本周汇总**; submitted weeks default to **完整周报**), with collapsible fragment cards, manual snippet entry (`POST /reports/summaries/`), two-step deletion (`DELETE /reports/:id/summaries/:recordId/`), one-click AI synthesis/fusion (`POST /reports/:id/compile/`, supporting both fresh synthesis and fusing existing report text with newly added fragments, usable from both sidebar and popover), and 1-step undo (`POST /reports/:id/undo-compile/`). Verified locally: `npm run build`, 39/39 tests (`npm test`), `npm pack --dry-run`, zero literal colors, and co-load check with `dsh-aecpt-supervisor` passed.

v0.22.0 (2026-11-25, local only, awaiting desktop verification): Removed the legacy `aecpt_login` password-login tool and its `/api/v1/auth/csrf|login|tokens` helper now that the server accepts browser OAuth PKCE only; `aecpt_report` `edit` now requires integer `revision` to match the server's concurrency guard.

v0.21.0 (2026-11-25, local only, awaiting desktop verification): New **论文库** tab (`library-panel.js`) and `aecpt_library` tool for the group's shared paper library on the server (`/api/v1/library/…`). Sub-views 公用库 (search, tag chips, expandable rows, PDF download via blob, single/multi BibTeX copy + `.bib` download), 我的投稿 (status filters, supervisor note on rejection, edit tags/note while pending, two-step withdraw) and 提交论文 (DOI/arXiv resolve, editable form, manual entry, local PDF as base64 or arXiv auto-download, 409 duplicate notice). Host module `library.js`: metadata resolution runs on the Host (Crossref `api.crossref.org/works/<doi>`, arXiv `export.arxiv.org/api/query`) through the feeds public-host guard with 15 s timeouts and size caps; the panel posts JSON (≤75 MiB body cap) and the Host rebuilds multipart (native FormData/Blob) for `POST /library/papers/`, relaying status and body (409 `paper_duplicate` with `existing`); `GET /library/papers/<id>/pdf` is streamed. The JSON forwarder allowlists only `GET /library/papers/`, `/library/submissions/`, `/library/export/` and `GET|PATCH|DELETE /library/papers/<id>/`; review routes stay closed. Tool downloads land in `~/.aecpt/library/<account key>/` (removed by the shared-device cache wipe); tool BibTeX files may only be written inside the home directory.

v0.20.0 (2026-11-25, local only, awaiting desktop re-verification): The overview **近期计划** card is now a Monday–Sunday week strip (per-day open-item counts, past-day overdue marks, a separate "本周之前逾期" chip) with today selected and the selected day's items listed below. Removed the literature **引用到进展** feature at the user's request (unclear purpose; progress drafts are AI-imported): no `/feeds/cite` route, no `aecpt_feeds` `cite` action, no `appendCitation`/`citationLine`; subscriptions are browse/read-state only and never modify drafts.

v0.19.3 (2026-11-25, local only): Merged the overview's separate 本周进展 and 导师反馈 cards into one full-width **科研进展** card (this week + recent feedback), because supervisor feedback is attached to weekly progress entries; the overview now has three cards.

v0.19.2 (2026-11-25, local only): Switched **科研进展** to a reading-first master-detail layout (period list + rendered Markdown reader) since progress drafts are normally imported via AI summary; the Markdown editor now opens only on demand when clicking **编辑** on an existing draft or **手动新建草稿**.

v0.19.1 (2026-11-24, local only, awaiting desktop re-verification): Redesigned student workbench UI with a 4-panel **概览** landing tab (this week's progress, supervisor feedback, upcoming plans, unread literature) alongside **科研进展 / 计划 / 文献订阅**, unified DSH theme-token styling (`workbench.css`, verified against DSH `0.2.3-alpha.2` light/dark tokens and `AppFrame` flex/scroll container rules), accessible tablist/tabpanel and dialog focus/Escape handling, and personal local-only RSS/Atom/arXiv literature subscriptions (`feeds.js`, `feeds-panel.js`, `aecpt_feeds` tool) with SSRF public-host checks, per-account storage under `~/.aecpt/dsh/feeds-<key>.json` (cleared on shared-device cache wipe), expandable plain-text summaries, and one-click Markdown citation into the target teaching week's draft under `### 文献阅读`. Fixed v0.19.0 layout issues (flex + `container-type: inline-size` width collapse, `[hidden]` overridden by `display: grid`, modals trapped inside `container-type` ancestor, and light-theme token contrast/elevation).

v0.18.1 (2026-11-24): The forwarder allowlist now includes `GET /projects/`, which the plan form needs; v0.18.0 rejected it ("无此工作台接口").

v0.18.0 (2026-11-24, local only, not installed or desktop-verified): Disconnect keeps the local cache by default; Settings can also clear it, with an extra confirmation when unsynced work exists. Reconnects compare the server instance and server user id with the cached account: the same account resumes its cache, a different one needs an explicit switch in the panel (agent tools and the settings flow refuse to switch). Every authorization writes a random `bindingId`; all panel requests send `X-Aecpt-Client: 1`, and requests past authorization also send `X-Aecpt-Binding`. Auth and binding helpers live in `binding.js`. The forwarder is an allowlist. Requires server `/api/v1/auth/tokens/current/revoke/` and `server_instance` in `/api/v1/me/` for full behavior; older servers fall back to address-keyed caches.

v0.17.1 (2026-11-24): Successful AI summaries are saved with their draft and checkpoint in the account's local report store. The report detail shows the history. Submission sends the history with the report and requires server migration `reports.0005` when there are local summary records.

v0.17.0 (2026-11-24): The product display name is AeCpt. The AI progress summary button in the Session workbench popover reads the current conversation, calls the Session-selected model, and creates or appends a draft. A persisted per-Session turn/sequence checkpoint makes later summaries incremental. Settings can pin a fixed summary model instead of following the Session model. Entries use FNU teaching-week codes such as 26FA13W, selected from the server academic calendar; legacy ISO periods remain readable.

v0.14.1 (2026-11-24): Connection status indicator in the panel header and a Settings dialog that contains disconnect. The disconnect route is Host-only and does not remove server data.

v0.14.0 (2026-11-24): The student panel shows the connected user's own
weekly reports and feedback. Saved plans can be shared with one current
supervisor at a time and separately updated or revoked. Existing agent
report tool calls keep their prior server-side permission checks.

v0.13.0 (2026-11-24): The existing workbench has a personal Plans tab.
The grouped list and month calendar use the same online plan API through
its Host proxy. Tasks belong to the signed-in user. The deployed server
also needs the plans migration and API before the tab can load tasks.

v0.12.0 (2026-11-23): KaTeX rendering in the weekly-report panel.

- **Weekly-report Markdown**: uses `@uiw/react-md-editor` 4.2.4 with edit,
  preview, and live split modes. The original Markdown goes through the
  existing draft API. Other authors' drafts and submitted reports use the
  same renderer in read-only mode. Inline `$…$` and display `$$` math
  render through KaTeX after Markdown sanitization. KaTeX runs with trust
  disabled and formula limits. Run `npm ci && npm run build` before
  installing from source. The client artifact embeds the editor assets
  and KaTeX WOFF2 fonts and uses the host React runtime.

- **All plugin data lives under `~/.aecpt/`** (user directive):
  `dsh/<binding-hash>.json` sync store, `dsh/feeds-<binding-hash>.json`
  personal literature subscriptions, `library/<binding-hash>/` shared-library
  PDFs downloaded by the agent tool, `backups/` database dumps,
  `exports/` Markdown exports (Host-written, panel shows the path).
  Login credentials stay in the DSH credential store. Do not create
  data directories elsewhere.
- Acceptance runs must leave the user's binding intact (do not log out
  as cleanup); test with a separate account and restore afterwards.

- **Local-only draft store + published-copy sync** (manifest-diff semantics,
  independent implementation): Host store per account under `~/.aecpt/dsh`;
  draft writes (create/edit/manual + AI summaries/compile/undo) persist only
  locally with `local-…` ids; reads are local (offline-capable, watermark
  banner). `syncNow` posts `{ mode: 'published_only' }` listing only cached
  submitted copies and applies `pull`/`noop`/`delete`; server drafts are
  ignored, never merged or uploaded. Submit is one atomic
  `POST /api/v1/reports/submit/` (201 first / 200 retry / 409
  `report_submission_conflict` snapshot; unconfirmed replies keep the draft).
  No legacy fallback; retired server draft routes answer 410
  `report_client_upgrade_required`. diff3.js is retained as a general module
  with regression tests but is no longer on the draft path. 60s background
  sync refreshes published copies only.
- Markdown export of visible reports from the panel.
- Tests: `npm test` — 77 (12 diff3, 8 store engine, 8 plugin update,
  8 panel logic, 11 citation, 6 library sidebar, 5 math rendering,
  4 literature feeds, 4 open-client: invitation mapping / PKCE auto-poll /
  prompts / proxy+tools, 3 plan/calendar, 2 connection proxy, 2 shared library,
  2 summary proxy, 1 plan proxy account guard, 1 account switch/reconnect).

- **Global panel bar entry** (`sidebar.panellist` icon + keyed `main`
  slot, beside Continuity/dsh-conflux) — this is the "plugin bar" users
  see; the header utility button and Plugins→Installed→configure page
  are two additional entries to the same panel.
- **Independent right-sidebar library tab** (`AeCpt 文献库`, key
  `aecpt-library`): registered through the official two-stage public path
  (`ctx.sidebarRightTabs.register` type + guide entry, keyed
  `sidebar.right.pane.tab` body and `sidebar.right.pane.tab.title` chip),
  optional via `ctx.inject` so older DSH without the tab registry skips it.
  It reuses `LibraryPanel` and the shared `api.js`/binding contract — no
  duplicate library business logic and no Agentero source.
- Guide modal auto-pops when unconfigured; students paste a supervisor
  invitation link and the panel chains registration/accept/authorization
  in the browser with zero-copy PKCE auto-polling (Host proxy
  `/authorize/start|poll|complete`); a collapsible manual one-time-code
  paste remains as fallback (verified end-to-end against the public
  staging entry).

- Tools: one `aecpt` dispatcher (`action: find|call`) plus an on-demand
  `aecpt` skill (v0.2.0). Operations: `aecpt_authorize` /
  `aecpt_authorize_complete` (browser OAuth PKCE flow), `aecpt_logout`,
  `aecpt_me`, `aecpt_report`, `aecpt_plan`, `aecpt_feeds`, `aecpt_library`.
  Legacy `aecpt_login` was removed in v0.22.0.
- Browser authorization flow registered via `ctx.authorization.registerFlow`
  (public OAuth client `aecpt-dsh-plugin`, S256 PKCE, fixed workbench
  callback page, zero-copy auto-polling with manual one-time code paste
  as fallback). Verified end-to-end against the public staging entry;
  the password never passes through DSH.
- Client panel in `plugins.row.config` (Plugins -> Installed -> AeCpt
  -> configure): connection state, report list/detail, create/submit/
  feedback. Data flows through the Host same-origin proxy
  `/aecpt-api/*` (bearer token stays in the Host credential store;
  no CORS). Visual rendering and the full guide flow verified in a real
  browser against the live GUI (2026-11-23).
- UI strings are zh literals in v1; locale routing is deferred.

Mechanism constraints learned here: a linked local bundle cannot use bare
`@deepseek-ai/*` imports (plain object tool registrations instead); tool
output schemas are raw JSON Schema (single types, `required` arrays);
reinstalling the same version does not refresh the loaded module
generation — bump the version. Students install from npm (`dsh-aecpt`);
for local development install via `plugin_manager install_bundle` with
this directory as target.

Next increments: in-host DSH acceptance of the dispatcher and unified
UI, and locale routing. Distribution is live on npm (`dsh-aecpt`);
devices reach the server over public HTTP IP + high port (no domain for
now, per the workspace decision).

## Boundaries

- This repository is published publicly under MIT at `https://github.com/yhong91/dsh-aecpt` and distributed on npm as `dsh-aecpt`.
- Never hardcode any real server IP, domain, student personal information, or credentials anywhere in code, fixtures, or documentation; server URLs are resolved from the supervisor's invitation link or optional user configuration.
- Keep `dist/client.js` and `dist/THIRD-PARTY-NOTICES.txt` reproducible via `npm run build` and verified by `npm test` (`100` unit tests) and `npm pack --dry-run`.
- UI strings are Simplified Chinese; code, comments, and this file are English.
