# Changelog

## 2.15.1 — 2026-12-31 — Technician portraits

- Show technician portraits, initials and a “You” label when assigning a new ticket, changing the owner or updating several tickets.
- Return an optional avatar URL in the existing assignee list. The same named identity and individual opt-in checks apply to photos. No database changes.

## 2.15.0 — 2026-12-31 — Ticket workspace

- Edit the title in place. Keep the activity timeline and common actions in view while managing details, hierarchy and checklist items.
- Keep note and time drafts while switching tools. Warn before leaving unsaved work, preserve failed entries and confirm file and time deletion.
- Show recent activity first with type filters, note visibility and revision history. Refresh time totals and entries from the same timeline.
- Link existing child tickets from a parent. The one-level hierarchy and existing permissions still apply. No migrations.
- Handle IMAP disconnect events during mailbox polling so a lost connection cannot bring down ticket operations.

## 2.14.2 — 2026-12-19 — Streamable HTTP for MCP

- Add authenticated Streamable HTTP at `/mcp/http` with endpoint-specific OAuth discovery. Existing SSE clients continue to use `/mcp/sse`. Both transports enforce the same tool permissions. No migrations.

## 2.14.1 — 2026-12-15 — Staff welcome email

- Staff managers can customize, preview and send an HTML welcome email with a plain-text alternative to an active user’s saved address.
- Add the same action to self-hosted MCP. Check the address again before sending and audit the request without recording message content. No migration is required.

## 2.14.0 — 2026-12-15 — Staff and admin workflows over MCP

- Add discoverable, role-aware tools for all 21 admin sections and staff workflows including attachments, personal views, ticket sync, CRM and inventory.
- Use the authenticated staff routes for ticket changes, note visibility and threaded mail. Notes default to internal. Public notes require explicit publication.
- Update OAuth consent, verify sender identities and separate single-job sync from running all jobs.
- Guard coverage with a route inventory, admin navigation checks and authenticated end-to-end PostgreSQL tests. No new migrations.

## 2.13.0 — 2026-12-15 — Project dashboards

- Open Operations → Projects to see ticket progress, checklist completion and the next unfinished step. View a parent ticket's immediate children across projects.
- Filter waiting, overdue and unplanned work without changing the overall totals. Read-only rollups are available through REST and MCP.
- The development server binds to loopback and uses a patched Vite release. Updated the web, API and hosted control plane dependencies.
- Upgrades from 2.12.0 also include the hosted workspace migrations documented under 2.12.1 below. Hosted onboarding remains private.

## 2.12.1 — Hosted workspace access

- Introduce isolated hosted workspaces with an owner, 20 individually signed-in staff seats and explicit attended screen-view grants.
- Accept brokered OIDC sign-in for authorized staff with signed MFA assurance. Google and Microsoft require separately configured identity sources.
- Add expiring staff invitations with recipient verification and ticket-linked attended support.
- Publish workspace-specific permission changes on a private grant feed for Flyw8t reconciliation.

## 2.12.0 — 2026-11-29 — Large ticket attachments

- Admin → Integrations → Attachment storage now has a per-file limit of 1–2,048 MiB. Existing installs default to 25 MiB. The limit covers technician and customer uploads.
- Larger browser uploads use 8 MiB requests, display progress and retry interrupted part writes. Local disk and S3-compatible stores support the same workflow. Files become visible on the ticket after completion. Incomplete sessions expire after 24 hours and are cleaned up hourly.
- The portal names files that exceed the configured size before sending any file bytes. Migration 4 preserves existing attachments and supports the full 2 GiB boundary.

## 2.11.1 — 2026-11-29 — Customer portal fixes

- Customers can submit feedback and mark their tickets as solved. The combined action saves the rating, comment and resolution together. A failed submission preserves the draft, and the customer can see their latest saved feedback when they return.
- Portal access invitations include the latest open request owned by the contact when one exists. The subject names the ticket, and **Open my ticket** signs the recipient in directly to it. Signing in from a ticket link also preserves that destination for its requester.
- General portal sign-in emails continue to open the ticket list. This patch uses the existing database schema.

## 2.11.0 — 2026-11-27 — Project Bearings (minor)

- Ticket previews render Markdown and retain support for rich HTML descriptions.
- Projects group tickets on the Kanban board and in saved views. Their contracts carry
  service expectations and SLA targets. Tickets inherit the contract when assigned,
  and technicians can belong to multiple projects.
- The device inventory shows external references and linked tickets for each device.
  NetViz owns topology, probe enrollment, and device-to-company assignments.
  AnchorDesk pulls that inventory and retains direct reporting for existing probes.
- PostgreSQL migrations `2_project_contracts` and `3_netviz_inventory` add the new
  fields and tables. An upgrade from 2.10.0 preserved existing probe and ticket links.

## 2.10.0 — 2026-09-30 — Sounding Line (minor)

Two things: sync gets a definite answer to *how much* reaches a PSA, and the admin console gets
the redesign the rest of the product already had. Migration `1_sync_scope` is additive. Rolling
back by image swap is not safe after the first 2.10.0 start — restore the pre-upgrade backup.

### Sync scope

"Syncs to a PSA" now has a definite answer: each job owns the tickets it imported, filters by
technician **ID**, sends its filter to the remote, can be previewed before it's enabled, and a
ticket that leaves its scope stops syncing *visibly*. Tickets can also be created in the PSA from
AnchorDesk. Design and decisions: `docs/roadmap-sync-scope.md`. Migration `1_sync_scope`
(additive: ticket ownership/detach columns, `detached` sync state, bypass requests).

#### Added

- **Sync to external PSA** on New ticket, and **Send to PSA** on any local ticket (email tickets
  included): created in Jira (job's project; issue type configurable) or ConnectWise (job's board;
  company by exact name, else the job's default company). The local ticket is created first, so a
  refusal never loses it; sent tickets stay in sync regardless of the job's filter.
- **Technician filters by ID.** Pick people from Jira or ConnectWise in the job editor; matched by
  Jira accountId, or ConnectWise owner and every assigned resource.
- **Preview first run** in the job editor: how many tickets the job would import (Jira approximate;
  an upper bound when some clauses are checked only after fetching).
- **Sync stopped, with a reason.** A ticket that leaves its job's filter gets the change that took it
  out (closed, reassigned), then stops syncing: local copy kept, a timeline note and audit row say
  why, and it resumes automatically if it comes back into scope. Full scans also catch tickets a
  narrowed filter or board move no longer returns.
- **Bypass requests.** Anyone who can edit tickets may ask for a stopped ticket to keep syncing; any
  admin approves or rejects — from the ticket or the queue in Admin → Ticket sync. Admins are
  notified of requests; requesters of decisions.

#### Changed

- ConnectWise pushes the filter's includes (status, priority, company, technicians) into its query
  instead of downloading the whole board and discarding most of it.
- A ticket imported by one job is no longer also reconciled by every other job on the same account.
- Run summaries count tickets that stopped syncing.

#### Fixed

- A ConnectWise technician filter never matched tickets with more than one resource
  (`"jsmith, bdoe"` was compared as one string).
- The ticket header's chips ran under the download/close buttons on phones.

#### Tests

- Backend: the scope decision table, the run-level final-reconcile/detach and full-scan sweep,
  provider push-down and creation, filter explanations, bypass/send route access, and a Postgres
  proof of the ownership backfill. Web: the stopped-sync banner, bypass requests, Send to PSA, and
  New ticket's create-then-send flow. The mobile matrix adds the stopped ticket and New ticket's
  PSA picker.
- `scripts/verify-baseline-upgrade.mjs` now expects migrations after `0_init`: adopting a 2.8.x
  database must keep every pre-existing row value and alter or drop no 2.8 object, then apply every
  later migration. Refusal cases keep their strict whole-row, whole-schema checks.

### Admin console redesign

The admin console gets the same level-up netviz's UI did: one kit, one header, one way to say
"saved" — and an Overview that tells an admin what's actually wrong. Frontend only; no schema or
API change.

#### Changed

- **One kit for every panel** (`components/admin/kit.tsx`): page header with icon and inline
  status, section cards, setting rows, empty states with one next step, status chips that always
  pair color with an icon and a word, skeleton loading, errors with Retry, copy-to-clipboard fields,
  and a console-wide toast replacing per-panel inline alerts. Colors come from the active palette
  only, so all seven themes stay deliberate.
- **`AdminView.tsx` split** from 2,200 lines into a shell plus one file per panel; section
  metadata lives in `admin/nav.tsx`.
- **Navigation.** Desktop rail gains *Find a setting* (matches keywords — "smtp", "sso", "imap").
  Below `md`, a one-line breadcrumb switcher opens the section list in a bottom sheet instead of a
  sideways-scrolling strip of twenty items.
- **Overview.** Keyboard-reachable stat tiles with online meters; **setup readiness** scored from
  the settings the panels already read (outbound SMTP, inbound mailboxes and their last poll, a
  catch-all SLA default, required MFA, attachment storage; SSO and probes as optional), each item
  linking to its fix; activity as a timeline with relative times.
- **Panels.** Users show avatars, sign-in method, MFA state and last seen, and become cards on
  phones; Integrations collapse to one summary row each with Save/Discard only when dirty;
  Authentication gets a floating unsaved-changes bar and copyable redirect/ACS URLs; SLA durations
  read as "4 h / 3 d" with the match order drawn out; Labels get swatches, a live preview, and text
  color chosen for contrast; Mailboxes show health (and the failure reason, not tooltip-only);
  Devices fold IP/MAC under the name; wide tables drop low-value columns on phones.

#### Fixed

- Password reset used `window.prompt`; it's now a dialog with confirmation and a length check.
- Users, probes, mailboxes, SLA policies, labels, mail identities and templates deleted on a single
  click with no confirmation; all now confirm and say what is kept.
- Several mutations (probe/label/identity/template create and delete, device company edits) had no
  error handling — failures were unhandled rejections. All report through the toast.
- The last active admin's role, active switch and delete are disabled up front (the API already
  refused them).
