# AGENTS.md – Internal Dashboard

Context for AI coding agents working on this repo. See also README (if present) and CHANGELOG for human-facing docs and version history.

## Project overview

- **Stack**: Next.js 16, React 19, TypeScript, PrimeReact, Zustand, react-hook-form, Chart.js (date-fns adapter), SASS.
- **Purpose**: Internal TV dashboards and home screen (conference room, Julie's Office, Dev Corner One/Two, etc.). Uses PrimeReact components and a shared theme system.

## The NOVA team

The dev team is called **NOVA** — *Nerds Of Vast Automation*. Five members:

| Name | Jira accountId | Jira displayName |
|---|---|---|
| Roy | `712020:a6b7bce7-9035-4bd2-b2a3-cef5a6991f3f` | royr |
| Kyle Dilbeck | `712020:7d1dde47-7dd4-4e25-a87f-25f3f20b6837` | Kyle Dilbeck |
| James Cassidy | `712020:02567f23-bfb1-419b-aadd-9e51f5ed81ef` | James Cassidy |
| Brandon Fay | `712020:384111d1-8f9d-4155-8420-37ff1888d6c3` | Brandon Fay |
| Carlos | `712020:47cb6286-8794-44bf-bcb8-6ca1b6aadb79` | Carlos |

Verified against Jira REST API (`GET /rest/api/3/user?accountId=...`) on 2026-02-24.

Constant: `NOVA_TEAM.ts` (IDs, display names, ordered list for charts, `isNovaTeamMember` helper). The array order matters — IDs and display names are matched by index.

**Former devs (excluded from TV metrics):** Thomas Williams (`712020:4a657f3c-6d1e-41be-88fc-e168a5e75cbd`) is listed in `DASHBOARD_EXCLUDED_ACCOUNT_IDS` — issues where he is assignee or tech owner are dropped from `buildOperationalAnalytics` so dashboards ignore his attribution. He is not in `assignee IN (...)` JQL for NOVA team scope.

## Jira workflow and projects

### Jira rework (2026-03-29)

A major Jira restructuring was completed. Going forward, **all new dev work is created as NOVA tickets**. CM and OPRD are legacy — no new tickets will be created in those projects. Existing open CM/OPRD tickets were **not** migrated and will trickle through until resolved; their workflows and JQL remain unchanged. OPRD will be locked down once remaining tickets are cleared (estimated ~1 month).

**What changed:**
- All new tickets from case managers (Alejandra's templates, case update requests, bugs) are now **NOVA** issue types, not CM tasks or OPRD bugs.
- NOVA gained a **Backlog** status and **UAT** status. "In Progress" was **renamed to "In Dev"** across the entire project (all tickets, old and new). Dashboard UI still displays "In Progress" for readability.
- Template-cloned tickets start in **Backlog** (hidden from board). Automation moves them into the sprint when transitioned from Backlog → To Do. Field validation on that transition forces requesters to fill out all required fields.
- **Case Update Requests** and **Bugs** skip Backlog — they are created directly into the active sprint.
- **Bug Sub-Tasks** are a new subtask type for internal bugs found during development. They are tracked on dashboards the same as other subtasks.
- New per-issue-type fields exist (root cause analysis, caused by, avoidance plan, etc. on Bugs). These are available but not yet surfaced on dashboards.
- **Tech Owner** (`customfield_10193`) is being added to all new issue types by the scrum master. Some new types may temporarily lack it; the `isTechOwnerNovaTeam` helper falls back to assignee when Tech Owner is null, so dashboards remain functional.

Three Jira projects feed the dashboards:

- **CM (Case Management)** — **Legacy, winding down.** Case managers created tickets in **"New"** status. Dev work started at **Data Team New** or **Requested**. Then: **Data Team In Progress → Data Team Testing → Data Team Complete** (back to CMs for UAT). Only ~2 open tickets remain. No new CM tasks will be created; replaced by NOVA issue types (see below).
- **OPRD (Operational/Prod Support)** — **Legacy, phasing out.** Bug fixes, operational tasks. Flow: **TO DO** → **Requirement Review** (optional) → **Development** → **Peer Testing** → **QA/QC** → **UAT** → **Resolved**. ~48 open tickets remain (mostly Epics). No new OPRD tickets; bugs are now filed in NOVA, and who found the bug picks its type: `Bug` (`10004`) for one a user found in prd or UAT, `NOVA Bug` (`10573`) for one a developer or agent found. Canonical rule: [cpt-standards `reference/jira-nova-workflow-and-api.md` § Which bug type to create](https://github.com/CPT-Group/cpt-standards/blob/main/reference/jira-nova-workflow-and-api.md#which-bug-type-to-create).
- **NOVA (Software Development)** — **Primary project for all new work.** Internal tools, dashboards, and all requests from other departments. Workflow: **Backlog** (template staging, hidden from board) → **To Do** (submitted to devs) → **In Dev** (actively working; Jira status name, displayed as "In Progress" on dashboards) → **Dev Review** → **QA** → **UAT** (back to requesters; category "Done") → **Done**. Alternate terminal for some issue types: **Archive** (also category "Done"). Legacy issues below NOVA-661 are excluded via client-side `filterIssuesNovaMinKey`.

### NOVA issue types (post-rework)

| Category | Issue Types | Backlog start? | Notes |
|----------|-------------|----------------|-------|
| **Template-cloned** (from Alejandra's deep-clone trees) | Create Database Request / Database Request, Create Static Website, Create Interactive Website, Create Weekly Report Request, Cancel Weekly Report, NCOA/ACS Request, Create Website Testing - Internal, Create Website Testing - Counsel/External User, Post Order to Website, Downloader Request, Reset Test Users and Import Web Data, Website Tagging, DD Token, Purchase Website URL | Yes — Backlog → To Do | Automation moves to sprint on Backlog→To Do transition. Field validation enforces required fields per type. |
| **Direct-to-sprint** | Case Update Request, Bug, Salesforce Request | No — created in sprint | Already have required info at creation time. Salesforce Request (`10841`) has no Backlog status on its workflow. |
| **Subtasks** | Sub-task, Bug Sub-Task | No | Bug Sub-Task is new; used for internal bugs found during dev. Tracked same as other subtasks on dashboards. |
| **Dev-originated** | Story, Task, Epic, Research, Initiative | No | Created by NOVA team for internal work. Epic and Initiative are excluded from most JQL. **Archive** is available on Story / Task / Epic / Research (not Initiative). |

### Status definitions for analytics

| Concept | OPRD | CM | NOVA |
|---------|------|-----|------|
| **Backlog (hidden)** | — | New | Backlog |
| **Requested / not started** | TO DO, Requirement Review | DATA TEAM NEW, REQUESTED | TO DO |
| **Actively working** | Development | Data Team In Progress | In Dev |
| **Dev complete / testing** | Peer Testing, QA/QC | Data Team Testing | Dev Review, QA |
| **Back to requesters** | UAT | Data Team Complete | UAT |
| **Done** | Resolved | Request Complete | Done |
| **Archived (terminal)** | — | — | Archive |

These status mappings drive `isRequestedNotStarted()` and `DEV_RESPONSIBLE_STATUSES` in `operationalAnalytics.ts`.

**Important status notes:**
- Jira status is **"In Dev"**; dashboard UI displays **"In Progress"** for readability. Code must match on `'In Dev'` for NOVA status-name logic but can display "In Progress".
- NOVA **Backlog** has `statusCategory: "To Do"` (`key: "new"`). It is excluded from the board by the `sprint in openSprints()` JQL filter (Backlog tickets aren't in a sprint). It is NOT in `REQUESTED_STATUSES` because Backlog items haven't been submitted to the team.
- NOVA **UAT** has `statusCategory: "Done"` (`key: "done"`), so `statusCategory != Done` queries naturally exclude it.
- NOVA **Archive** (`id: 10903`) also has `statusCategory: "Done"` (`key: "done"`). Same as Done/UAT for open-board JQL: prefer **`statusCategory != Done`**, not `status != Done` (the latter would still return Archive tickets). Available on **Story, Task, Epic, Research** only (verified 2026-09-08 via `GET /rest/api/3/project/NOVA/statuses`). Sample: `project = NOVA AND status = Archive`.

### NOVA status IDs (verified 2026-09-08)

| Status | id | statusCategory | Notes |
|--------|-----|----------------|-------|
| Backlog | `10000` | To Do / `new` | Template staging |
| To Do | `10007` | To Do / `new` | Requested / not started |
| In Dev | `10492` | In Progress / `indeterminate` | UI label: "In Progress" |
| Dev Review | `10225` | In Progress / `indeterminate` | |
| QA | `10003` | In Progress / `indeterminate` | |
| UAT | `10012` | Done / `done` | Requester handoff |
| Done | `10002` | Done / `done` | Completed |
| Archive | `10903` | Done / `done` | Archived terminal (Story/Task/Epic/Research) |

### JQL scoping rules

All operational JQL (Dev Corner dashboards) mirrors the "Case Management Data Team Board" filter (V.3). The board filter JQL lives in `src/constants/JIRA_OPERATIONAL.ts`.

- **CM**: `status != New`, `statusCategory != Done`, component IN dev-relevant list (Interactive Website, Case Database, NCOA/ACS, Static Website, Web Database, Downloader, Weekly Reports, SCP, Shut Down Service, Data Analysis, Docket Update, Database Migration, Website). No Epics.
- **OPRD**: Two clauses OR'd: (1) `labels IN ("linked-to-CM")` no Epics, (2) `status != New`, `statusCategory != Done`, same component list, no Epics.
- **NOVA**: `assignee IN (NOVA_TEAM)`, `sprint in openSprints()`, `statusCategory != Done`. Only shows team members' tickets in active sprints — not the entire project backlog. The `sprint` filter naturally excludes Backlog items.

Time-based queries (created/resolved today/14d) use the same scoped filter so flow data reflects dev work only, not all project activity.

### Future: "landed on team" tracking for NOVA Backlog

NOVA "landed on team" now mirrors CM/OPRD's transition-based approach (`NOVA_LANDED` / `NOVA_LANDED_RANGE` in `JIRA_OPERATIONAL.ts`). Two paths:
1. **Direct-to-sprint** (Bug, Case Update Request, dev-originated): `created >= date AND status != Backlog` — these land immediately at creation.
2. **Template-cloned** (sat in Backlog): `status changed FROM "Backlog" AFTER date` — the transition date is when work landed, not the created date.

Updated 2026-03-30 — previously used bare `created >= date` which inflated counts by ~23 Backlog template tickets per day. The `sprint in openSprints()` filter on the board query also prevents Backlog items from appearing in the "open" count.

### Impediments (Jira Flagged field)

Delivery blockers are modeled by Jira **Flagged** tickets (`customfield_10021`) where value = **Impediment**. This replaces the old issue-link/`Blocks` model for Dev Corner One visibility.

**Scope:** Dev Corner One impediments are pulled from **NOVA only** (`JIRA_IMPEDIMENT_LINK_CARRIERS_JQL`) where `Flagged = Impediment` and `statusCategory != Done`.

**Teams alerting:** removed (12/1/2026, Kyle). It posted impediment alerts from `GET /api/jira/search`, but `JIRA_IMPEDIMENTS_TEAMS_WEBHOOK_URL` was never set in production. The red impediment flag on the TV screens is display data and stays.

**Dev Corner One:** middle-right panel is **`ImpedimentPanel`** (replaces Component Activity; old panel import commented out). Columns: impediment key/summary, status, flag, age. KPI strip adds **Impediments** count (warning when &gt; 0). Data: `operationalJiraStore.impedimentAnalytics` from `buildImpedimentAnalytics()` — same **60s** client poll and [`getJiraCacheTtl()`](src/constants/JIRA_SHARED.ts) as other operational Jira data. Scrollable DataTable keeps the column header frozen while rows auto-scroll. **Board accuracy checks:** `npm run test:operational-board-analytics` (fixtures: in-progress vs team activity attribution, impediments) and `npm run verify:operational-board` (live Jira + invariant reconcile — also flags assignee ≠ Tech Owner on in-progress tickets).

### Tech Owner vs Assignee

Jira custom field `customfield_10193` (**Tech Owner**) identifies the developer who actually does the work. The standard **assignee** changes throughout the ticket lifecycle — devs are assigned while in progress, but when they finish they reassign to the CM for UAT/approval. At resolution time the assignee is typically the CM, **not** the dev who built it.

**Rules for analytics attribution:**
- **Recently Completed, Closed Today, Avg Close Time, Throughput, Flow chart (resolved side), Trend comparisons** — always use **Tech Owner** (`customfield_10193`). Filter to NOVA team tech owners so metrics only count dev-team work.
- **In-Progress (carousel cards)** — include when **Tech Owner** (or assignee if Tech Owner unset) resolves to a **NOVA** account (`isTechOwnerNovaTeam`), so queue-only CM assignees do not appear without NOVA ownership.
- **Team Activity, Dev Load Matrix** — use **assignee** (dev is assigned while actively working); matrix already restricts columns to NOVA assignees.
- **Requested / Not Started** — only issues where **`isTechOwnerNovaTeam`** is true (explicit Tech Owner must be NOVA when set; if Tech Owner is empty, assignee must be NOVA). Dev Corner Two still displays **Tech Owner** and **Assignee** columns so viewers see intended dev vs current queue assignee.
- **Backlog by assignee, backlog by component, due-date buckets, component activity, oldest open, aging hotspots, board×component** — count only issues matching **`isTechOwnerNovaTeam`** so TV aggregates stay NOVA-attributed (same helper as Tech Owner resolution: explicit field, else assignee).
- **Landed Today, Net Today** — both filtered by **`isTechOwnerNovaTeam`**. Tickets assigned to non-team members or unassigned with no tech owner do not count toward landed or net.
- **Limbo** — active tickets on the board where **`!isTechOwnerNovaTeam`**: unassigned with no tech owner, or assigned to someone outside the NOVA team. `kpis.limboCount` + `limboTickets: LimboTicket[]` on `OperationalAnalytics`. Dev Corner One KPI strip shows "Limbo" (replaced "Open"). `LimboTicketsTable` component in `src/components/ui/` (not mounted yet).

**NOVA Components** (`customfield_10754`): On NOVA project issues, this field (e.g. ZION, Legacy/Other) is used for Dev Load matrix bucketing and component text in Dev 2 tables when set; if empty, behavior falls back to standard Jira **components** or “No component”. CM/OPRD continue to use standard components only.

**Standard Jira components on NOVA project:** Case Database, Docket Update, Downloader, Interactive Website, NCOA/ACS, Shut Down Service, Static Website, Web Database, Weekly Reports. These overlap heavily with CM/OPRD components. New template-cloned tickets typically have standard Jira components set; older dev-originated tickets (Stories, Tasks) often use only `customfield_10754` or have no component.

The field is fetched as part of `DEFAULT_JIRA_FIELDS` in `jiraService.ts` and typed on `JiraIssueFields` as `customfield_10193: JiraUser | null`. Helpers `getTechOwnerName()`, `getTechOwnerAccountId()`, and `isTechOwnerNovaTeam()` in `operationalAnalytics.ts` centralize access.

### Bug fields (post-rework)

NOVA Bugs now have structured root-cause fields (not yet surfaced on dashboards):

| Custom field | Label | Notes |
|---|---|---|
| `customfield_10197` | Root Cause Analysis | Free text |
| `customfield_10826` | Root Cause Category | Dropdown |
| `customfield_10969` | Bug Introduced By | User picker |
| `customfield_10970` | Bug Introduced Date | Date |
| `customfield_10968` | Avoidance Plan | Free text |
| `customfield_10789` | Actual Results | Free text |
| `customfield_10790` | Expected Results | Free text |
| `customfield_10791` | Frequency | Dropdown/text |
| `customfield_10792` | Stage Found | Dropdown/text |
| `customfield_10793` | User Impact | Dropdown/text |

These are available for future dashboard features (e.g. root-cause trends, bug quality metrics).

### NOVA ticket hygiene

NOVA tickets older than 14 days with no recent updates should be closed periodically to keep metrics accurate (avg age, oldest, open count). A cleanup was performed 2026-02-24 closing 36 stale tickets. If counts drift again, run a similar JQL: `project = NOVA AND statusCategory != Done AND updated < "-14d"` and transition to Done.

### Jira automation REST API (CRUD from terminal)

Automation rules (the "When / If / Then" rules you see under Jira Project Settings → Automation) are managed through the **Automation REST API**, *not* the Jira platform REST API. Reference: `https://developer.atlassian.com/cloud/automation/rest/intro/`.

- **Base URL**: `https://api.atlassian.com/automation/public/jira/<cloudId>/rest/v1` — tenant cloudId for this org is `aa81968a-8fe6-4aeb-8986-3992717fdee3` (also fetchable via `GET <site>/_edge/tenant_info`).
- **Auth**: Basic auth with an **API token** from `.env.local`. **The caller must have global `ADMINISTER` (Jira Admin) permission** — `KYLE_*` is project-admin only (returns 403) so use **`JAMES_*`** for automation CRUD.
- **Core endpoints**: `GET /rule/summary` (paginated list, cursor-based), `GET /rule/{uuid}` (full rule payload), `POST /rule` (create), `PUT /rule/{uuid}` (full-replace update — body is the same `{rule, connections}` shape as GET), `POST /rule/{uuid}/enable` / `/disable`.
- **Smart-value assign gotcha**: `assignType: SMART_VALUE` with `|default` pipes (e.g. `{{issue.customfield_10194.accountId|<fallback-id>}}`) is flaky in practice — if the field is empty the assign silently unassigns the ticket. Use two explicit `jira.issue.assign` ACTIONs gated by JQL `conditions: [{type:'jira.jql.condition', value:'cf[10194] is not EMPTY'}]` vs `is EMPTY` instead. The COPY helper `{type:'COPY', value:'customfield_10194'}` is the reliable way to assign to whoever is in a user-picker custom field.
- **Tech Owner via `jira.issue.edit`**: set with `operations: [{field:{type:'ID',value:'customfield_10193'}, fieldType:'com.atlassian.jira.plugin.system.customfieldtypes:userpicker', type:'SET', value:{type:'ID', value:'<accountId>'}}]`.
- **Helpers in repo**: `scripts/jira/_jiraAuto.mjs` (auth + `getRule`/`putRule` wrappers, Roy/Brandon IDs, custom-field IDs), `scripts/jira/list-rules.ps1` (paginate all rules → `kyleOutput/jira-automation-rules.json`), `scripts/jira/fetch-rule.ps1 -Uuid <uuid> -Label <name>` (dump one rule config), `scripts/jira/fetch-rules-backup.mjs` + `fetch-rules-after.mjs` (before/after snapshots to `kyleOutput/jira-automation-backup|after/`). Always snapshot a rule before mutating so you can PUT the backup body back if anything goes sideways.

## Dev environment

- **Install**: `npm install`
- **Env**: Copy `.env.example` to `.env.local` and fill in values. Do not commit secrets. Optional **SQL Server** keys (`DB_*` for CPT2K16, `PROD_DB_*` for interactive-site prod host **the website SQL server**) match **slack-bot-manager** naming for Website Health / read-only APIs.
- **Website Health env**: Optional `WEBSITE_HEALTH_SITE_MAP_JSON` (`[{ "siteKey": "...", "websiteDbName": "...", "cleanClaimsDbName": "..." }]`) for multi-site checks; optional `WEBSITE_HEALTH_DEFAULT_2K16_DB` fallback and `WEBSITE_HEALTH_TEAMS_WEBHOOK_URL` for discrepancy-only Teams alerts.
- **Dev server**: `npm run dev` — runs build-time scripts then starts Next.js on port **3333**.
- **Build**: `npm run build` — same scripts then production build.
- **Lint**: `npm run lint` (ESLint; type-aware rules on `src/**`).
- **Typecheck**: `npm run typecheck` (`tsc --noEmit`, ~3s) — faster than `npm run build` for small `src/` edits; still run `npm run build` before finishing when build/codegen paths may be affected.
- **SQL connectivity check**: `npm run test:sql` — loads `.env.local` and probes `DB_*` (CPT2K16) and `PROD_DB_*` (interactive-site prod) with a read-only query; run from a machine/VPN that can reach both hosts.
- **`GET /api/cursor-analytics`** (default): reads **`data/cursor-analytics/cursor-analytics-summary.json`**, rebuilt from **`data/cursor-analytics/csv/*.csv`** on **`npm run dev`** / **`npm run build`** (`predev` / `prebuild`) and **`npm run cursor-analytics:regen`**. Override with **`CURSOR_ANALYTICS_SUMMARY_JSON`**. **Entra auth (NOVA-3131)**: **`ENTRA_TENANT_ID`**, **`NEXT_PUBLIC_ENTRA_CLIENT_ID`**, **`CURSOR_ANALYTICS_SESSION_SECRET`** required — middleware protects **`/cursor-analytics`** and **`/api/cursor-analytics/*`**; login at **`/cursor-analytics/login`** via MSAL; permission **`dashboard.cursorAnalytics.view`**. Misconfigured/missing env **fail closed** (503/redirect). **Team Admin API** (opt-in): **`includeAdmin=quick`** = live **`/teams/spend`** + **`/teams/daily-usage-data`** only; **`includeAdmin=1`** = quick + merge **billing store** shards (no live usage-event pagination on HTTP). Default monetary mode is **CSV estimate**; **API** mode uses store for **Charged (range)** and hides dollar trend when store coverage is incomplete. **CLI sync**: **`npm run cursor-analytics:sync-billing`** writes **`kyleOutput/cursor-billing-store/`** (`meta.json`, `days/YYYY-MM-DD.json`; override **`CURSOR_ANALYTICS_BILLING_STORE_DIR`**). Shared HTTP layer **`src/lib/cursorAdminHttp.ts`**: ~**18 req/min** (**`CURSOR_ANALYTICS_ADMIN_RPM`**), 429 backoff, ETag disk cache (**`CURSOR_ANALYTICS_HTTP_CACHE_DIR`**). **`npm run cursor-analytics:reconcile-day -- YYYY-MM-DD`** compares store shard vs live pull; **`npm run test:cursor-billing-store`** — merge fixtures. **Enterprise** agent-edits: **`CURSOR_ANALYTICS_AGENT_EDITS=1`**. See **`data/cursor-analytics/README.md`**. Styles in **`CursorAnalyticsDashboard.module.scss`**.

Do **not** run `next dev` (or `next build`) directly without the scripts; slide lists and other generated data can be stale.

### Gitignored local paths (scratch, secrets, exports)

Several **repo-root** paths are intentionally **gitignored** so local testing, analyst output, and secrets never land in production commits. **Default IDE / agent search often hides gitignored files** — if something “should be there” but does not show up in search, read `.gitignore`, open the path explicitly, or list from a shell (e.g. PowerShell `Get-ChildItem -Force <path>`).

Authoritative list is **`.gitignore`**; common entries include:

- **`.env*`** — secrets and local env (never commit).
- **`kyleOutput/`** — local analyst / automation snapshots.
- **`kyleJira/`** — one-off Jira scripts (see `scripts/jira/README.md`).
- **`cursorScripts/`** — local Cursor one-off payloads/helpers.
- **`data/cursor-analytics/`** — **tracked** CSV inputs (`csv/*.csv`) + generated **`cursor-analytics-summary.json`** for **`/cursor-analytics`** / **`GET /api/cursor-analytics`** (rebuilt on `npm run dev` / `npm run build` via `predev` / `prebuild`). See **`data/cursor-analytics/README.md`**. Constants: **`src/constants/cursorAnalyticsPaths.ts`**.
- **`cursor-analytics-new-screen/**`** (except **`README.md`** + **`.gitkeep`**) — legacy **gitignored** scratch for local CSV dumps; use **`data/cursor-analytics/csv/`** for commits / Netlify.
- **`ArchivedReports_TestingArchive/`** — retired bundles / audits.

You may have **additional** gitignored root folders on disk for local experiments; treat `.gitignore` + an explicit directory listing as the source of truth, not repo search alone.

**Secrets and data-exposure policy:** see **[`docs/secrets-and-auth-policy.md`](docs/secrets-and-auth-policy.md)**
— no secret value in code, config, Terraform state, or Jira; Key Vault references only; a route's
response must never exceed what its page actually displays, and a secret is never reachable from a
public route regardless of what the page shows. Read it before shipping or gating a new route.

### Working tree hygiene (agents)

**Do not leave the tracked repo dirty.** Only modify **versioned app/tooling code** when the user asked for a product change. Everything else stays **gitignored** or gets reverted before you finish.

| Kind of work | Where it belongs | Tracked? |
|--------------|------------------|----------|
| Next.js app, dashboards, shared scripts in `scripts/` (reusable verifiers, helpers) | Repo paths as today | Yes — commit when user asks |
| One-off Jira migrations, ticket fixers, automation experiments | **`kyleJira/`** (subfolders `one-off-migrations/`, `diagnostics/` ok) | **No** — never `scripts/jira/` unless promoting reusable tooling |
| Jira rule snapshots, scan output, analyst CSV/JSON dumps | **`kyleOutput/`** | **No** |
| Ad-hoc payloads, per-task Cursor helpers | **`cursorScripts/`** | **No** |
| Local `.ps1` scratch, webhook test JSON, API response captures | **`kyleOutput/`** or **`cursorScripts/`** | **No** |

**Hard rules:**

1. **Never create or edit tracked files** for Jira-only ops, local diagnostics, or throwaway exports — use gitignored folders above.
2. **Do not edit tracked files the user did not ask to change** (investigation-only turns → explain in chat, no diff).
3. **`npm run dev` / `npm run build` side effects** — if prebuild regenerated `data/cursor-analytics/cursor-analytics-summary.json` or `*.generated.ts` without an intentional image/CSV change, **`git restore`** those paths before ending the session; do not commit noise.
4. **Before finishing**, run **`git status`**. Working tree should be clean unless the user explicitly requested commits for real code/docs changes.
5. **Promote to `scripts/jira/`** only when a script is generic/reusable (verifiers, shared helpers). One-offs stay in **`kyleJira/`** even if listed in README examples — document usage in chat or a local note under `kyleJira/`, not by adding paths under `scripts/jira/` in tracked README unless the script was promoted.

See also **`.cursor/rules/working-tree-hygiene.mdc`**.

### Personal data never goes in this repo (public)

**This repository is public.** Everything in it, history included, can be downloaded by anyone.

- **Never commit** class-member, claimant or customer data: names with e-mail addresses, confirmation numbers, SSNs, addresses or phone numbers. That includes analysis exports (CSV, XLSX, JSON) and design source files (`.eps`, `.ai`), which can embed author e-mail addresses.
- Analysis output that holds personal data goes in **`kyleOutput/`** (gitignored), never in `internal-analysis/`. Commit only aggregates: counts, rates, summaries.
- **Deleting a file in a later commit does not remove it.** It stays in public history. On 2026-12-03 two NOVA-1403 CSV exports and two `.eps` files with embedded e-mail addresses were found in history, and the only way to remove them was to replace the whole repository.
- **CI checks this:** `node scripts/check-no-pii.mjs` (workflow `PII guard`) fails a pull request when a tracked file holds 10 or more e-mail addresses outside `cptgroup.com`, or any SSN-shaped value, and fails on any tracked `.xlsx`, `.xls`, `.eps` or `.ai` file. Run it locally before you push. If it flags a file, remove the file from the commit. Do not raise the threshold to make it pass.
- **Known limits.** The check reads files at the pull request's head as plain text. It cannot see inside zipped formats (`.docx`, `.zip`, compressed PDF streams) or UTF-16 text, and it does not scan history: a push from a clone made before 12/3/2026 would bring the removed data back without failing it. It flags only when it can see 10+ outside addresses, so a smaller export passes. These limits are why the rule above matters more than the check.

## Build-time scripts

These run automatically before `dev` and `build`:

- `node scripts/cursor-analytics/summarize-cursor-exports.mjs` — reads **`data/cursor-analytics/csv/*.csv`**, writes **`data/cursor-analytics/cursor-analytics-summary.json`** (via **`predev`** / **`prebuild`**; same as **`npm run cursor-analytics:regen`**).
- `scripts/generate-conference-slides.js` — reads `public/backgrounds/conference-room/`, writes `conferenceBackgroundSlides.generated.ts`.
- `scripts/generate-julies-background-slides.js` — reads `public/backgrounds/julies-unicorns/`, writes `juliesBackgroundSlides.generated.ts`.
- `scripts/generate-jackies-background-slides.js` — reads `public/backgrounds/jackies-cute-backgrounds/`, writes `jackiesBackgroundSlides.generated.ts`.

Add/remove images in those folders and re-run `npm run dev` or `npm run build` to refresh. Generated `.generated.ts` files are committed. All background image folders live under `public/backgrounds/`.

## Jira automation tooling

Scripts for editing Jira automation rules via the Atlassian Automation REST API live in `scripts/jira/`. See **`scripts/jira/README.md`** for the full how-to: auth requirements (James's token — global **Administer Jira** needed, Kyle's token returns 403), endpoint cheat sheet, the IF/ELSE block pattern we use for conditional assigns (`jira.condition.container.block` + `jira.condition.if.block`), and shape gotchas that silently no-op on the API (e.g. `SPECIFY_USER` with `assignee.type: "COPY"` does nothing — use `assignType: "SMART_VALUE"` + `{{issue.customfield_X.accountId}}`; `jira.issue.edit` must use `operations[]` not `fields{}`).

Keep generic tooling in `scripts/jira/` (helpers, verifiers, the if/else pattern scanner) and one-off migration/diagnostic scripts in `kyleJira/` (gitignored). Always `node scripts/jira/backup-rules.mjs <uuid>:label` before editing — snapshots land in `kyleOutput/jira-rule-backups/`.

## CPT2K16 CleanClaims SSN audit & encryption (completed 2026-05-26)

Operational work on **CPT2K16** `dbo.CleanClaims` — **not** part of the Next.js app. Jira: **[NOVA-2451](https://cptgroup.atlassian.net/browse/NOVA-2451)** (audit) · **[NOVA-2454](https://cptgroup.atlassian.net/browse/NOVA-2454)** (remediation). Both **Done**. Artifacts and one-off scripts live in **`cursorScripts/jira/`** and **`kyleOutput/`** (gitignored), not in this repo.

### Scope

- Scan every online case DB with `dbo.CleanClaims` and every column whose name contains **`ssn`** (e.g. `SSN`, `W9SSN`, `Rep1SSNOrTaxID`, `W4SSN`).
- **Audit heuristic (plaintext)**: non-empty, no letters, exactly **9 digits** after removing dashes/spaces.
- **Encrypted (production)**: **35-character hex** from `TestOptOut.dbo.uspGetCryptedSSN` on linked server **`cptsql20\sqlexpress`**.
- **Do not use** `CPTMaster.dbo.EncryptSSN` (legacy; wrong format).

### Encryption pipeline (legacy downloader pattern)

| Step | Where | API |
|------|--------|-----|
| Encrypt | CPT2K16 → linked server | `[cptsql20\sqlexpress].TestOptOut.dbo.uspGetCryptedSSN` — `@SSN` in, `@xSSN` out (35-char hex) |
| Decrypt (verify) | Case database on CPT2K16 | `TestOptOut.dbo.uspGetSSN` — `@Crypt` in, `@SSN` out (must run in **case DB** context, not only via linked server) |

Auth: `DB_*` in `.env.local` (`DB_SERVER=CPT2K16`). Jira updates: `KYLE_EMAIL` + `KYLE_JIRA_TOKEN`.

### Remediation rules (strict)

- **Only update**: target SSN column + set **`SSNEncryptedFix = 1`** on `dbo.CleanClaims`. No other columns.
- Add **`SSNEncryptedFix` BIT** on remediated databases only (idempotent DDL).
- Gate updates on **column still plaintext** (row-level marker must not block other `*ssn*` columns on the same row).
- Widen columns narrower than **50** chars before encrypting (e.g. `Rep1SSNOrTaxID` was `varchar(30)`; ciphertext is 35 chars).

### Results (2026-05-26)

| Measure | Count |
|---------|------:|
| Initial audit plaintext cells (all `*ssn*` columns) | 4,389 |
| Encrypted (real SSNs) | ~4,331 |
| Remaining plaintext after re-audit | 58 |
| Likely real SSN in remainder | 0 |

**58 placeholders** — `000000000` (56), `900000000` (1), `842000000` (1). **`uspGetCryptedSSN` returns the same 9-digit input** (proc refuses invalid SSNs). This is **stored-procedure behavior**, not an app/script bug. Do not write 9-char values as if encrypted. Optional future work: NULL/sentinel cleanup (separate ticket).

### Audit KPIs (recommended)

Report separately:

- **Actionable plaintext** — 9-digit values the encrypt proc accepts (should → 0 after remediation).
- **Placeholder plaintext** — all-zeros, invalid area (000/666/9xx), encrypt-proc refused patterns (expected residual).

### Re-audit

Re-run a full CPT2K16 scan with the same plaintext heuristic after bulk encrypt. Expect **~0 actionable** and **~58 placeholder** unless new data is loaded.

## Code layout

- **Paths**: Use `@/` for `src/` (e.g. `@/components/ui/...`, `@/styles/...`).
- **App**: `src/app/` (Next.js App Router), `src/app/layout.tsx`, routes under `src/app/tv/...`.
- **UI**: `src/components/pages/` (page-level dashboards), `src/components/ui/` (reusable pieces e.g. `BackgroundSlideshow`, `JiraMeterChart`, `TextScroller`, `CornerInfoCard`, `TrendBadge`, `KpiStrip`, **`DevCornerSlideHero`**). **Dev Corner Two** slide titles use `DevCornerSlideHero` with theme-driven tokens from `variables.scss`: `--slide-hero-bg`, `--slide-hero-pill-bg`, `--slide-hero-pill-border` (all derived from `var(--primary-color)` — no per-theme duplicate; switching theme updates primary and the hero automatically). Do not hardcode hex colors in slide headers; use these variables or `rgba()` approximations of `var(--primary-color)` (no `color-mix` — see Samsung TV convention below).
- **Charts**: `src/components/charts/` — **presentation-only** chart components named by **purpose** (e.g. `OpenClosedAvgHoursByAssigneeRadarChart`, `OpenedClosedFlowBarChart`, `HorizontalBarChart`, `GanttChart`). Each accepts only a typed `data` prop; no store, no JQL, no wrappers (Card/Panel). Chart data types live in `src/types/charts/`. Mappers in `src/utils/chartDataMappers.ts` convert analytics into these types. Pages get analytics from the store → call the mapper → pass result to the chart; **wrappers and layout stay on the page**.
- **State**: Zustand stores under `src/stores/`. Data fetching and JQL live at API/store level; chart components never fetch or transform raw analytics.
- **Jira API**: Uses **v3 REST API** (`POST /rest/api/3/search/jql`) with cursor-based pagination (`nextPageToken`, `isLast`). V3 does **not** return `total`; the service auto-paginates up to 1000 results (10 pages × 100). Auth: Basic with `KYLE_EMAIL` + `KYLE_JIRA_TOKEN` from `.env.local`. **Changelog API**: `GET /rest/api/3/issue/{key}/changelog` fetches status transition history; used to extract exact dates when CM/OPRD tickets transitioned FROM "New" (when work landed on dev team). Route: `GET /api/jira/transitions?keys=CM-123,CM-456`. **Worklog API**: `GET /rest/api/3/issue/{key}/worklog` for time tracking; JQL `worklogDate >= startOfDay() AND worklogAuthor in (...)` finds issues. Route: `GET /api/jira/worklogs-today?accountIds=id1,id2`. Polled via `useWorkHoursToday` hook (10-min interval).
- **API**: Client calls go through `src/services/api/` – `apiClient` (fetch wrapper), `jiraSearchClient` (Jira search via `/api/jira/search`, transition dates via `/api/jira/transitions`). **Public routes return display fields only** (see README "What the public routes return": `services/jira/displayIssue.ts` allowlist, `transitions` board-only with a 50-key cap and a cache, no Teams post (the alert was removed), deploy-status without `tokenUsed`/`deploymentsDiag`). **`/api/jira/search` runs only server-defined named queries** (`jiraSearch('<name>', ...)`; names in `src/constants/JIRA_NAMED_QUERIES.ts`, JQL in `src/services/jira/namedQueries.ts`) — it refuses raw `jql`. New widget query = add a name + its JQL; `npm run test:api-route-hardening` asserts every name. `/api/salesforce/query|discover` are 404 unless `SALESFORCE_DEBUG_ROUTES_ENABLED=true`; `POST /api/jira/website-health-ticket` needs `WEBSITE_HEALTH_TICKET_SECRET` (see README). Fine-tuned Jira calls in `src/services/api/endpoints/jira/`. **Salesforce**: read-only server-side `salesforceService.ts`; see `docs/salesforce-*.md`.
- **Styles**: `src/styles/` — `variables.scss`, `base.scss`, `utilities.scss`, `themes/*.scss`; orchestration in `src/app/main.scss`. Theme is driven by `data-theme` on `<html>` and theme variables; avoid inline styles for theme-driven UI when possible. **Architecture (mirrors `cpt-internal-tools`, 2026-04-20):** `base.scss` is the **single source of truth** for PrimeReact structural / behavioural / layout overrides (Card, DataTable, Dialog, Button, Calendar, MultiSelect, SelectButton, Toast, Tag, Skeleton, ProgressSpinner, Message, …) — every override reads from `var(--…)` tokens. `themes/*.scss` are **palette-only** (override the variables; no structural selectors). The old `primereact-overrides.scss` file is **decommissioned** — do not recreate it; add new component overrides to `base.scss` and new palette knobs to `variables.scss` + each theme file. **ProgressSpinner** stroke uses `--progress-spinner-color` (Prime class names `p-progress-spinner-*`, defined in `base.scss`). **Button icon ↔ label gap** is driven by `--button-icon-gap` (applied as flex `gap` on `.p-button`; icon-only buttons zero it).
- **Cursor (versioned)**: `.cursor/rules/*.mdc` and `.cursor/skills/**` are committed (see `.gitignore`); other `.cursor/*` entries remain local-only.

## TV routes and dashboards

- **Router**: `src/components/pages/TVDashboard/TVDashboard.tsx` — by `roomName`: `dev-corner-one` → `DevCornerOneDashboard`; `dev-corner-two` → `DevCornerTwoDashboard`; `trevor` → `TrevorDashboard`; `conference-room` → `ConferenceRoomDashboard`; `jackie` → `JackiesOfficeDashboard`; `julie` → `JuliesOfficeDashboard`; `github-activity` → `GithubActivityDashboard`. Route slugs match the dashboard/person name.
- **Website Health**: `/website-health` is intentionally **not a TV dashboard**. It is the only planned mobile-first/responsive dashboard for desktop/laptop/phone usage.
- **Website Health data intent**: read-only discrepancy checks between website `Submissions` on `website-sql-host` and mapped 2K16 `CleanClaims` rows; source scope requires `DateReceived IS NOT NULL`, excludes test IDs `2000000-2000039`, excludes `@cptgroup.com` emails, and includes same-day rows only through **5:15 AM** (later same-day submissions are excluded until next downloader window).
- **Website Health API**: `GET /api/website-health?sinceDays=...` for scan summaries, `POST /api/website-health` (`{ sinceDays, notify }`) for on-demand scan + optional Teams alert (refreshes active-case list), and `GET /api/website-health/site?siteKey=...&sinceDays=...` for on-demand missing-row details.
- **Website Health submission report** (`POST /api/website-health/submission-report`): per active site, **Submitted today/yesterday** counts are website `Submissions` only (same in-scope rules as the main scanner, including the 5:15 “today” slice). **Downloaded today/yesterday** counts are those rows that also appear in 2K16 `CleanClaims` using the same online filter as the main compare.
- **Website Health active cases source**: `CPTMaster.dbo.OCPAutomation` (`Active = 1`) on CPT2K16. Use `CaseName` for UI label, `WebServerDBName` for website DB (`website-sql-host`), and `SQLName` for 2K16 clean-claims DB. Do **not** assume `_SQL` suffix derivation only; active-case exceptions exist.
- **Website Health active-case caching**: in-memory TTL cache for active mappings (`WEBSITE_HEALTH_ACTIVE_CASES_TTL_MIN`, default 20). Optional override DB name: `WEBSITE_HEALTH_ACTIVE_CASES_DATABASE` (default `CPTMaster`).
- **Website Health home tile**: On **production** builds (e.g. Netlify), the `/` grid **hides** the Website Health card; **`next dev`** (local port 3333) **shows** it. Set **`NEXT_PUBLIC_WEBSITE_HEALTH_HOME=1`** (or `true`) in deploy env to show the tile on a published site.
- **Routes that are off by default** (server env, exactly `true`, never `NEXT_PUBLIC_*`): `WEBSITE_HEALTH_ROUTES_ENABLED` for `/api/website-health` and its sub-routes (set it in `.env.local` to use the Website Health page locally); `SALESFORCE_DEBUG_ROUTES_ENABLED` for `/api/salesforce/*` and `/api/sf/*`. `POST /api/webhooks/github` needs `GITHUB_WEBHOOK_SECRET`, or it refuses every delivery.

### GitHub webhooks (receiver + TV)

- **GitHub “Payload URL”** must be your deployed app: **`https://<host>/api/webhooks/github`** — not a Teams Incoming Webhook URL. GitHub sends `POST` with `X-GitHub-Event`, `X-GitHub-Delivery`, and (if you set a secret) `X-Hub-Signature-256`. Teams webhooks expect different JSON; use Teams only as an optional **mirror** after our route processes the event.
- **Env**: `GITHUB_WEBHOOK_SECRET` — same value as GitHub’s webhook secret (HMAC SHA256 verification). **`GITHUB_WEBHOOK_CPT_GROUP`** — optional Microsoft Teams Incoming Webhook URL; we POST a short `{ "text": "..." }` line per delivery (failures do not fail the webhook).
- **Cache**: in-memory ring buffer (`GITHUB_WEBHOOK_CACHE_MAX_EVENTS`, age prune in `src/lib/githubWebhookCache.ts`). On serverless, cache is **per instance** and resets on cold starts — fine for a TV feed of recent activity.
- **TV** `/tv/github-activity`: carousel **30s × 3 slides + 120s** on the feed slide; polls **`GET /api/webhooks/github`** every **`GITHUB_ACTIVITY_POLL_INTERVAL_MS`** (60s). Same hard page reload as other TVs via `usePageAutoRefresh` + `getPageReloadInterval()`.

### GitHub Actions — CD deploy status (Dev Corner Two)

- **Env** (deploy status / Actions API): **`GITHUB_APP`** first (installation token from `GITHUB_APP_ID` + `GITHUB_APP_INSTALLATION_ID` + `GITHUB_APP_PRIVATE_KEY` — org install on CPT-Group; numeric IDs live only in `.env.local` / Netlify — **never commit the values**, Netlify secrets scanning fails the build if they appear in repo/docs) → **`GH_MASTER_PAT_KYLE`** → **`GH_ROY_PAT_MASTER_CLASSIC`** → **`GITHUB_TOKEN_3`** → **`GITHUB_TOKEN_2`** → **`GITHUB_DEPLOY_READ_TOKEN`** (any subset may be set; server only; never `NEXT_PUBLIC_*`). Prefer the org GitHub App over personal classic PATs. Tokens with core rate-limit remaining under 50 are skipped (including the last PAT — never burn 0/5000). Classic PATs share the **5000/hr core budget per GitHub user**; once a user is exhausted, other env vars for that same account are skipped (`GH_MASTER_PAT_KYLE` and `GITHUB_DEPLOY_READ_TOKEN` are both Kyle/`XYIAN`; Roy’s classics share `Afro104`). App installation tokens use a separate budget. If a token hard-fails (rate limit, 401, 403, **404**, bad credentials) or Deployments is degraded, the route **advances** to the next **different-user** token. When every user budget is empty, serve stale cache or a clear 503 — do not paint rate-limit text on every card. Tokens need **`actions:read`** on the monitored repos (and **`repo`** if private). **`GET /api/github/deploy-status`** calls the GitHub REST API for monitored workflow IDs in **`GITHUB_DEPLOY_WORKFLOW_MONITORS`** (`src/constants/GITHUB_DEPLOY_MONITORS.ts`). Lane assignment uses **`GITHUB_DEPLOY_LANE_WORKFLOWS.ts`**: standardized repos (AZF, EF migrations, internal-tools) map **Dev** to Dev Fast primary, **Tst** to TST Build primary, **Stg/Prod** to Deploy Version, with active Deploy Version on `development` allowed to surface as In Progress. Local probes: **`npm run test:github-deploy-tokens`**, **`npm run test:deploy-lane-mapping`**, and live **`npm run verify:deploy-lane-mapping -- <repo-slug>`** (uses `gh api` + `gh run list` against the same lane picker as the TV cards; reads `.env.local` for REST fallback).
- **Dev Corner Two** GitHub slide (`GithubDeployStatusSlide`): **`MeterGroup`** summary strip (idle OK / running / attention; shimmer + opacity pulse on `.p-metergroup-meter-container::after`, respects `prefers-reduced-motion`), reusable **`GithubDeployRepoCards`** — 2×2 **PrimeReact Card** grid (equal-height rows filling the left column) for the four main deploy pipelines (Azure Functions API, internal tools SWA, NuGet publish, EF migrations): each card shows **owner/repo**, **run id**, **branch**, workflow title (multi-line), **started / finished or elapsed** timestamps, **duration**, and GitHub workflow id; and right-side **Timeline** of recent runs across monitored repos. **Temporary (2026-03):** the left-column **DataView** “Recent actions” feed is removed; restore from the comment in `GithubDeployStatusSlide.tsx` if needed. Cards use **Tag** status, indeterminate **ProgressBar** when a run is active (track/fill: **`--github-deploy-progressbar-track-bg`** / **`--github-deploy-progressbar-fill`** in `variables.scss` + theme files), compact padding for TV, left-border health cues (green/yellow/red), and link to the run. Timeline/status spacing is tuned with an opposite-column status label. Timeline uses **`useAutoScroll`**. API includes `recentRuns` per monitored workflow so history widgets can render without extra GitHub calls. Repo color coding is theme-driven via `--github-repo-*` tokens in `variables.scss` + theme overrides (dark-synth/dark/light/ms-access). Helpers in **`githubDeployDisplay.ts`**. Polls every **`GITHUB_ACTIVITY_POLL_INTERVAL_MS`** (60s). Not the same as the webhook delivery feed on `/tv/github-activity`. **Timeline typography** uses **`--content-text-size`** (global TV/card scale) and **`--github-deploy-timeline-*`** derived from it in `variables.scss`. **`--github-deploy-timeline-meta-color`** tints only the **branch · time** line under the run title (neon pink on **dark-synth**; per-theme elsewhere). The **left column** status labels (SUCCESS, IN PROGRESS, etc.) use **semantic colors** (green / yellow / red / orange) via `deployTimelineOppositeKind()` — not the meta pink. **Repo cards**: header status **Tag** has subtle pulse/glow (faster pulse on failure); footer **ticker** replaces the Open run button for TV; top **MeterGroup** shimmer is slow for readability.

### Dev Corner physical layout and dashboard philosophy

Dev Corner One and Two are TVs **side-by-side** in the 2nd-floor office, near the entrance and break room. Other departments walk by daily.

- **Dev Corner One (LEFT TV)** — **Developer-focused**. Closest to the dev desks. Single-view layout:
  - KPI strip: **Limbo** (unattributed active tickets), Landed Today, Closed Today, Net, Avg Close Time, Throughput Ratio.
  - Middle left: **Work Hours Today** — horizontal bar chart showing hours logged today (Pacific time) in fixed order **Kyle → Roy → James → Brandon** (`NOVA_CORE_DEVS_ACCOUNT_ID_ORDER`). Uses `useWorkHoursToday` hook (10-min poll). Data from Jira worklog API via `/api/jira/worklogs-today`. **Known Chart.js quirk (left alone for now):** when the panel is short / browser zoomed in, category **y tick labels can disappear** while bars still render — Chart.js default `ticks.autoSkip: true` skips overlapping labels. Fix later (Tizen-safe): set `scales.y.ticks.autoSkip: false` on `HorizontalBarChart` (optionally slightly smaller `font.size` in px). Do **not** try CSS `rem` / `nowrap` — labels are canvas ticks, not DOM. TV workaround: zoom out so all four names fit.
  - Middle right: Component Activity table (per-component: open, today, this week).
  - Bottom: NOVA Team Activity panel (`NOVA_CORE_DEVS` cards in the same Kyle → Roy → James → Brandon order, with in-progress + To Do ticket chips). Carlos stays off these panels via `NOVA_CORE_DEVS_EXCLUDED_ACCOUNT_IDS`.
  - Scoped to NOVA team; component `ComponentActivityPanel`, `TeamActivityPanel`, `ThroughputPanel`.
- **Dev Corner Two (RIGHT TV)** — **Company-facing**. Visible to non-dev employees. Carousel slides and dwell times are configured in **`devCornerTwoSlides.config.ts`**: each slide has **`enabled: true | false`** and **`durationMs`** (e.g. **25s** for Jira slides, **300s** for GitHub). Only enabled slides are mounted and rotated; order is fixed in that file. **`DEV_CORNER_TWO_FIXED_SLIDE_INDEX`** pins a **0-based index among enabled slides only** (e.g. `0` when GitHub is the sole enabled slide); `null` = auto-advance.
  - **In-Progress** ticket cards (card grid with key, summary, status, assignee, age); keys starting with `NOVA-` use the same nova accent styling as Dev 1 chips.
  - **Recently Completed** table (last 7 days, **Completed by** = Tech Owner, filtered to NOVA team devs); `NOVA-` rows highlighted.
  - **Requested** — Not Yet Started table (**Tech owner** + **Assignee**); `NOVA-` rows highlighted.
  - **Completions by developer** (`CompletedByDevSlide`): per NOVA team member, tickets completed **today** and **earlier this week** (Mon–Fri window through today, from `resolvedLast14`; excludes today’s keys in the “earlier” list). Developer name + Today/Week header row is **sticky** within the slide scroll.
  - **GitHub — CD deploy status** (`GithubDeployStatusSlide`): **`GET /api/github/deploy-status`** (Actions API; token chain `GITHUB_APP` → `GH_MASTER_PAT_KYLE` → `GH_ROY_PAT_MASTER_CLASSIC` → `GITHUB_TOKEN_3` → `GITHUB_TOKEN_2` → `GITHUB_DEPLOY_READ_TOKEN`).
  - **Not yet in `devCornerTwoSlides.config`**: **Today** close times by component (`TodayComponentVelocitySlide`); **Developer Load Matrix** (`DevLoadMatrixSlide`) — add entries + render cases in `DevCornerTwoDashboard.tsx` when restoring.
  - KPI strip: In Progress, Completed (7d), Requested, Open (Prod), Open (NOVA). **No total "Open"** — that's on Dev 1 (non-redundancy rule). Prod = CM + OPRD.
  - Components in repo (carousel subset active): `InProgressCardsSlide`, `RecentlyCompletedSlide`, `RequestedTicketsSlide`, `CompletedByDevSlide`, `GithubDeployStatusSlide`; plus **`TodayComponentVelocitySlide`**, **`DevLoadMatrixSlide`** when re-added.

- **Trevor's Screen** — **NOVA-focused, mobile-friendly**. Single-view layout:
  - KPI strip: NOVA Active, In Progress (matches Jira "In Dev"), To Do, Review/QA, Total Open.
  - Top-left: By Board & Component stacked bar chart (CM/OPRD/NOVA with component breakdown).
  - Bottom-left: NOVA Team Load horizontal bar chart (open tickets per dev, sorted descending).
  - Right: NOVA Tickets table (all active NOVA tickets sorted by status, with auto-scroll).
  - Uses `operationalJiraStore` (same data as Dev Corner). No Gantt, no radar, no bar+line.

**Non-redundancy rule**: Dev 1 and Dev 2 must NOT show duplicate data. Each dashboard has unique analytics and views. If a metric appears on Dev 1, it should not also appear on Dev 2.

### Auto-refresh strategy

All TV dashboards use a dual-refresh approach:
- **Soft re-fetch**: Zustand stores poll every 60s and re-fetch if stale. Cache TTL is **time-aware** via `getJiraCacheTtl()` in `JIRA_SHARED.ts`: **20 min during business hours (6 AM–8 PM Pacific)**, **60 min off-hours**. Data updates without page flicker.
- **Hard page reload**: Full `window.location.reload()` on an interval from `getPageReloadInterval()` in `JIRA_SHARED.ts` (2h during business hours, 3h off-hours Pacific) to ensure clean state, clear memory leaks, and pick up deployed code changes. Via `usePageAutoRefresh` hook.

### Analytics dashboards (Dev Corner, Trevor)

Data flow:
```
JQL constants → Zustand store (fetch + cache) → analytics builder → chart data mapper → chart component
```

**Stores** (`src/stores/`):
- `operationalJiraStore` — **Shared by Dev Corner One, Two, and Trevor's Screen** (all read from same `OperationalAnalytics`). Fetches 7 parallel JQL queries + batch changelog for transition dates. Builds `OperationalAnalytics` with KPIs, flow data, backlog, devLoadMatrix, agingBuckets, oldest10, throughputRatio, riskScore, agingHotspots, trendVsPrevious14d, **plus** `componentActivity`, `teamActivity`, `inProgressTickets`, `recentlyCompleted`, `requestedTickets`, `byProject`, `byBoardByComponent`. Dev 1 reads throughput/component/team data; Dev 2 reads in-progress/completed/requested/matrix data; Trevor reads NOVA tickets + board-by-component chart.
- `trevorJiraStore` — Legacy store (still exists but no longer used by Trevor's Screen).
- `jiraNovaStore` — NOVA project analytics (open/today/overdue/done).
- `dev1JiraStore` — Dev Corner One extended analytics (NOVA, last 6 months).
- All stores filter with `filterIssuesNovaMinKey` (NOVA-661+) to exclude legacy issues.

**JQL constants** (`src/constants/`):
- `JIRA_SHARED.ts` — `getJiraCacheTtl()` (20 min business hours / 60 min off-hours, Pacific), max results (1000), Tech Owner field ID.
- `JIRA_OPERATIONAL.ts` — multi-project queries (CM + OPRD + NOVA) with dev-component and status scoping. **"Landed on team"** queries use `status changed FROM "New"` for CM/OPRD and `created` for NOVA. See "JQL scoping rules" above.
- `JIRA_TREVOR.ts` — NOVA team queries (assignee-scoped).
- `JIRA_NOVA.ts` — NOVA project queries (min key 661).
- `JIRA_DEV1.ts` — Dev Corner One queries.
- `NOVA_TEAM.ts` — NOVA team member IDs, display names, ordered list for charts.
- `LOADING_UI.ts` — `LOADING_NOVA_DATA_PLEASE_WAIT` for operational Jira loading spinners (Dev Corner One/Two, Trevor, Operational Jira, Work Hours Today panel).

**Chart data mappers** (`src/utils/chartDataMappers.ts`):
- `toOpenedClosedFlowChartData` — 14-day opened vs closed flow.
- `toBacklogByComponentBarChartData` — backlog by component horizontal bars.
- `toAgingBucketsBarChartData` — aging bucket horizontal bars.
- `toWorkloadByAssigneeChartData` — workload bars per assignee with % of total.
- `toAgingHotspotsBarChartData` — aging hotspot labels + avg age values.
- `toOpenClosedAvgHoursByAssigneeRadarChartData` — radar chart (open/closed/avg hours per assignee).
- `toOpenAndAvgDaysByAssigneeChartData` — bar+line (open count + avg days per assignee).
- `toByBoardByComponentChartData` — stacked bar (by project × component).

**Chart components** (`src/components/charts/`) — all presentation-only, typed data prop:
- `OpenedClosedFlowBarChart` — vertical bar (opened vs closed by day).
- `HorizontalBarChart` — horizontal bars with optional per-bar colors.
- `OpenClosedAvgHoursByAssigneeRadarChart` — radar (3 datasets: open, closed, avg hours).
- `OpenAndAvgDaysByAssigneeBarLineChart` — combo bar+line (open count + avg days).
- `ByBoardByComponentStackedBarChart` — stacked horizontal (project × component).
- `GanttChart` — timeline (start/end dates, progress).

### Slideshow dashboards (Conference, Julie, Jackie)

These dashboards display rotating background images with optional overlays. See "Build-time scripts" for image generation. They use `BackgroundSlideshow` (reusable UI) and `CornerInfoCard` (name badge). Layout: full viewport, no scroll, position-absolute overlays.

## Conventions and rules

- **Samsung TV CSS compatibility**: TV dashboards run on Samsung Tizen browsers (older Chromium/WebKit) that do **not** support `color-mix()`. **Do not use `color-mix()` in SCSS.** Use hardcoded `rgba()` values instead. All previous `color-mix()` lines were removed in v0.1.60; only `rgba()` fallbacks remain. Prefer pre-2020-safe layout (`flex` + margins over exotic `gap`-only assumptions when unsure), canvas helpers without `roundRect` where we already polyfill, and Chart.js options (e.g. `autoSkip: false`) rather than modern CSS for canvas label quirks.
- **Theme and global styles**: Do **not** change theme, color, or global styles unless the user explicitly asks for it.
- **Changelog**: After every completed task, update `CHANGELOG.md` under `[Unreleased]` (Keep a Changelog format; use Added / Changed / Fixed etc. as appropriate).
- **Components**: Prefer functional components and clear, focused components; reuse shared UI from `src/components/ui/` where it fits. For **charts**: name by purpose, not by dashboard; accept only typed data props; put types in `src/types/charts/`, mappers in `src/utils/chartDataMappers.ts`; pages own Card/Panel and layout.
- **Types (ESLint + strict TS)**: Keep TypeScript strict; use proper types for props and store state. **Never use `any`.** Do **not** use `unknown` as a lazy stand-in — use concrete types, **generics**, **typed callback parameters** where library defaults are loose (e.g. PrimeReact row props), discriminated unions, and `satisfies` where helpful. The only acceptable `unknown` is at **untrusted boundaries** (raw JSON, webhook payloads) with **immediate narrowing** (guards, schemas); do not let `unknown` flow through app logic. Repo ESLint: `@typescript-eslint/no-explicit-any` (**error**) and `no-unsafe-*` — run **`npm run lint`** and **`npm run build`** before finishing work.
- **File size**: Max ~300 lines per TSX file. If larger, extract sub-components. Exceptions OK for CSS/SCSS files and analytics builders.
- **Naming**: PascalCase components, camelCase hooks, UPPER_SNAKE_CASE static constants. Barrel exports (`index.ts`) in all library folders.
- **Non-redundancy**: Dev Corner One and Two show unique data — no duplicated panels or metrics between them.

## Pre-commit checklist

Before every commit and push:

0. **Working tree** — `git status` must show only files you intentionally changed for the task. Restore prebuild noise (`cursor-analytics-summary.json`, `*.generated.ts`) if accidental. Move stray one-offs from `scripts/jira/` to **`kyleJira/`**; never commit local JSON/PS1 scratch.
1. **Regenerate background slide lists** — run all three scripts (or just `npm run dev` / `npm run build` which runs them automatically). Images may have been added/removed since last generation.
   ```bash
   node scripts/generate-conference-slides.js
   node scripts/generate-julies-background-slides.js
   node scripts/generate-jackies-background-slides.js
   ```
   Stage the updated `.generated.ts` files along with any new/removed images.
2. **Run `npm run lint`** before considering a task done.
3. **Run `npm run typecheck`** for quick TypeScript verification on `src/` changes (optional when `npm run build` will run anyway).
4. **Ensure `npm run build` succeeds** when touching code that affects the build or generated files.
5. **Run `npm run check:pii`** (this repo is public; see "Personal data never goes in this repo"). Never commit a file it flags.

## Versioning

- Semantic versioning; see "Versioning Rules" in `CHANGELOG.md` (patch / minor / major and max 9 rule).

## Continual learning

- **Capture new conventions**: When a new pattern, convention, or project-specific decision emerges from conversation or code review, add it to this file or to `.cursor/rules/` so future sessions and agents benefit.
- **Persist user preferences**: When the user corrects behavior or states a preference, record it in AGENTS.md or a Cursor rule so it applies consistently.
- **Keep AGENTS.md current**: When the stack, scripts, or layout change, update AGENTS.md so it stays the single source of context for agents.

## Learned User Preferences

- For Jira **issue** ops (search, comments, transitions), Atlassian MCP is fine; for **Automation** rule enable/disable/config, use repo `scripts/jira/` helpers + `.env.local` (**`JAMES_*`** — needs global Administer; `KYLE_*` returns 403).
- Atlassian API token rotation (2026-10): Kyle is revoking an expiring token and already uses a newer one in active repos. On **401/403** or sudden Jira auth failures across CPT repos, treat **stale `.env.local` / deploy secrets** as a first suspect — point to the correct vars (`KYLE_EMAIL` + `KYLE_JIRA_TOKEN`, or `JAMES_*` for Automation Administer) and tell Kyle which repo/host still has the old value rather than chasing code bugs.
- Run routine Jira hygiene via existing skills and promoted scripts (`cpt-jira-stale-ticket-warning`, `cpt-jira-add-component`, `cpt-sr-dev-time-sync`, `enable-move-to-sprint-rule.mjs`, `remediate-move-sprint-orphans.mjs`) rather than ad-hoc tracked one-offs.
- Toggle Dev Corner Code Freeze via **`/code-freeze`** (flip `CODE_FREEZE_ENABLED`, changelog, commit, **push `main`** immediately — no confirmation; say “off” to disable).
- Sync Kyle/James daily hours on **In Dev** tickets via **`/cpt-sr-dev-time-sync`** (`set-in-progress-worklogs-today.mjs`); **always `--apply` immediately** — never dry-run or ask for confirmation; supports absolute hours, **`k:+1` / `j:-0.5` deltas** from today's total, and **21h max/person/day**; **always use a distinct uneven minute split** across destination tickets (**no two worklogs may share the same minutes**; never dump everything on a single “main” ticket); optional **`--keys=`** when the user focuses a set (e.g. ADA + Interactive Site Manager housekeeping); add **`--include-dev-review`** only when the user asks to include Dev Review; use **`adjust-worklogs-today.mjs`** only to trim/scale existing today entries proportionally by ticket.
- When automation rule state is suspect, verify live state with `verify-rule-scopes.mjs` / `list-rules.mjs` — do not trust `scripts/jira/README.md` alone (it can drift from Jira).
- Do not implement product/code changes after an investigation-only answer unless the user explicitly requests it — user reverted unsolicited Team Activity attribution edit.
- When commenting root cause on Jira, post **evidence-backed** findings only — do not ship speculative “likely” causes; gather more proof first.
- Dev Corner One Team Activity **To Do** chips: visible but secondary via `--team-activity-todo-*` theme tokens; **~0.68 opacity** (user corrected ~0.52 as too muted).
- Dev Corner One Team Activity card header: labeled counts **`N IN PROGRESS / M TO DO`** — not a combined open badge or `X / Y open`. **`IN PROGRESS`, not `IN DEV`:** the count is `inProgressCount` = `statusCategory.key === 'indeterminate'`, which spans **In Dev + Dev Review + QA**, so `IN DEV` named one of the three statuses it counts and read as "actively being developed". `In Progress` is that statusCategory's own name, and `STATUS_DISPLAY_NAMES` already maps `In Dev` → `In Progress` for readability.
- Dev Corner One **Work Hours** and **Team Activity** use **`NOVA_CORE_DEVS`** (Brandon included; **Carlos stays excluded** via `NOVA_CORE_DEVS_EXCLUDED_ACCOUNT_IDS` — edit the exclude list, do not empty it when “unlocking” someone). Fixed display order **Kyle → Roy → James → Brandon** (`NOVA_CORE_DEVS_ACCOUNT_ID_ORDER`) for both panels.

## Learned Workspace Facts

- NOVA has two boards: **153** (Scrum — use Agile REST `/board/153/sprint` for active/open sprints) and **516** (kanban — no sprint API; automation transition rules reference this board).
- Operational **NOVA JQL** matches Kanban **board 516 / saved filter 11655**: `(sprint in openSprints() OR issuetype in (board issue types))` — sprint-only scope hid assignee-queue tickets with no active sprint.
- Dev Corner One **Team Activity** / **Work Hours**: scoped to **`NOVA_CORE_DEVS`** (not full `NOVA_TEAM`); in-progress chips bucket by **assignee** (not Tech Owner); **To Do** chips render **after** in-progress chips via `--team-activity-todo-*` tokens — differs from Dev Corner Two in-progress cards (Tech Owner).
- Stale UAT warning JQL is project-wide (`status = UAT`, `duedate < startOfDay()`), not `openSprints()` — overdue UAT tickets often leave the active sprint while still in UAT.
- Dev Corner Two **P2P Go** deploy card: **Dev Fast Deploy** for dev; **CD - Promote** for tst/stg/prod — all on `development`; lane assignment uses **`p2pDeployEnvironment.ts`** promotion-order resolution (GitHub Deployments use `onprem-*`, not branch names). P2P **Stg** from Deployments `onprem-nonprod` accepts **Deploy Version only** — Dev Fast also writes that env and must not light Stg.
- Dev Corner Two **CD Stg/Prod ground truth**: lane tips accept only Deployments linked to **Deploy Version** (`isAcceptableDeploymentForLane` / `getDeployVersionWorkflowIds`) — EF Feature Flag Admin, partition probes, CPTID audit, etc. mint real `stg`/`prd` Environment Deployments for secrets/reviewers but are not CD promotes (waiting env approval on those admin workflows must not light CD lanes). Actions’ blue **`development`** badge is the dispatch **ref**, not the target env (RI-001). Timeline SHA→env is Deploy Version–only. AZF/internal-tools tips were already Deploy Version–clean; EF was heavily polluted (2026-08-24).
- Dev Corner Two **CD deploy cards** watch swim-lane workflows only (Dev Fast / TST Build / Deploy Version / in-flight **TST Auto-Merge** on AZF, internal-tools, EF, NuGet, P2P) — **not** CI, PR auto-merge, Dependabot, or ops/admin workflows; a busy Actions/PR page can look active while the TV stays idle. NuGet is **2-lane** Prerelease/Release (legacy Publish NuGet workflow deleted). Poll: **`GITHUB_DEPLOY_STATUS_POLL_INTERVAL_MS`** 25s + ~20s server cache (webhook activity feed still 60s). **N/A** is reserved for package/npm libs that never deploy — never for empty/failed API data (use **API ERR**); real lanes go Idle only after ~7d with no activity — a recent timestamp with Idle usually means a tip/mapping bug (e.g. GitHub **`inactive`** after success), not true Idle. Deployment status skips superseded **`inactive`** tips (use prior success/failure). In-flight **Deploy Version** overlays the target lane from `run-name` (`Deploy Version - stg|tst|prd`) or job-name env suffix when run-name is missing. Card badge + meter use **lane state only**; orphan monitored CD shows muted **Actions busy** (never a conflicting Queued/In Progress badge). Stg/Prod Deployments fetch **per env** (`?environment=stg|prd`, small `per_page`) so busy lower envs cannot bury recent prod. Expected promotion order is **Dev → Tst → Stg → Prod** (never skip); Idle/OK mismatches across lanes can be tip/mapping bugs or real skipped promotions. When diagnosing lane anomalies, read local **`C:\local_dev\ATLAS\cpt-standards`** (`standards/global` deploy/release + github-actions docs) and account for non-standard deploys gracefully while keeping swim-lane workflows as source of truth. Auth: org GitHub App **`GITHUB_APP`** is primary live (`tokenUsed=GITHUB_APP`); classic PATs are fallback only.
- Jira **platform** audit log (`/rest/api/3/auditing/record`) does not record automation rule enable/disable or config edits; the Automation REST API has no change-history with actor — use each rule's **Audit log** in Project settings → Automation (UI).
- Key NOVA automation **Move Issues to Active Sprint on Transition** (`019d3183-076e-7e15-9fc7-d8bae4831e18`): on Backlog → To Do, move to active sprint; NCOA/ACS component → Jeremy Romero intake, else Roy + Tech Owner.
- Sprint orphan remediation targets NOVA **To Do** + `sprint is EMPTY` (not merely `sprint not in openSprints()` — closed-sprint carryover is intentional).
- **Code Freeze** (`src/constants/CODE_FREEZE.ts`): toggle **`CODE_FREEZE_ENABLED`** (boolean in source — no env/UI switch yet); when true, **`CodeFreezeOverlay`** wraps **Dev Corner One and Two only** (other TV rooms unchanged) — locks `data-theme="code-freeze"`, snowfall/frost visuals, and a periodic full-screen CODE FREEZE notice (default every 30 min, visible 5 min). Flip the flag, commit, and deploy for TVs to pick it up. Skill: **`/code-freeze`** (`.cursor/skills/code-freeze`) — default invoke sets `true`, updates changelog, commits, and **pushes `main`**; say “off” / “disable” for `false`.
- Dev Corner theme gotchas: (1) Work Hours Chart.js datalabel `textStrokeColor` must use **`--chart-label-stroke`** (defaults to `var(--surface-card)`), never a hardcoded purple. (2) Deploy-card footer ticker: always bind **`--github-deploy-footer-ticker-text: var(--text-color)`** (≥3:1 vs ticker bg; never `headerBg` / surface tones — dark themes went ~1:1 / invisible); fix via `node scripts/fix-github-deploy-ticker-contrast.mjs --write` after theme regen; hard-refresh TVs after theme SCSS changes.
