# Secrets handling and data-exposure policy

Written after a leaked Entra client secret (func-mulesoftservicecloud-prod, keyId `2d218b69`,
deleted 2026-11-26) was found in multiple places — the live app setting, the prd Terraform state,
and committed app-settings export files in `cpt-azure-functions-api` history. This doc states the
policy going forward so the same shape of leak does not repeat, here or in a sibling repo.

## No secrets in code, config, state, or Jira

- **No credential, API key, connection string, or client secret value is ever committed to a repo** —
  not in source, not in a `.env` file checked in by mistake, not in a "backup" or "export" JSON/text
  file, and not in a script's inline default. If a value must exist locally, it belongs in a
  `.gitignore`'d file (see this repo's own `AGENTS.md` § *Gitignored local paths*) or your own
  password manager, never a tracked path.
- **No secret value is ever pasted into a Jira ticket, comment, or description.** A ticket may
  reference *where* a credential lives (e.g. "see Key Vault secret `foo-api-key`") but never the
  value itself. Jira's issue changelog can retain the **old** text of an edited description as a
  `fromString`/`toString` history entry, and a comment edit may not be fully erasable either — so
  redacting a leaked value after the fact is not guaranteed to remove it from Jira's own history.
  Treat a secret pasted into Jira as leaked permanently unless Atlassian-side remediation (support
  ticket, admin-level purge) confirms otherwise — do not rely on a simple edit.
- **Terraform state is not an exception.** Even when a resource's `app_settings` (or equivalent) is
  in a stack's `ignore_changes`, Terraform's own `import`/`refresh` can still capture the live value
  into state at read time. A value you never intended Terraform to manage can still end up sitting in
  the state file. Purging or rewriting state is `terraform state` territory — human-only, never run
  by an agent (see this org's umbrella `CLAUDE.md`).

## Key Vault references only

- **Any Function App or Web App setting that holds a secret must be a Key Vault reference**
  (`@Microsoft.KeyVault(SecretUri=...)`), never a literal value typed or pasted into the app setting.
  This applies to Easy Auth's `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET` the same as any other
  credential-shaped setting.
- A setting that still holds a literal is a defect to fix, not a style preference — it means the
  value is readable by anyone with portal/CLI read access to that one resource, with no audit trail
  tied to Key Vault's own access logging.

## A route must never return more than its page displays

**Corrected 2026-12-01 (Kyle, ~12:35 PM PST), replacing an earlier draft of this section that said
"sign-in required on everything."** Kyle's ruling: a **public** page is allowed to exist without
sign-in, and its API is allowed to exist without sign-in too — *"it's allowed to see the data that's
on the screen ... why do we have to gate it when the public stuff is empty."* Gating is not about
whether a route requires a login; it is about whether a route's **response** ever contains more than
what that page's **UI actually renders**.

- **A public (unauthenticated) route is fine when its response is scoped to exactly the fields the
  public page displays — nothing more.** If the page shows a name and a status, the API backing it
  must not also return an email address, an internal id, or any other field the page never renders,
  even if that field "seems harmless." Over-fetching is the defect, not the absence of a login.
- **A secret, credential, or anything genuinely sensitive is never reachable from a public route,
  period** — this is unconditional and does not depend on what the page displays. The "respond with
  only what's on screen" rule narrows exposure for ordinary data; it is not a carve-out for secrets.
- **Sign-in is required exactly when a route's response would otherwise exceed what an unauthenticated
  viewer is meant to see** — i.e. when the data is not meant to be public at all, not merely "not yet
  rendered by this particular page." A route that happens to return more than the current page shows
  needs either (a) its response trimmed to match the page, or (b) a sign-in gate, whichever actually
  reflects what that data is.
- Before shipping a new route, or before gating/ungating an existing one, check what it ACTUALLY
  returns against what its page ACTUALLY renders — do not assume either one from the other's name.
  [PR #41](https://github.com/CPT-Group/internal-dashboard/pull/41) (TV-session gating for the Jira
  routes) is on hold pending this same clarification — check its current state before assuming those
  routes are, or should be, gated.

## If you find a leaked secret

1. Do not re-paste it anywhere, including in a chat message, a ticket, or a PR description — not even
   to report it. Describe it by name, length, or a hash, never the value.
2. Rotate it (or confirm it is already rotated/deleted) before doing anything else.
3. Report where it was found — which repo, which commit, which file or field — so every copy can be
   tracked down, not just the first one noticed.
4. Scrubbing it from a file's *current* content does not remove it from git history or Jira's
   changelog. Treat those as separate problems needing their own remediation plan.