- Secret fields hid their "set — blank keeps it" placeholder behind the label.
- Delete buttons in seven panels, and checklist edit/delete, were icon-only with no accessible name.

#### Tests

- `admin/kit.test.ts` (formatters, contrast, nav search, readiness scoring) and `AdminView.test.tsx`
  (overview readiness, phone switcher search, delete confirmation, password reset dialog).
- The mobile matrix adds Users, Authentication, SLA, Labels, Mailboxes, Mail identities,
  Integrations, Probes, Audit and the section sheet; `mock-api.mjs` gains the fixtures they need.

## 2.9.0 — 2026-09-12 — True Bearing (minor)

Schema application moves from `prisma db push` to versioned, recorded migrations, and the public
surface — README, site, upgrade guide — is corrected to say exactly what AnchorDesk is. No schema
change: `0_init` is the 2.8 schema.

### Changed

- **Versioned migrations.** Compose and Kubernetes run `backend/scripts/apply-schema.mjs`, which
  applies `backend/prisma/migrations/` with `prisma migrate deploy`. An existing 2.8.x `db push`
  install is adopted as `0_init` only after two checks agree: `prisma migrate diff` against the
  frozen `prisma/baseline/schema-2.8.prisma` (tolerating only the two pgExtras-owned
  `ticket_events` indexes), and a catalog check of what that diff cannot see — CHECK constraints,
  the append-only triggers, and each allowlisted index's actual definition. Any other database is
  refused with the differences listed and nothing written; an interrupted adoption is re-verified
  and finished on the next start. Older installs upgrade to 2.8.2 first. (#55, superseding #51)
- **Site and README maturity labels.** ConnectWise Manage is labelled alpha (never exercised
  against a live tenant); Jira Cloud beta; NinjaOne and Datto alpha. The managed-hosting offer is
  withdrawn and replaced by a Pricing section. (#54)
- **`docs/upgrading.md`** — 2.6.0–2.9.0 notes; rollback corrected: an older `db push` image started
  against a newer database drops the newer tables. (#54)

### Added

- `SECURITY.md`, `docs/backup-restore.md` (rehearsed end to end), and the provider identity-probe
  rule in `docs/providers.md` (#45). (#54)
- `backend/scripts/verify-baseline-upgrade.mjs` — 51 checks against real PostgreSQL using schema
  fixtures built by the published 2.7.2, 2.8.0, and 2.8.2 images; runs in the `migration-drift` CI
  job alongside a check that `0_init` is exactly the frozen 2.8 datamodel. (#55)

## 2.8.2 — 2026-08-22 — First Coat (patch)

Phase one of an ongoing UX/quality pass: a shared motion system (`theme.ts`) replaces three
inconsistent, ad hoc transition timings and the one place `prefers-reduced-motion` was honored
(Network's canvas) with a single global rule covering every surface, staff and portal alike. Every
`ButtonBase`-derived control (buttons, icon buttons, list items, menu items, tabs) shares one
hover/press transition; cards, chips, and table rows follow; the notification bell's badge pops on
a live arrival instead of silently updating its count. No schema/API change, no new features.

### Changed

- `theme.ts` — `MuiCssBaseline` reduced-motion override, `MuiButtonBase`/`MuiCard`/`MuiChip`/
  `MuiTableRow` transition tokens.
- `TicketCard.tsx`, `KanbanBoard.tsx` — ad hoc inline transitions replaced with the shared tokens;
  card hover gains a subtle lift.
- `NotificationBell.tsx` — badge pop animation on live arrival, with new test coverage.

## 2.8.1 — 2026-08-22 — Ledger & Log (patch)

Process infrastructure, no behavior change. `docs/dev-process.md` plus three Codex CLI dispatcher
agents (`.claude/agents/codex-{luna,terra,sol}.agent.md`) establish the same Claude-orchestrates /
Codex-implements-and-reviews discipline already proven on two sibling projects, with standing rules
drawn from this repo's own real incidents (the 2.7.2 mocked-`$queryRaw` outage, 2.7.1's empty-state
gap, 2.8.0's note-visibility default, the 1.12.0 email-signature crash). All 24
`RELEASE_NOTES_vX.Y.Z.md` files moved from the repo root to `docs/releases/` (with an index);
`.github/workflows/publish-images.yml` and every relative/absolute link to them updated to match.

### Added

- `docs/dev-process.md` — Codex CLI routing policy and standing rules.
- `.claude/agents/codex-luna.agent.md`, `codex-terra.agent.md`, `codex-sol.agent.md` — dispatcher
  agents for the three tiers.
- `docs/releases/README.md` — index of every release note, newest first.

### Changed

- Release notes relocated from the repo root to `docs/releases/`.
- `.github/workflows/publish-images.yml` reads `docs/releases/RELEASE_NOTES_v${VERSION}.md`.

## 2.8.0 — 2026-08-07 — Access & Signal (minor)

Portal v2: customer access becomes a reviewable, revocable record instead of
an implicit consequence of a matching CRM email, and the ticket conversation
gains a close: feedback, self-solve, and a report to read it back.

### Added

- **Self-registration, reviewed.** `POST /portal/register` always answers
  the same generic accepted response, matched by domain only as a review
  hint, and rate-limited independently by email and IP. Admins work a real
  queue (`GET /portal-registrations`, approve/reject) — approval atomically
  reuses an exact-one existing Contact or creates one on the matched Company,
  and 409s rather than guessing on no match or an ambiguous legacy identity.
- **`PortalGrant`: access as a record, not a flag.** Every grant retains who
  granted it, when, the company at grant time, and an `effectiveFrom`; it is
  revoked and re-issued, never edited, so the history stays legible per
  contact. Signing in with a magic link now requires an active grant —
  previously any Contact with a uniquely-matching email could sign in once
  `portal.enabled` was on. Revoking a grant tears down the contact's live
  portal sessions and unredeemed magic links in the same transaction, so
  access ends immediately, not at next login.
- **Company-wide portal scope, opt-in.** `portal.ticketScope` stays `own`
  (today's behavior) unless an admin selects `company`; a requester then
  sees their company's tickets from their grant's `effectiveFrom` onward,
  plus any ticket they personally opened at any age.
- **Named technicians, two consents.** `portal.technicianIdentity` stays
  anonymous by default; a technician's name/avatar only appear when they
  have also opted in from Account → Portal profile. Avatar URLs are
  HMAC-signed and re-validate both consents on every read — a login email is
  never published.
- **Customer feedback (CSAT) and self-solve.** Requesters can leave a
  positive/neutral/negative rating with an optional comment (immutable —
  staff can read it, never edit or delete it) and, where enabled, mark their
  own ticket Resolved. A solve resolves through any merge tombstone to the
  live target first. `/reports/feedback` and the Reports view's new chart
  show ratings grouped by company.

### Fixed

- **A live safety bug in the note composer.** `POST /tickets/:id/notes`
  derived customer visibility from `noteType` alone; because the composer had
  no visibility control, every staff note silently went out as
  customer-visible and eligible to sync to Jira/ConnectWise. `visibility` now
  defaults to `internal`, and the composer has an explicit, labelled toggle.

## 2.7.2 — 2026-07-29 — The query nobody ran (patch)

Both knowledge-base list endpoints returned **500** in 2.7.0 and 2.7.1:

```
GET /kb/articles?includeUnpublished=true
→ 500 P2010: Raw query failed. Code: `42883`.
  ERROR: function left(text, bigint) does not exist
```

`LEFT(body_text, ${EXCERPT_LENGTH + 1})` binds a JS number, and Prisma sends
that as `int8`. Postgres defines only `left(text, integer)` — there is no
`bigint` overload — so the statement failed at **plan time**, for every caller,
regardless of how many rows it would have matched. `listPublishedForStaff`
(Browse) and `listForAuthors` (Manage) both used it, so the knowledge base had
no working list view at all.

This is the actual reason the knowledge base "didn't work" on a real install.
2.7.1 diagnosed the empty shelf as a discoverability problem and fixed that —
correctly, but it was the second bug, not the first.

### Fixed

- **`LEFT(body_text, …::int)`** in both list statements. The cast is named
  (`EXCERPT_SQL_LENGTH`) with the reason attached, so it does not get quietly
  reverted as noise.

### Fixed — the test that should have caught it

The interesting failure is not the missing cast, it is that a full green suite
reported health while every request 500'd.

- The unit suite mocks `$queryRaw`, which **accepts any string as SQL**. Its
  assertion — `expect(query.text).toContain('LEFT(body_text,')` — proved the
  query was *composed*, never that Postgres would *run* it. A test that can only
  see the SQL it just wrote cannot tell valid SQL from invalid.
- The real-Postgres suite that could have caught it did not cover either list
  function, and was gated behind `KB_POSTGRES_TESTS=1` — so it **never ran in
  CI**. The backend workflow even set `DATABASE_URL` while providing no
  database, which is how the skip stayed invisible.
- Both list statements are now executed against real Postgres, asserting the
  published/draft boundary, the `published: false` filter, and that `LEFT()`
  still truncates. Verified to fail with the original `42883` before the cast and
  pass after.
- **CI runs it.** A separate `postgres-tests` job supplies a Postgres service
  container, kept separate so a runner that cannot provide one fails visibly
  instead of silently skipping.

Audited the rest of the raw SQL for the same class: `date_trunc` receives a
timestamp and `ts_rank_cd`'s normalization argument is an inline literal, so
`left()` was the only site binding a JS number into a type-strict overload.

## 2.7.1 — 2026-07-29 — Drafts you can find (patch)

The first real-install report on 2.7's knowledge base was "the KB doesn't
work." The deployment was fine. The knowledge base was fine. What was broken
was that it told the author nothing true about why their shelf was empty.

Two articles had been written on the homelab install, a day apart. Both were
`internal`, both `published = false`, and both had `updated_at ==
created_at` — written once, never opened again. A new article defaults to a
draft, Browse lists published articles only, and the empty state advised
*"Try different wording or clear the visibility filter"* — advice that could
not possibly help, because nothing was published at all. The shelf looked
broken, so the work stopped. That is the whole bug.

### Fixed

- **Browse no longer hides drafts silently.** For authors it now counts the
  drafts hidden by the current filter and offers a jump to Manage, scoped to
  the same visibility filter as the list so the number always matches what
  Manage will show. Browse itself stays published-only — that is correct for a
  reader. The missing piece was never the listing, it was the reason.
- **The Browse empty state stops blaming the wording** when the real cause is
  that nothing has been published.
- **"Create article" is reachable from both modes**, not only from Manage.
- **The editor says what a draft means before it is saved**, rather than
  leaving the author to discover it by the article seeming to vanish.

### Added

- **`GET /kb/articles?published=`** narrows the author listing;
  `listForAuthors` already supported it. It is **rejected** without
  `includeUnpublished` rather than silently ignored: the staff listing is
  hard-coded to published rows, so honouring it there would answer "only
  drafts" with an empty list that reads as "no drafts exist" — the same class
  of quiet lie this release exists to fix.
- **MCP parity** — `list_kb_articles` takes the same filter, with the same
  refusal.

No schema change, no data migration. Verified at 344px and 360px through the
mobile capture matrix; the mock API learned the new parameter so the harness
count is real rather than faked.

## 2.7.0 — 2026-07-26 — Pass the Flinch Test (minor)

[docs/roadmap-3.0.0.md](docs/roadmap-3.0.0.md) defines 3.0 by one question: *if
a stranger wanted to buy AnchorDesk tomorrow, could we say yes without
flinching?* Three product gaps decided that answer — a **customer portal**,
**reporting**, and a **knowledge base**. After two correctness releases (2.5
sync, 2.6 relations) all three were still at zero.

2.7 crosses all three at once, deliberately breadth-first: shallow
implementations we can now critique, rather than another quarter of design
docs. Plan: [docs/roadmap-2.7.md](docs/roadmap-2.7.md).

"Badly" was allowed to mean sparse and unpolished. It was **not** allowed to
mean lying to the user, skipping RBAC/audit/mobile, or shipping a metric that
looks right and isn't.

### Added — the SLA and event spine

The foundation the rest stands on. Reporting is not a charts feature, it is a
data-modelling one, and the old schema could not answer the questions:

- **`TicketEvent`** — an append-only fact table written by a second subscriber
  on the existing event bus (not a replacement for `audit_log`; both are
  written). Company/team/assignee/priority are **denormalised onto each row**,
  so a report grouped by company reflects the company *at the time* and never
  joins a mutable ticket row to find out.
- **`TicketSlaSnapshot`** — SLA targets frozen at the moment they are promised.
  Previously "did we hit our SLA last quarter?" changed answer when somebody
  edited a policy today, and became unanswerable if they deleted one. Snapshots
  carry no foreign key to `SlaPolicy` on purpose, and **database triggers reject
  UPDATE and DELETE** on both reporting tables — so even a direct `psql` session
  cannot rewrite history. A legitimate re-target appends a new snapshot.
- **`Note.workedAt`** — a work date on time entries. A duration-only entry
  previously knew only when the *note* was written, so a technician could not
  log Friday's work on Monday and a day-spread calendar had nothing to place.
- **Idempotent backfill** from `audit_log`, keyed on `(sourceAuditId, kind)` so
  live delivery and boot-time reconstruction converge on one row. It
  deliberately **does not fabricate historical SLA snapshots** — old policy
  edits were never preserved, so a plausible-looking snapshot would be a lie.
  Older promises stay explicitly unknown.

### Added — reporting and the TIME calendar

- **`/reports/*`** — volume created vs resolved, first-response and resolution
  distributions, SLA compliance, backlog age, per-team and per-technician
  throughput, and time logged by company. Aggregation happens in Postgres.
- **Percentiles, not averages.** Every duration metric reports p50/p90 via
  `percentile_cont`. A mean response time is dominated by outliers and will
  confidently report a healthy desk while half its customers wait a day.
- **Reconstructed history is labelled as such** wherever a window overlaps
  backfilled data — *"Reconstructed events are estimates, not recorded
  history."*
- **TIME calendar** — a technician's day laid out so the **gaps are visible**,
  because unlogged time is what costs money; plus a per-ticket SLA timeline
  showing the frozen promise against what happened. Entries with no start/stop
  are reported as *unplaced* rather than silently dropped.
- **Nine read-only MCP tools**, so an agent can answer "how did we do last
  week" without scraping the UI.

### Added — customer portal

- **Requester sign-in by magic link**, with the requester riding the existing
  `Contact` model as a distinct principal — never a staff `User` with a new
  role. Sessions carry an explicit scope and a database CHECK enforces exactly
  one principal per row.
- **A field allowlist with its own test.** Internal notes, time entries, audit
  history, device links, and sync state cannot reach a portal response, and the
  test fails if a new `Ticket` field starts leaking.
- **Duplicate contact emails fail closed.** Contact email is not unique in the
  CRM, so login refuses unless exactly one contact owns the address — guessing
  would turn a data-quality problem into an authorization decision.
- **Ownership transfer quarantines the ticket** from portal reads: owning the
  row is not proof of entitlement to the prior conversation. Merged tickets are
  hidden from the portal for the same reason.
- Its own slim bundle (~29 kB) on a separate route tree; the staff SPA is
  untouched.

### Added — knowledge base

- `KbArticle` with internal/portal visibility, authored in the existing editor
  through the shared sanitizer, searched with the existing Postgres FTS +
  `pg_trgm` stack.
- **Visibility is safe by construction**: the portal-facing repository
  functions cannot express "internal", hard-code published + portal, and
  re-check before serializing.
- Stable slugs that survive title edits; MCP tools so an agent can find the
  existing answer instead of inventing one.

### Added — the release gate

- **`portal.enabled`, default off**, with an Admin → Customer Portal panel.
  Both the portal and the KB are fully built, but upgrading must never hand a
  shop a live customer-facing surface it did not ask for: without this,
  `requestMagicLink` would issue a sign-in link to any uniquely-matching contact
  in the CRM, and KB portal reads would answer anonymously. Enforced in three
  places, re-checked per request so switching it off takes effect immediately
  rather than at session expiry.

### Fixed

- The optional-extras Postgres test mocked by **call position**, so it broke
  twice in one release as workstreams added required invariants. It now fails a
  statement by identity and lets the required set grow.
- `/time/day-spread` caps its range at 26 hours; its authorization test was
  asserting against a month-long range and failing on the guard before reaching
  the rule under test.
- The portal's KB search mock shadowed the ranked staff search, so staff search
  silently returned portal fixtures.

### Known limitations

Recorded rather than discovered later — see
[roadmap-configurability.md](docs/roadmap-configurability.md) and
[roadmap-portal-v2.md](docs/roadmap-portal-v2.md):

- **Business hours are hard-coded** (09:00–17:00, eight hours) in the unlogged
  time calculation. Labelled as a default, but still an opinion that makes those
  numbers wrong for shops that work other hours.
- **No per-user timezone.** Reports bucket by UTC calendar day, so "today" ends
  at the wrong hour for anyone outside UTC.
- **The portal is v1**: no self-registration, no approval queue, no per-contact
  access grants, and requesters see only their own tickets rather than their
  company's. Designed in `roadmap-portal-v2.md`.
- Technician identity is always anonymous ("Support") to requesters; the
  admin-settable version is designed but not built.

## 2.6.0 — 2026-07-25 — Relations (minor)

Ticket **merge** and **parent/child hierarchy**, on top of the sync correctness
pass that was developed as 2.5 and never shipped separately — this release
carries both. Design notes:
[relations](docs/roadmap-relations-2.6.md) · [sync](docs/roadmap-sync-2.5.md).

### Added — Relations (2.6)

- **Ticket merge, reversibly.** Fold a duplicate into the ticket you are
  keeping: notes (with their time entries), attachments, checklist items,
  children, labels, and device links move to the target. The source is **never
  deleted** — its number is already loose in email subject tokens and external
  references, so it stays a resolvable tombstone (`mergedIntoId` + `mergedAt`,
  status plain `Closed`, adding nothing to the status vocabulary, so Kanban
  columns, saved views, and automations are untouched).
- **Merge is local — it never pushes.** No provider call is made on the merge
  path: not a close, not a comment, not a link. Jira has no merge primitive, so
  any push invented here would be a guess applied to a system we cannot roll
  back. A merged ticket instead **stops reconciling unconditionally**, guarded
  in both `twoWaySync` and the read-only `upsertExternal` inbound path so a
  remote fetch cannot resurrect a tombstone. Its run outcome is `merged`,
  deliberately distinct from `skipped` — a tombstone left alone is the design
  working, and collapsing the two would leave every run permanently degraded.
- **The stop is stated, not implied.** Merging a two-way-synced source, or
  across companies, requires the caller to echo back the warning codes; without
  them the route answers 400 with `requiresAcknowledgement`. The same gate
  applies to MCP, so an agent cannot merge past a warning a human would have had
  to read.
- **Unmerge replays the ledger exactly.** `TicketMerge.undoPlan` records the
  precise note / attachment / checklist-item / child / label / device ids that
  moved, so unmerge restores that and nothing else; anything added to the
  survivor afterwards stays there. A ledger that fails re-validation refuses the
  restore rather than doing half of it.
- **One-level parent/child hierarchy**, enforced twice: under row locks in
  `ticketRepository.setParent`, and by a Postgres trigger created in
  `db/pgExtras.ts` — the repository protects the application path, the trigger
  protects the `psql` session at 2am. A ticket with a parent may not itself be a
  parent, which removes cycle detection entirely. Hierarchy is never pushed or
  pulled.
- **Mail threading follows the merge.** All `imapService` thread-resolution
  paths funnel through `resolveMergeTarget()`, which walks `mergedIntoId` to the
  survivor (chains walked, not path-compressed, so the ledger keeps describing a
  state that exists). Without it, a customer's reply opens correspondence on a
  closed tombstone nobody is watching.
- **Surface.** REST `GET /tickets/:id/merge-preview`, `POST /tickets/:id/merge`,
  `POST /tickets/:id/unmerge`, `GET /tickets/:id/children`, `parentId` on
  `PATCH /tickets/:id`, and `?parentId=` / `?hasParent=` / `?includeMerged=`
  list filters. Per the release invariant, MCP ships in the same change:
  `preview_ticket_merge`, `merge_tickets`, `unmerge_ticket`,
  `set_ticket_parent`, `list_ticket_children`, with `get_ticket` gaining
  `parent` / `children` / `mergedInto`. UI: a merge dialog with target search,
  a preview of exactly what moves, and the acknowledgements as explicit
  checkboxes; a hierarchy panel with parent picker and child progress.

### Added — Sync you can actually trust (developed as 2.5)

- **Jira sync works again.** `/rest/api/3/search` was removed by Atlassian (410
  Gone); migrated to `/rest/api/3/search/jql` with opaque `nextPageToken` paging
  and explicit `fields`. The incremental cutoff now uses **unquoted epoch
  milliseconds** — a quoted literal is reinterpreted in the *account's*
  timezone, which silently skipped hours of updates every run.
- **Bad Jira credentials no longer fail silently.** `/search/jql` answers
  `200 {"issues":[]}` for an invalid or absent token — it degrades to anonymous
  access. Only `/myself` returns 401, so `JiraProvider` verifies identity
  whenever a fetch comes back empty.
- **`Connection` is a first-class record.** Credentials moved off the global
  settings row, so one install can sync several Jira tenants; external ids are
  only unique *within* an account (two sites both have `HELP-1`). Credential
  resolution **fails closed** — a disabled or deleted link never falls back to
  another tenant's account.
- **`SyncRun` is operational truth.** Every attempt records
  success/degraded/error, duration, exact counters, latest issue, and actor,
  including zero-ticket successes and failures before fetch. Starts are
  serialized per external account in Postgres, across backend replicas.
- **Conflicts are an unconditional hold.** Previously a held conflict was
  cleared on the next fetch and the local edit overwritten. Providers declare
  `writableFields`, pushes send only a real delta and are verified against a
  re-read, and one include/exclude filtering vocabulary covers every provider.
- **Ticket sync has one admin home** — Admin → Ticket Sync owns connection
  add/edit/test, editable jobs, filters, manual runs, and run history.
- **Remote error bodies are redacted** before reaching `sync_log`, API
  responses, or logs: a wrong `baseUrl` receives the Basic auth header and can
  echo it back.

### Fixed

- **Unmerge no longer loses labels or device links.** The merge deletes every
  source association but the v1 ledger recorded only the ids *added* to the
  target, so any label both tickets carried was stripped from the source and
  never restored. The ledger (now v2) records the source's full sets; the two
  are used for different purposes — strip from the target what the merge added,
  give the source back everything it had.
- **A merge can no longer be overwritten by an in-flight sync.** The tombstone
  guard is checked once, before the provider round-trip, and the write-back
  compare-and-set matches on `(id, syncRevision)` alone — so a reconcile already
  past that point could stamp the tombstone synced or reapply a remote open
  status over it. Merge now increments `syncRevision`, making any in-flight
  reconcile's write match zero rows.
- **Reciprocal merges can no longer build a cycle.** The survivor is resolved
  before the transaction; under the locks only the *source* was re-checked, so
  A→B and B→A previewing concurrently could both commit. The target is now
  re-checked under the lock and the merge refuses, asking for a fresh preview.
- **Merging a parent into a child ticket is refused with an explanation**
  instead of tripping the one-level trigger mid-transaction.
- **Unmerge validates the ledger against reality.** It locks the tombstone,
  refuses when the ledger names a different target than the ticket is merged
  into, and scopes every restore to the target the rows were moved to — so a
  hand-edited or stale ledger can no longer pull a row away from its current
  owner.
- **Inbound mail resolves merges on the duplicate-recovery path too.** The
  `P2002` branch assigned an existing root ticket without following
  `mergedIntoId`, landing replies on a tombstone.
- **The hierarchy trigger is concurrency-safe.** It read an unlocked snapshot,
  so two direct transactions doing `A.parent := B` and `B.parent := A` both
  passed and committed a cycle. It now locks the prospective parent row.
  Startup validation also allowlists `tgenabled` as origin/always rather than
  merely rejecting `disabled`, so a replica-only trigger is no longer accepted
  as enforcement.
- **"At most one live merge ledger per source" is now structural** — a partial
  unique index created and verified at boot, rather than a schema comment
  claiming a guarantee the non-unique index did not provide.
- **`resolveMergeTarget` no longer fails open quietly** on a long chain or a
  cycle: the cap is raised well above any plausible chain and exhaustion is
  logged loudly, because the value it returns in that case is a tombstone.
- **Unmerge publishes after commit**, not inside its transaction, so subscribers
  cannot observe a restore that then rolls back.
- **Child ticket titles no longer overflow the card** on narrow screens — at
  `xs` the row becomes a column, which sized the `noWrap` title to max-content
  instead of ellipsizing it.
- **The merge dialog explains why Merge is disabled** when the acknowledgement
  checkboxes have scrolled out of view.

## 2.4.2 — 2026-07-19 — Session Replay Telemetry (patch)

Opt-in OpenReplay session recording for the web client, disabled by default.

### Added

- **Runtime-configurable session replay.** The web-client image ships a
  `/openreplay.js` placeholder that records nothing. When the container sets
  `OPENREPLAY_PROJECT_KEY` (plus optional `OPENREPLAY_INGEST_POINT` for
  self-hosted backends and `OPENREPLAY_TRACKER_URL` to pin the bundle), an
  entrypoint script rewrites it into a live OpenReplay loader at startup — no
  rebuild, and deployments without the key ship no analytics. Recording uses
  privacy-safe defaults: all input values hidden, on-screen numbers and email
  addresses obscured.
- **Per-user session identity.** After sign-in the client stamps the replay
  session with the account username (`setUserID`), so sessions are searchable
  by who was actually using the helpdesk. No UI changes.

## 2.4.1 — 2026-07-16 — Checklist MCP Parity (patch)

Completes the checklist's MCP surface, verifies the advertised contract over
the protocol, and documents how ChatGPT workspaces pick up new actions.

### Added

- **Complete checklist tools for MCP.** Agents can now list a ticket's
  checklist, edit text/deadline/order/completion, and delete items with
  `list_ticket_checklist`, `update_checklist_item`, and
  `delete_checklist_item`. The 2.4.0 apply/add/toggle tools remain unchanged,
  and `get_ticket` still embeds the checklist.
- **Admin template parity.** Admin-connected agents can create, update, and
  delete reusable templates through `create_checklist_template`,
  `update_checklist_template`, and `delete_checklist_template`; template
  mutations enforce the same admin boundary as REST.
- **Protocol-level MCP regression coverage.** An SDK client and in-memory
  transport verify initialization, the advertised tool names and schemas,
  representative checklist calls, and admin denial instead of testing only
  the repositories behind the tools.

### Changed

- The MCP server now reports the backend package version during initialize,
  replacing the stale hard-coded `1.0.0` identity.
- MCP and upgrade documentation explains ChatGPT's frozen approved-action
  snapshot: Enterprise/Edu admins refresh and enable new actions; Business
  workspaces recreate and republish the app.

### Fixed

- Checklist editing and template administration no longer stop at the REST
  and web surfaces; authenticated agents can complete the same workflow
  without leaving MCP.

## 2.4.0 — 2026-07-16 — Checklist & Console (minor)

Checklists with reusable templates, a reworked admin console with a visual
automation builder, a first-run setup wizard, and a self-healing upgrade
path.

### Added

- **Ticket checklists with templates.** Admin-managed boilerplate lists
  (Admin → Checklists) are copied onto tickets in one action; template items
  carry relative due offsets that become independent per-item deadlines at
  apply time. Items toggle with who/when attribution, carry overdue chips,
  and live-update every open view. Applying, editing, and deleting are
  audited on the ticket; deleting a template never touches instantiated
  work. REST (`/checklist-templates`, `/tickets/:id/checklist`,
  `apply-template`) and MCP (`list_checklist_templates`,
  `apply_checklist_template`, `add_checklist_item`, `toggle_checklist_item`,
  checklist in `get_ticket`) ship together.
- **Visual automation builder.** Condition and action rows with real
  team/user/label pickers replace the raw JSON textareas; a Preview button
  dry-runs conditions against the last 7 days of tickets via
  `POST /automations/preview`. JSON remains available behind an Advanced
  toggle.
- **First-run setup wizard.** On an empty instance the login screen offers
  to create the initial admin (`/auth/setup-status`, `/auth/setup` — both
  gated by the users table being empty, closing themselves once any account
  exists). No more editing `.env` for a first account.
- **Boot-time data migrations** (`db/dataMigrations.ts`) — idempotent data
  fixes run on every start, beginning with normalization of
  out-of-vocabulary ticket statuses/priorities. `docs/upgrading.md`
  documents the pull-restart-done upgrade path with per-version notes.

### Changed

- **Admin console rework.** Sections are deep-linkable via `?admin=` (back
  button works), the rail is grouped by concern, the console lazy-loads out
  of the main bundle (~70 kB own chunk), all `window.confirm` calls became a
  shared consequence-explaining ConfirmDialog, Users/Devices/Audit tables
  gained quick filters, empty states explain the first action, and the
  Overview "Open tickets" card now opens the ticket queue.
- **Status/priority vocabulary is enforced on local writes.** The backend
  now owns the canonical lists (`services/ticketVocab.ts`); REST and MCP
  canonicalize case-insensitively and reject unknowns. The MCP tools no
  longer suggest the fictional "Open" status, and `create_ticket`'s priority
  default is `Medium` (was the legacy numeric `'3'`). External provider sync
  keeps its own vocabularies.

### Fixed

- MCP-created tickets can no longer carry statuses invisible to every board
  column, filter, and SLA policy match; existing stray rows are healed by
  the boot data migration.

## 2.3.0 — 2026-07-16 — Compass Calibration (minor)

A follow-up pass on Clock & Compass: the MCP surface reaches parity with the
2.2 REST filters, custom-field filtering survives its own lifecycle, manual
deadlines stop leaking into sync, and the project site splits into a product
landing page and a documentation hub.

### Added

- **MCP `list_tickets` accepts `customFields`** — exact-match typed filters
  validated against the definitions, sharing one coercion path with REST
  (`coerceCustomFieldFilters`), so saved views containing custom-field filters
  can be replayed by agents as the tool description promises.
- The printable ticket export shows the effective due date, marked
  "(manual deadline)" when a human override is active.
- The GitHub Pages site is now two pages: a product landing page
  (`docs/index.html`) and a documentation hub (`docs/documentation.html`).
- `docs/admin-rework-2.5.md` records the admin console assessment, the
  ticket-checklist specification, and the rework plan.

### Changed

- **Automation conditions:** `dueAt` now matches only a human-set manual
  deadline; a new `effectiveDueAt` field carries the deadline the resolution
  clock actually runs against (manual override, else SLA target). Existing
  rules that used `dueAt` to mean "has any deadline" should switch to
  `effectiveDueAt`.
- Filtering on **archived** custom fields works again: archiving preserves
  ticket data, so `cf.<key>` filters and saved views over that data no longer
  return 400.
- Local-only ticket edits (`dueAt`, team, custom fields, company/contact
  links) no longer mark an external ticket sync-pending or trigger a
  reconcile — only fields two-way sync actually fingerprints and pushes do,
  so setting a deadline can no longer manufacture a sync conflict.
- A repeated `cf.<key>` query parameter is rejected with a 400 instead of
  silently matching nothing.
- Web client TypeScript 5.2 → 6.0.3 with typescript-eslint 7 → 8 (TypeScript 7
  is blocked for the web until typescript-eslint supports it; the backend
  already builds with 7).

### Fixed

- CLAUDE.md architecture diagram no longer lists inbound IMAP as "planned" —
  `imapService` has shipped since 1.6.

## 2.2.0 — 2026-07-15 — Clock & Compass (minor)

AnchorDesk adds an explicit promise date to each ticket, surfaces more of the
configuration already attached to daily work, and refreshes both application
stacks for the next release line.

### Added

- **Manual ticket deadlines.** An optional `dueAt` can be set or cleared from
  the ticket cockpit, REST create/update calls, and MCP `create_ticket` /
  `update_ticket`. While present it replaces the SLA resolution target in live
  chips, scheduling, automation context, and the table's new Due column; the
  response SLA remains independent.
- **Operational context where work happens.** Ticket cards and the virtualized
  table show team queues; custom-field definitions become typed table columns
  and advanced-search filters; the Network view exposes every provider
  reference for the selected device.
- **Faster visual navigation.** Kanban status columns can be reordered directly
  by drag handle, and the Canvas network map adds device-type emoji indicators
  without removing its existing color, label, and status cues.

### Changed

- `GET /tickets` accepts a typed exact-match `cf.<key>=<value>` filter for
  active custom fields, backed by PostgreSQL `jsonb`; saved views preserve team
  and custom-field filters.
- Named automation actors render as Automation badges in both revision history
  and timeline notes instead of looking like ordinary usernames.
- The backend moves to Fastify 5 with compatible `@fastify/*` plugins, removes
  the unused `fastify-autoload`, upgrades otplib 13 and dotenv 17, and builds
  with TypeScript 7. Jest 30 uses SWC for test transpilation.
- The web client moves to React 19, React Router 7, Vite 8, Vitest 4, MUI 9,
  and Data Grid 9.
- The mobile capture harness adds advanced-filter and revision-history states,
  deadline/automation/provider-reference fixtures, and full-screen guards for
  the advanced filter and ticket cockpit.

### Notes

- Schema change: additive nullable/indexed `tickets.due_at`. Run
  `npx prisma db push` before starting the 2.2 backend. Clearing a manual
  deadline restores the policy-derived resolution target.
- See [RELEASE_NOTES_v2.2.0.md](docs/releases/RELEASE_NOTES_v2.2.0.md) for the complete
  upgrade and verification guide.

## 2.1.0 — 2026-07-15 — Pocket & Anchor (minor)

AnchorDesk becomes a mobile-first field helpdesk and adds the queue,
configuration, and workflow primitives needed for larger service desks.

### Added

- **Mobile-first web client.** Phone-width dialogs, compact responsive layout,
  touch-visible actions, pinch/on-screen network controls, and a five-device
  screenshot matrix cover the core product from 344px upward.
- **Teams and configurable tickets.** Team queues are independent of individual
  assignment; admin-defined text, number, boolean, date, and select fields are
  validated centrally and stored on tickets.
- **Automation and escalation.** Rules react to ticket/note events and SLA
  warnings or breaches, then assign, update, label, annotate, or notify through
  the audited repository/event pipeline.
- **Saved workspaces.** Personal/shared saved views persist ticket filters, and
  each user can choose and order their Kanban status columns.
- **Multi-RMM configuration records.** Devices gain lifecycle/asset fields and
  provider-specific external references, with identity-aware merge and provider
  selection for live data and scripts.
- **Expanded MCP tools.** Agents can use labels, teams, custom fields, saved
  views, ranked search, and ticket history as well as the existing ticket,
  notes, time, and email workflows.

### Changed

- Ticket list/create/update surfaces now carry team and validated custom-field
  data end to end.
- CI uses Node.js 22, deterministic `npm ci` installs, Prisma validation, and
  complete backend test/build and web test/lint/build gates.
- Local asset fields remain authoritative when RMM telemetry refreshes a device;
  legacy device external-id columns remain supported as the primary reference.
- Scheduled RMM jobs pin their provider target, claim execution atomically, and
  preserve asynchronous provider acknowledgements until a terminal result.

### Notes

- Schema change: additive tables/columns for teams, custom fields, automation
  rules, saved views, Kanban preferences, asset metadata, and external device
  references, plus pinned script-job targets/timeouts. Run `npx prisma db push`
  before starting the new backend.
- See [RELEASE_NOTES_v2.1.0.md](docs/releases/RELEASE_NOTES_v2.1.0.md) for the complete upgrade
  and verification guide.

## 2.0.1 — 2026-07-12 — Favicon patch

- Replaced the Vite/default favicon across the web client, documentation site,
  and published web image. No functional or schema changes.

## 2.0.0 — 2026-07-11 — Signal & Spectrum (major)

AnchorDesk 2.0 completes the application-design milestones from the full live-product audit: personal visual identity, stronger data guarantees, clearer workflow signals, and a network view with real device intelligence.

### Added

- **Seven per-user palettes.** Default Light/Dark, Solarized Light/Dark, Nord, Gruvbox, and Dracula can be previewed and selected from Account → Appearance. Preferences apply immediately, persist on the user, and mirror locally for a flash-free next load.
- **Network intelligence.** A bundled IEEE OUI registry plus friendly vendor overrides enrich MAC addresses; open ports identify services and device classes without overwriting RMM/user-supplied values.
- **Interactive canvas network map.** The MIT-licensed netviz map brings clustered radial layout, labels, zoom/pan, hover details, category focus, availability rings, reduced-motion behavior, and port-weighted nodes while retaining AnchorDesk company/probe filtering and linked-ticket context.
- **Inline contact editing and primary-contact selection** on company pages.

### Changed

- Every new ticket resolves to a real Company row. Explicit companies win, inbound email can derive a company from the sender domain, legacy names are promoted, and otherwise work lands in the configurable internal company (`SpillersTech` by default).
- Fresh email composition prefills the linked contact, then the primary contact, then the first contact with an email address.
- Status and priority now use distinct dot/icon signifiers across cards, tables, create/edit selectors, and bulk update. Redundant status/priority chips were removed from the ticket header.
- The activity feed is a compact chronological rail; Kanban columns become horizontally scrollable below `lg`; contact primary changes are atomic.

### Notes

- Schema change: additive nullable `users.theme_pref`. Run `prisma db push` when upgrading.
- The OUI registry is a bundled compressed data asset loaded lazily; no new runtime dependency is required.
- Substantial netviz-derived files retain the Spillers-Technology MIT notice.

See [RELEASE_NOTES_v2.0.0.md](docs/releases/RELEASE_NOTES_v2.0.0.md) for the full release notes.

## 1.18.0 — 2026-07-11 — Even Keel (minor)

A UX quick-win pass from a full designer-grade audit of the live app: tickets now arrive complete, a couple of data-dependent bugs are gone, and the first-impression edges are polished.

### Added

- **Default priority enforcement.** Every ticket now gets a `Medium` priority default at the repository layer, so tickets created outside the New-ticket dialog — inbound email, API, and sync — are no longer persisted with a null priority that rendered as a blank "unset" chip. The dialog already defaulted; this closes the other ingestion paths.

### Fixed

- **Sync activity log 500.** `GET /sync/log` returned `500 "Do not know how to serialize a BigInt"` whenever log rows existed (`SyncLog.id` is a `BigInt`); the Sync view swallowed it and showed "No sync activity yet". The id is now serialized before send, so real sync history displays.
- **New-ticket dialog label overlap.** The Contact and Assignee selects rendered their floating label on top of the value ("Nontact" / "Unassigneed"); the labels now sit correctly above the value.
- **Login screen pinned to the top-left.** The sign-in card is now centered with the AnchorDesk anchor mark, wordmark, and a tagline. Root cause was a leftover Vite-starter `body { display:flex; place-items:center }` that pinned `#root` to the left app-wide.
- **Companies list DOM-nesting warning.** A `Chip` (a `div`) nested inside a `<p>` in the contact list is resolved.

### Changed

- The nav drawer's **Table** item is now gated on the `legacyTableView` admin flag, matching the toolbar toggle (clicking it with the flag off no longer bounced back to the board), and **Board** leads the Tickets group.
- The app bar shows the view name with the anchor mark instead of the repetitive `Dashboard - …` prefix.
- **Docs capture harness** covers a new **Companies** screenshot, accepts `playwright-core` with a `PLAYWRIGHT_CHANNEL` (drive installed Edge/Chrome — no bundled-Chromium download), and ships a regeneration guide (`docs/scripts/README.md`).

### Notes

- No schema change.
- Company enforcement (with an internal fallback company), inline contact editing, and per-user theme personalization are scoped from the same audit and tracked for follow-up releases.

See [RELEASE_NOTES_v1.18.0.md](docs/releases/RELEASE_NOTES_v1.18.0.md) for the full release notes.

## 1.17.0 — 2026-07-05 — Fair Copy (minor)

### Added

- **Rich-text ticket modal.** The ticket description renders as formatted HTML when markup is present (plain text is preserved otherwise) and edits through a shared rich-text editor with a visual/source-HTML toggle. The email composer shares the same editor and toggle.
- **Notes are a distinct rich composer, separate from email.** The activity card has its own rich note editor; saved notes become normal ticket notes with no mail configuration, recipients, or subject required. Editing an existing note now actually persists — the previous handler only logged to the console.
- **Bulk updates from the ticket views.** A write-capable user can select visible tickets from cards, table, or Kanban and set status, priority, and assignee in one operation. Selection is page/board-scoped (the currently loaded tickets), not "all matching this filter".
- **Unified contact picker.** The ticket modal's Contact field is now a searchable pick-or-create autocomplete matching the Company field, and the selected contact's email/phone is shown inline so you're not choosing blind.

### Changed

- Ticket descriptions and note HTML are sanitized server-side on save; list and card previews strip HTML to plain text; the printable ticket export renders sanitized formatted bodies instead of escaping raw tags.
- The Vite dev proxy now defaults `BACKEND_ORIGIN` to `http://localhost:8060` (host-local dev is the common path); set `BACKEND_ORIGIN=http://backend:8060` for containerized dev.

### Notes

- No schema change. The rich description still lives in the existing `tickets.description` text column; there is no separate versioned rich-text document model in this pass.
- Bulk selection is intentionally limited to the loaded page/board and does not include delete, merge, label, or free-text changes.

See [RELEASE_NOTES_v1.17.0.md](docs/releases/RELEASE_NOTES_v1.17.0.md) for the full release notes.

## 1.16.0 — 2026-07-05 — Trust Anchor (minor)

### Added

- **Built-in OAuth 2.0 authorization server for MCP.** AnchorDesk is now its own authorization server, so OAuth clients such as ChatGPT's custom connector complete the full authorization-code + PKCE flow against AnchorDesk itself — no external IdP required. It implements Dynamic Client Registration (RFC 7591) at `/oauth/register`, a session-gated consent screen at `/oauth/authorize` (an unauthenticated user is bounced to the AnchorDesk login and returned afterward), token exchange at `/oauth/token`, and authorization-server metadata at `/.well-known/oauth-authorization-server` (RFC 8414). The issued access token is a freshly minted personal access token scoped to the approving user, so RBAC and audit attribution are unchanged and the grant is revocable from **Account → API tokens**.

### Changed

- `/.well-known/oauth-protected-resource` now advertises **AnchorDesk itself** as the authorization server rather than the configured OIDC issuer. This is what lets ChatGPT register dynamically — a step most external IdPs don't allow — and keeps the resource and authorization servers on one origin, which is what MCP connectors expect. Delegating to an OIDC provider (the 1.15.0 approach) is no longer required or used for MCP.
- The production web proxy (nginx) and the Vite dev proxy now forward `/oauth/*` and `/.well-known/oauth-authorization-server` to the backend.

### Notes

- Schema change: two additive tables (`oauth_clients`, `oauth_auth_codes`). Run `prisma db push` (or `make db-push`) on upgrade.
- To connect ChatGPT, point its custom connector at `https://<your-app-base-url>/mcp/sse` — discovery, registration, and consent are automatic. OIDC no longer needs to be enabled for the MCP OAuth flow.

See [RELEASE_NOTES_v1.16.0.md](docs/releases/RELEASE_NOTES_v1.16.0.md) for the full release notes.

## 1.15.0 — 2026-07-05 — Connected Domains (minor)

### Added

- **OAuth-ready MCP for hosted custom domains.** AnchorDesk now publishes OAuth protected-resource metadata for `/mcp/sse`, adds MCP `WWW-Authenticate` discovery hints, and lets OAuth clients such as ChatGPT authenticate through the configured OIDC provider while PAT-based MCP clients keep working.
- **ChatGPT connector setup docs.** A new MCP auth guide covers callback URL setup, scopes, OAuth client fields, easier IdP reuse, and troubleshooting for hosted instances.

### Changed

- The production web proxy forwards `/.well-known/oauth-protected-resource` to the backend so custom-domain installs return JSON discovery instead of the app shell.

### Notes

- No schema change. OIDC must be enabled for OAuth clients; personal access tokens remain supported for clients that can send bearer headers.

See [RELEASE_NOTES_v1.15.0.md](docs/releases/RELEASE_NOTES_v1.15.0.md) for the full release notes.

## 1.14.0 — 2026-07-05 — Open Channels (minor)

> **Alpha:** the two integrations below are written against the vendors' published
> APIs but have **not yet been exercised against live tenants** (no credentials at
> release time). Treat RMM sync/scripts and two-way ticket sync as **experimental**
> — the seams are stable, but expect per-provider field mappings to need tuning
> once real accounts are connected.

### Added

- **NinjaOne and Datto RMM (alpha).** Device sync **and** script execution alongside Tactical RMM, behind a new **RMM registry** that maps a device source (`tactical_rmm` / `ninjaone` / `datto_rmm`) to an adapter bundling config-check + `DeviceProvider` + script catalogue + live snapshot. NinjaOne uses OAuth2 client-credentials and runs saved scripts by id; Datto uses the OAuth2 password grant and runs asynchronous **quick jobs** (queue a component UID, poll). Config is DB-backed in **Admin → Integrations**, with per-provider sync buttons and provenance badges.
- **Two-way ticket sync for ConnectWise Manage and Jira Cloud (alpha).** External tickets sync **both directions** and stay badged by sync state (`synced` / `pending` / `conflict` / `error`). A local edit pushes status/priority/assignee + notes back out; inbound pull still covers everything. **Conflict policy is flag-and-hold:** if both sides changed since the last sync, the ticket is flagged and auto-sync pauses until a human picks **keep local** or **keep remote**. New endpoints `POST /tickets/:id/sync` and `POST /tickets/:id/resolve-conflict`; a new **JiraProvider** (Jira Cloud v3, ADF bodies, status via transitions) joins the now-outbound-capable ConnectWiseProvider.

### Changed

- **CI/CD moved to the org's ARC runners and GitOps deploy.** After the repo moved to the `Spillers-Technology` org, CI targets the `arc-org` runner scale set (not the retired `self-hosted` label), the GHCR image path moved to the org namespace, and the compose-on-a-runner `CD.yml` was **removed** in favour of the GitOps/kustomize deploy flow.

### Notes

- New enum values require `prisma db push` on upgrade (see release notes).

See [RELEASE_NOTES_v1.14.0.md](docs/releases/RELEASE_NOTES_v1.14.0.md) for the full release notes.

## 1.13.0 — 2026-06-27 — Clear Deck (minor)

### Added

- **Advanced search with regex.** The ticket filter panel becomes an **Advanced search** with a case-insensitive **POSIX regular expression** field matched server-side across title, summary, description, company, ticket number, and priority — alongside the existing status / company / assignee / label facets and a new **include-closed** toggle. Invalid patterns are validated client-side and rejected with a clean **400** (Postgres `2201B`, unwrapped from Prisma's `P2010`) rather than a 500.
- **Fall-off close animation.** Each Kanban card has a hover **Close** action; closing plays a tip-and-drop animation as the card falls off the board.

### Changed

- **A board built for live work.** **"Closed" is no longer a Kanban column.** Closed tickets are hidden from the default working views (board, cards, table) and surfaced on demand via the advanced-search *include closed* toggle (a Closed column reappears only when closed tickets are actually loaded, so they're never orphaned). The board now **fills the page width** with no horizontal scrolling.
- **Denser ticket cockpit.** The ticket modal was tightened to stop wasting space: status + priority share one row, card padding is reduced, and every field (status, priority, contact, assignee, labels) uses a consistent floating-label control matching the company picker.
- **No flash on background refresh.** List views only blank to a spinner on the first load; live WebSocket updates, an optimistic close, and drag-between-columns now swap data in place instead of flashing the board out.

### Fixed

- **Duplicate / wedged IMAP ingest.** Email-to-ticket is now **idempotent on Message-ID**. The same message delivered to two monitored mailboxes (one Message-ID, two deliveries) or replayed on a re-poll no longer hits the `(external_id, external_provider)` unique index — which previously threw `P2002`, failed the whole poll, and wedged the mailbox on a "poison" message because `lastUid` never advanced. Duplicates are skipped (and counted in the poll log); a residual collision recovers by appending to the existing ticket.
- **Opaque IMAP errors.** A failed poll now surfaces ImapFlow's real reason (`responseText` / `serverResponseCode` / `authenticationFailed`) in the log and the mailbox's last error, instead of a bare `Command failed`.

See [RELEASE_NOTES_v1.13.0.md](docs/releases/RELEASE_NOTES_v1.13.0.md) for the full release notes.

## 1.12.0 — 2026-06-26 — Clockwork (minor)

### Added

- **My Day** — a per-tech day-spread of logged time (new **Time → My Day** nav). Windowed time entries sit on a vertical clock with overlap-aware lane packing; the unlogged spans between them render as labelled **gap bands** so holes in the day pop. Duration-only entries get a side tray and still count toward the total. Day nav, a live "now" line, and a logged-vs-gap summary; clicking a block opens the ticket. New endpoint `GET /me/time-entries` (client sends local day bounds so the day respects the tech's timezone).
- **Company-scoped device linking.** A ticket's "Link a device" picker is scoped to the ticket's company so another company's hardware can't be mis-associated; unassigned devices stay visible, with a **"show all companies (N hidden)"** escape hatch.
- **Network → company association.** Admin → Devices gains an inline **Company** column to assign/clear a device's company (via existing `PATCH /devices/:id`; no schema change).

### Fixed

- **Email-signature editor crash.** Account → Email signature crashed the page. The editor passed `editorProps: undefined` when no image-upload handler was supplied (the signature case); TipTap v3 builds the ProseMirror view from those props and dies on `dispatchTransaction`. The editor now always passes a props object. Also de-duplicated the `Link` extension (StarterKit v3 bundles it) and set `immediatelyRender: false`.

### Changed

- **Dev proxy host-friendly.** Vite dev proxy target is configurable via `BACKEND_ORIGIN` (defaults to the compose service name `backend`; set `http://localhost:8060` for host dev).

See [RELEASE_NOTES_v1.12.0.md](docs/releases/RELEASE_NOTES_v1.12.0.md) for the full release notes.

## 1.11.2 — 2026-06-26 — Polish (patch)

### Added

- **Integrations roadmap** in the Sync view — a presentational section showing what's live and what's next, badged honestly. Ticket sync (PSA): ConnectWise Manage (available), Autotask (coming soon). RMM sync: Tactical RMM (available), Datto RMM + ConnectWise Automate (coming soon). No change to existing functionality.
- **Version badge.** The running build version (from `package.json`, baked in at build time) now shows in the account menu — a one-glance answer to "did the deploy land?"

### Fixed

- **Stale UI after deploys.** The web server now sends `Cache-Control: no-store` for the app shell (`index.html`) while keeping fingerprinted `/assets/` cached immutably. New deploys are picked up immediately without a manual hard-refresh or CDN purge.

See [RELEASE_NOTES_v1.11.2.md](docs/releases/RELEASE_NOTES_v1.11.2.md) for the full release notes.

## 1.11.1 — 2026-06-24 — Switchboard (patch)

### Added

- **`internal` note type.** The `NoteType` enum gains `internal` for system/agent-generated internal notes — specifically the AVR phone-agent posting an end-of-call summary via `POST /api/tickets/:id/notes` with `noteType: "internal"`. Previously such a note 500'd on the enum. Internal notes render like standard notes for now.

### Notes

- Pairs with the AVR phone-agent integration, which authenticates as a technician-role service account using a personal access token (1.10.0). The `api` ticket source it uses was already valid.

See [RELEASE_NOTES_v1.11.1.md](docs/releases/RELEASE_NOTES_v1.11.1.md) for the full release notes.

## 1.11.0 — 2026-06-24 — Shipshape

A navigation/UX cleanup of the ticket workspace.

### Added

- **Admin → Interface** settings section with a **Legacy table view** toggle, backed by a new `ui` settings row. Read by any authenticated user (`GET /ui-settings`), written by admins (`PATCH /ui-settings`).

### Changed

- **Kanban is the default view**, and the view switcher leads with Board → Cards.
- **Kanban columns flex to fit the page width** (240px floor; horizontal scroll only when too many statuses to fit) instead of fixed-width columns that always overflowed.
- **Sync is one surface.** The top-level Sync view is the single home for providers, runs, and activity log. Config actions (add/remove/enable a provider) are gated to admins inline; everyone can view and trigger runs. The duplicate **Admin → "Sync Providers"** tab (a strict subset) was removed.
- **Table view is now opt-in "legacy"** — hidden from the switcher unless an admin enables it under Admin → Interface. Board and Cards are the primary views.

See [RELEASE_NOTES_v1.11.0.md](docs/releases/RELEASE_NOTES_v1.11.0.md) for the full release notes.

## 1.10.0 — 2026-06-23 — Keys & Trails

### Added

- **Personal access tokens.** Self-service API tokens (Account menu → API tokens) let programmatic clients that can't do an interactive or OIDC login — the MCP voice agent being the motivating case — authenticate *as a real user*. The raw `adk_…` token is shown once; only its SHA-256 hash is stored. Tokens carry the owner's role (RBAC unchanged), support optional expiry, and are revocable instantly. Minting is restricted to interactive logins; admins can revoke anyone's token.
- **Channel-tagged audit attribution.** Mutations now record the real user plus the channel they came through — `alice` (web), `alice (api)` (token REST), or `alice (mcp)` — so you can see *who* acted and *how*.

### Changed

- **MCP server requires authentication and attributes per user.** `/mcp/sse` is gated behind a personal access token (or session) and the server is built per-connection bound to that user. Send the token as `Authorization: Bearer <token>` (see `.mcp.json`).

### Fixed

- MCP mutations previously logged under a flat `'mcp'` actor regardless of who connected; they are now attributed to the authenticated user.

See [RELEASE_NOTES_v1.10.0.md](docs/releases/RELEASE_NOTES_v1.10.0.md) for the full release notes.

## 1.9.1 — 2026-06-21

### Added

- `AUTH_ADMIN_EMAILS` allowlist — emails listed here are granted the admin role on every OIDC/SAML login (promotion-only; non-listed users are never demoted).

### Fixed

- Inbound email subject threading no longer re-attaches on a bare `#NNNNN`. Only the bracketed `[#NNNNN]` tag we emit on outbound mail counts, so unrelated subjects ("Invoice #10042", "PO #12345") can't mis-thread a new email onto an existing ticket.

See [RELEASE_NOTES_v1.9.1.md](docs/releases/RELEASE_NOTES_v1.9.1.md) for the full release notes.

## 1.9.0 — 2026-06-21

### Added

- Configurable public ticket-number sequence and UI display across all ticket surfaces.
- Subject-based email threading fallback using `[#NNNNN]`.
- Sync provider create/delete management and reusable sync badges.
- Live Tactical RMM device details on ticket open.
- SOPS-managed integration deployment secrets.

### Changed

- Widened Message-ID-bearing columns to `varchar(255)`.
- Clamped bounded ticket, note, and IMAP values before database writes.
- Ticket exports now use public ticket numbers.
- Local Compose applies the Prisma schema before backend startup.

### Fixed

- Invalid ticket/note route IDs now return HTTP 400 instead of passing `NaN` to Prisma.
- Web container health checks now use IPv4 loopback.

See [RELEASE_NOTES_v1.9.0.md](docs/releases/RELEASE_NOTES_v1.9.0.md) for the full release notes.
