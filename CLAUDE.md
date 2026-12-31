# anchordesk — CLAUDE.md

Developer reference for working with this codebase. Keep this document updated as the project evolves.

---

## Ticket assignment in 2.15.1

Use `AssigneeSelect` for new, existing and bulk ticket assignments. Keep unassignment distinct from leaving a bulk field unchanged. `GET /assignees` and MCP `list_assignees` use the existing signed portal URL only for named, opted-in profiles with complete avatar metadata. Never include the storage key or other profile fields. The web client must tolerate null, missing and failed images. Use the synthetic portraits from `docs/assets` for browser checks.

## Ticket workspace in 2.15.0

The staff dialog keys its session by ticket. `useTicketActivity` owns the complete note list, live subscription and derived time entries. Keep the list and time total on one snapshot. `TicketWorkspace` coordinates the persistent actions and responsive panels. Editors own their drafts, register unsaved work through `useTicketDraft` and save through the existing staff API. Drafts stay in memory only. A new note defaults to internal and requires an explicit choice to publish. See [the release notes](docs/releases/RELEASE_NOTES_v2.15.0.md) and run [the mocked ticket workflow](docs/scripts/README.md) alongside the mobile matrix.

## Streamable HTTP in 2.14.2

Keep the stateless `/mcp/http` and session-based `/mcp/sse` transports on the same tool catalog and permission checks. Test both SDK clients and preserve path-specific OAuth discovery.

## Staff welcome email in 2.14.1

Keep the web composer and MCP tool on the same staff-manager route. Both preview and send render through `services/mail/welcomeEmail.ts`. Treat message content as plain text, check the saved recipient again on send and keep secrets and message content out of audit records. Use a mock SMTP transport for delivery tests. Include the `welcome-email` view in mobile checks.

## MCP parity in 2.14.0

Self-hosted staff operations use individual tools with strict schemas. Add new actions to `routes/mcpOperations.ts`, `mcpAdmin.ts` or `mcpSync.ts`. Keep paths fixed and preserve the normal Fastify auth hook and route guards. The current MCP message supplies the credentials. Never take identity or headers from tool arguments. Maintain the mounted-route and admin navigation checks in `mcpParity.test.ts` and add call coverage. Test `integration/mcp.postgres.test.ts` with the disposable PostgreSQL runner. Notes default to internal. See [MCP permissions and upgrade steps](docs/mcp-auth.md).

## What this is

anchordesk is a **local-first ticketing system** built on Material UI design principles. The local PostgreSQL database is the source of truth; external systems (ConnectWise, IMAP, RMM tools) are sync adapters — not the core.

> **As of 1.1.0:** the database is **PostgreSQL** (was MariaDB) — chosen for `jsonb`, full-text search, and partial indexes. Auth is first-class: **local accounts + OIDC + SAML** with **server-side sessions**, **TOTP MFA (on by default)**, and **RBAC** (admin/technician/readonly). A **Network** view renders probe-discovered devices as a radial map.
>
> **As of 1.6.0:** tickets are a two-way **email conversation** — HTML compose (sanitized) with RFC 5322 threading so replies stay on the ticket; inbound IMAP mail keeps its HTML. The ticket list is **server-paginated** (`GET /tickets` returns `{ items, total, page, pageSize }`, not a bare array) with server-side search/filter and a virtualized table. **Probes link to companies** via `Probe.companyId`, which flows onto discovered devices. Time entries support **duration or start/stop**. MCP gained `log_time` + `send_ticket_email`.
>
> **As of 1.7.0 ("Close the loop"):** three additions complete the daily helpdesk loop.
> - **Attachments** — a pluggable storage seam (`AttachmentStorage` Strategy: `LocalDiskStorage` + `S3Storage` for any S3-compatible store — AWS, MinIO, R2, B2) holds bytes; Postgres holds `Attachment` metadata. Configured via env **or** Admin → Integrations `storage` row (DB wins). Inbound IMAP attachments are persisted; the email composer can attach files. Upload is `@fastify/multipart`; download streams from the row's recorded backend.
> - **Live layer (WebSockets)** — an in-process `eventBus` (Observer, alongside the audit log) publishes `ticket.*` / `note.added` / `sla.atRisk`; `wsHub` fans them over `@fastify/websocket` at `/ws` (session-authed on the upgrade). The web client live-updates lists/Kanban/open ticket and shows a notification bell.
> - **Notifications + SLA** — `notificationService` turns events into per-user `Notification` rows (pushed live). `SlaPolicy` sets response/resolution targets matched by priority/company (precedence: company+priority > company > priority > default); tickets carry `responseDueAt` / `resolutionDueAt` / `firstRespondedAt`, and `slaScheduler` emits at-risk/breach events. Reactive SLA chips render on list/card/board/ticket.
>
> **As of 1.8.0 ("Comms & Craft"):** email becomes multi-identity and the ticket becomes a polished, exportable record.
> - **Email** — Cc/**Bcc**; **send-from identities** (`MailIdentity`: shared boxes like help@/support@ + per-user aliases) set the From header while the SMTP envelope/auth stay the relay (SPF/DKIM intact); per-user **signatures** (`User.signatureHtml`) + reusable **templates** (`MailTemplate`); composer has contact **autocomplete** for To/Cc/Bcc. Pasted/dropped composer images upload to the ticket and are sent as inline `cid:` parts so external clients render them.
>   - **Relay caveat:** because the header From is the chosen identity while the envelope sender stays the authenticated SMTP account, the relay must allow sending as that address (normal for same-domain aliases). If it enforces sender == auth-user it will reject the send; `routes/mail.ts` turns a 5xx relay rejection on a chosen identity into a clear 422 ("relay may not permit this From") rather than a bare 502.
> - **Labels** (`Label` + `TicketLabel`) — managed tags; **mailboxes auto-apply a label** (`Mailbox.labelId`) so catchall vs help@ vs personal inboxes land tagged differently; `GET /tickets?labelId=` filters.
> - **Inline images** — inbound `cid:` images are stored as attachments and rewritten to `/api/attachments/:id/download`; the sanitizer allows stored/relative image URLs + `loading`; the timeline renders HTML for internal notes too (script logs, images) with `max-width`/lazy so layout never breaks.
> - **Script logs** — a finished `ScriptJob` with a `ticketId` appends its output to the timeline as a note (streams in live).
> - **Ticket export** — `GET /tickets/:id/export` returns a self-contained printable HTML doc (activity + images inlined as data URIs) for Print → PDF.
> - **Fuzzy search** — `pg_trgm` trigram similarity combined with FTS, across ticket text + priority + ticket number + note bodies (`ticketRepository.search`, indexes in `pgExtras`).
> - **Modal polish** — ticket-field edits show a live saving → saved/failed indicator.
>
> **As of 1.9.0 ("Thread & Signal"):** public ticket identity and integration operations are consistent end to end.
> - **Ticket numbering** — generated 4–6 digit `ticketNumber` values are independent of row IDs and render across cards, table, Kanban, dialog, search, exports, and tagged outbound subjects.
> - **Mail threading hardening** — outbound mail adds `[#NNNNN]`; inbound IMAP falls back to that subject token when RFC threading headers disappear. Message-ID columns are `varchar(255)` and bounded external strings are clamped before writes.
> - **Sync operations** — provider create/delete/toggle/run is available in the Sync view, with reusable provenance badges on tickets.
> - **Live Tactical panel** — `/devices/:id/live` fetches current Tactical agent state when a linked ticket opens.
> - **Operational safety** — positive-integer route parsing rejects NaN IDs, integration settings seed from env, and SOPS supports deployment secrets.
>
> **As of 2.0.0 ("Signal & Spectrum"):** the application-design pass is complete across identity, data integrity, and device context.
> - **Per-user appearance** — seven MUI palettes are selected from Account → Appearance, stored in `User.themePref`, and mirrored locally for immediate startup color.
> - **Ticket/company guarantee** — repository creation resolves every ticket to a real Company; inbound IMAP can match/create by sender domain and otherwise uses `INTERNAL_COMPANY_NAME` (`SpillersTech`). Contact editing, atomic primary selection, and fresh-compose recipient defaults complete the customer flow.
> - **Workflow legibility** — status dots and priority icons are shared across cards, tables, and selectors; activity uses a timeline rail; narrow Kanban boards scroll fixed-width columns.
> - **Network intelligence** — bundled lazy OUI lookup plus port/vendor classification enriches device writes non-destructively. The MIT-licensed netviz Canvas map provides categorized clusters, labels, zoom/pan, hover/select, and linked-ticket context.
>
> **As of 2.1.0 ("Pocket & Anchor"):** the web client is **mobile-first**, and the helpdesk gains the queue, configuration, and automation primitives identified by the Zammad/Autotask/JSM audit.
> - **Responsive foundation** — `buildTheme()` adds phone-width dialog chrome + `responsiveFontSizes`; `theme/useIsPhone.ts` (`breakpoints.down("sm")`) drives `fullScreen` on TicketDialog, the email composer, CreateTicketDialog, and RunScriptDialog; App shell padding/toolbar compact at `xs`; `main` carries `minWidth: 0` so Kanban scrolls inside it instead of stretching the page.
> - **Touch affordances** — the Kanban close button is visible under `@media (hover: none)`; the network map gained two-finger pinch-zoom (with `pointercancel` handling) and on-screen `+/−/reset` buttons.
> - **Verification harness** — `docs/scripts/mock-api.mjs` (shared mock API) + `docs/scripts/capture-mobile-media.mjs` screenshot the core views and 2.1 workflow/admin dialogs across 5 touch device profiles (344–717px) against the Vite dev server with no backend; output is gitignored under `docs/assets/screenshots/mobile/`. A vitest guard asserts the core dialogs render full-screen at phone width.
> - **Configurable operations** — `Team`/`TeamMember` add queue routing; `CustomFieldDef` validates JSON-backed ticket fields; `SavedView` stores personal/admin-shared filters; `User.kanbanColumns` stores the ordered board vocabulary. Admin CRUD lives under `/teams`, `/custom-fields`, `/automations`, and `/views` (views are owner-scoped; shared publishing is admin-only).
> - **Automation + escalation** — `automationService` observes ticket/note/SLA events. All-of conditions cover normal fields, labels, `custom.<key>`, and SLA context; actions update/assign/tag/note/notify through existing repositories. `automation:<rule>` attribution both audits actions and prevents rule loops.
> - **Configuration records** — devices add asset/lifecycle fields and `DeviceExternalRef`, so multiple RMM/probe identities resolve to one physical record. Sync matches provider ref → MAC → company-scoped serial → hostname+company, preserves locally maintained asset data, and lets live/script routes select the provider; legacy external columns remain the primary back-compat reference.
> - **MCP parity** — ticket tools accept team/custom-field data and the server exposes labels, teams, custom-field definitions, saved views, ranked search, and ticket history under the connection user's normal RBAC/audit identity.
> - **The rule** — every view must stay usable on a 360px touch screen; UI changes are screenshot-verified at phone widths before merge, and new views must be added to the capture script. See `docs/mobile.md`.
>
> **As of 2.2.0 ("Clock & Compass"):** tickets gain explicit manual deadlines, daily views surface more of the existing queue/configuration context, and both application stacks move to their current release lines.
> - **Manual deadlines** — nullable/indexed `Ticket.dueAt` is accepted by REST create/update and MCP `create_ticket` / `update_ticket`. While set it overrides only the SLA resolution target (including scheduler/automation evaluation); clearing it falls back to `resolutionDueAt`, and the response clock is unchanged. `SlaChip`, TicketDialog, cards, and the virtualized table all carry the effective date.
> - **Read-side configuration** — ticket cards/table show teams, active custom-field definitions become dynamic table columns and advanced-search controls, and `GET /tickets?cf.<key>=<value>` builds validated typed `jsonb` equality predicates. Saved views preserve team and custom-field filters.
> - **Attribution + device context** — `automation:<rule>` actors render as named Automation badges in ticket history and notes; Network exposes all provider references on the selected device; Canvas nodes add device-type emoji while retaining labels, colors, and status cues.
> - **Board craft** — Kanban status columns are directly draggable and save through the existing `User.kanbanColumns` preference; ticket drag-between-status remains a separate drag type.
> - **Platform refresh** — the backend uses Fastify 5 with compatible `@fastify/*` plugins (no `fastify-autoload`), otplib 13, dotenv 17, TypeScript 7, `tsx`, and Jest 30 + SWC. The web uses React 19, React Router 7, Vite 8, Vitest 4, MUI 9, and Data Grid 9.
> - **Mobile harness** — mock data includes deadlines, automation activity, external references, and typed field filters; the five-device matrix adds Advanced search and Ticket history, and the phone-width test guards Advanced search plus the full TicketDialog.

> **As of 2.3.0 ("Compass Calibration"):** a calibration pass on the 2.2 line. MCP `list_tickets` accepts typed `customFields` filters through the same coercion path REST uses (`coerceCustomFieldFilters`); archived custom-field definitions filter again (archiving preserves data); repeated `cf.<key>` params 400; local-only edits (`dueAt`/team/custom fields) no longer mark external tickets sync-pending; automation conditions split `dueAt` (manual only) from `effectiveDueAt` (manual ?? SLA target); ticket export shows the effective due date; web client on TypeScript 6.0.3 + typescript-eslint 8 (TS7 blocked for web until typescript-eslint supports it); the project site split into a landing page + documentation hub.
>
> **As of 2.4.0 ("Checklist & Console"):** checklists with templates, an admin console rework, and a self-service setup path.
> - **Checklists** — `ChecklistTemplate`/`ChecklistTemplateItem`/`ChecklistItem`: admin-managed boilerplate lists are **copied** onto tickets at apply time (provenance `templateId` is deliberately not a FK — template edits/deletes never touch ticket work). Template items carry relative `dueOffsetMinutes`; instantiated items get independent per-item `dueAt` deadlines (never fed into SLA/manual ticket clocks), done attribution (`doneBy`/`doneAt`), and live updates via `ticket.updated` + checklist tag. REST: `/checklist-templates` CRUD (admin) + `/tickets/:id/checklist` CRUD + `apply-template`. MCP: `list_checklist_templates`, `apply_checklist_template`, `add_checklist_item`, `toggle_checklist_item`; `get_ticket` includes the checklist. UI: TicketDialog section (progress bar, overdue chips, phone-safe date editor) + Admin → Checklists (first panel in `components/admin/`).
> - **Admin console** — active section lives in the `?admin=` query param (deep-linkable, back-button-safe); rail grouped under People & Access / Ticketing / Channels & Integrations / Infrastructure; AdminView lazy-loads out of the main bundle; shared `ConfirmDialog` replaced all `window.confirm`; `PanelSearch` quick filters on Users/Devices/Audit; guided empty states.
> - **Visual automation builder** — condition/action rows with pickers driven by the backend vocabulary (team/user/label selects, priority menus, datetime hints); `POST /automations/preview` dry-runs conditions against the last 7 days of tickets ("would have matched N"); raw JSON demoted to an Advanced toggle.
> - **Vocabulary enforcement** — `backend/src/services/ticketVocab.ts` is the server's status/priority source of truth (mirrors web `ticketVocab.ts`); REST + MCP writes canonicalize case-insensitively and reject unknowns (the MCP tools previously suggested a fictional "Open" status and defaulted priority to numeric '3'). External provider sync is exempt by design.
> - **First-run + upgrades** — `GET /auth/setup-status` / `POST /auth/setup` (public, but gated by an empty users table) drive a login-screen wizard that creates the initial admin; `db/dataMigrations.ts` runs idempotent data fixes on every boot (stray status/priority normalization); `docs/upgrading.md` documents the pull-restart-done upgrade path.
>
> **As of 2.4.1:** checklist MCP parity is complete. In addition to the 2.4.0 apply/add/toggle tools and checklist data in `get_ticket`, agents can explicitly list, fully update, and delete working items; admins can create/update/delete templates through role-gated MCP tools. The server initialize version follows `backend/package.json`, and an SDK client/in-memory transport test guards the advertised tool contract. ChatGPT freezes approved MCP actions: refresh them under Workspace Settings → Apps → Action control on Enterprise/Edu, or recreate and republish the app on Business.

> **As of 2.5.0 ("Sync you can actually trust") — shipped inside the 2.6.0 tag,
> never released on its own:** a sync
> correctness and multi-account pass. Plan + issue tracking:
> [docs/roadmap-sync-2.5.md](docs/roadmap-sync-2.5.md); UX statement of work:
> [docs/sow-sync-ux.md](docs/sow-sync-ux.md).
> - **Jira sync actually works.** `/rest/api/3/search` was removed by Atlassian
>   (410 Gone) — migrated to `/rest/api/3/search/jql` (opaque `nextPageToken`
>   paging, explicit `fields`, unbounded JQL rejected). The incremental cutoff
>   uses **unquoted epoch milliseconds**: a quoted literal is reinterpreted in
>   the *account's* timezone, which silently skipped hours of updates per run.
> - **Bad Jira credentials no longer fail silently.** `/search/jql` answers
>   `200 {"issues":[],"isLast":true}` for an invalid, wrong-type, or absent
>   token — it degrades to anonymous access. Only `/myself` returns 401, so
>   `JiraProvider` verifies identity whenever a fetch comes back empty.
> - **`Connection` is a first-class record.** Credentials moved off the global
>   `settings` row, so one install can sync several Jira tenants. A sync job has
>   `connectionId`; a ticket records `syncConnectionId` (external ids are only
>   unique *within* an account — two sites both have `HELP-1`). Credential
>   resolution **fails closed**: a disabled or deleted link never falls back to
>   another tenant's account. ConnectWise is deliberately excluded from
>   connections until its client is de-singletoned. A Jira connection's
>   `baseUrl` is immutable after creation because the connection id is the
>   ticket's tenant identity; use a new connection for a different site. Jira
>   jobs must select that connection explicitly; credential rotation resets the
>   watermark/health revision of every linked job.
> - **Ticket sync has one admin home.** The old top-level Sync destination is
>   gone; Admin → Ticket Sync (`?admin=ticket-sync`) owns connection
>   add/edit/test, editable jobs, provider-neutral include/exclude filters,
>   unfiltered first-run acknowledgement, manual runs, and phone-safe guided
>   setup.
> - **`SyncRun` is operational truth.** Every manual/scheduled attempt records
>   success/degraded/error, duration, exact counters, latest issue, actor, and
>   linked record activity — including zero-ticket successes and failures before
>   fetch. Job cards show current-revision health, last attempt/success, and
>   consecutive failures; run history/detail is a full-screen phone dialog.
>   `lastSyncedAt` remains only an incremental watermark. Scope edits increment
>   `configRevision`, clear that watermark, and prevent an older in-flight run
>   from stamping it back. Starts are serialized by external account in
>   Postgres, including across backend replicas; account/scope edits serialize
>   against active runs.
> - **`syncScheduler`** runs enabled jobs; previously `runAllSync()` was only
>   reachable from the manual Run button.
> - **Conflicts are an unconditional hold** — previously a held conflict was
>   cleared on the next fetch and the local edit overwritten. Providers declare
>   `writableFields`, pushes send only a real delta and are verified against a
>   re-read, and `syncFilter.ts` gives every provider one include/exclude
>   filtering vocabulary (pushed into JQL where it is a safe superset).
> - **The rule:** remote error bodies are redacted before reaching `sync_log`,
>   API responses, or logs — a wrong `baseUrl` receives the Basic auth header
>   and can echo it back.

> **As of 2.6.0 ("Relations"):** ticket **merge** and
> **parent/child hierarchy**. Design + rationale:
> [docs/roadmap-relations-2.6.md](docs/roadmap-relations-2.6.md).
> - **The governing decision:** merge and hierarchy are **local-record
>   operations that never push**. No provider call is made by the merge path —
>   not a close, not a comment, not a link. Jira has no merge primitive, so any
>   push invented here would be a guess about intent applied to a system we
>   cannot roll back. Mapping merge onto a real `duplicates` link is a 3.0 item.
> - **Merge is a link plus a ledger.** The source is never deleted: its number is
>   already loose in email subject tokens and external references, so it stays a
>   resolvable tombstone (`mergedIntoId` + `mergedAt`, status plain `Closed` — no
>   new vocabulary value, so Kanban/saved views/automations are untouched).
>   `TicketMerge.undoPlan` (v2) records the exact note / attachment /
>   checklist-item / child ids that moved, the labels/devices **added to the
>   target**, and the source's **full** label/device sets — the last two are
>   different sets, and restoring from the "added" list alone permanently lost
>   any association both tickets shared. Unmerge replays precisely that rather
>   than guessing; a ledger that fails re-validation refuses the restore instead
>   of doing half of it, and every restore is scoped to the target the rows were
>   moved to so a stale ledger cannot steal a row from its current owner.
> - **A merged ticket stops reconciling, unconditionally** — a guard in
>   `twoWaySync` parallel to the existing conflict hold, plus one in the
>   read-only `upsertExternal` path so a remote fetch cannot resurrect a
>   tombstone. Its outcome is `merged`, deliberately distinct from `skipped`:
>   skipping degrades run health, whereas a tombstone left alone is the design
>   working, and collapsing the two would leave every run permanently degraded.
> - **The stop is stated, not implied.** Merging a two-way-synced source (or
>   across companies) requires the caller to echo back warning codes; without
>   them the route 400s with `requiresAcknowledgement`. The same gate applies to
>   MCP, so an agent cannot merge past a warning a human would have had to read.
> - **Mail threading follows the merge.** Every `imapService` path that lands on
>   an existing ticket — the three thread-resolution routes *and* the `P2002`
>   duplicate-recovery branch — funnels through `resolveMergeTarget()`, which walks
>   `mergedIntoId` (chains walked, not path-compressed; cycle- and depth-capped
>   because it runs on the inbound-mail hot path). Without it a customer's reply
>   opens correspondence on a closed tombstone nobody is watching.
> - **Note reparenting is push-safe by construction.** `pushUnsyncedNotes`
>   selects `externalId: null AND syncPending: true`, so an already-delivered
>   note can never be re-pushed to the target's remote. The one hole — a note
>   still queued for the source's remote, moved onto a target with no writable
>   remote — is closed by clearing `syncPending` at merge time and recording the
>   cleared ids for undo.
> - **Hierarchy is one level, enforced twice.** A ticket with a parent may not
>   itself be a parent, which removes cycle detection entirely. Checked under row
>   locks in `ticketRepository.setParent` **and** by a trigger created in
>   `db/pgExtras.ts` — the repository protects the application path, the trigger
>   protects the `psql` session at 2am, which is how this data actually gets
>   corrupted. Hierarchy is never pushed or pulled.

> **As of 2.7.0 ("Pass the Flinch Test"):** the three 3.0 product gaps —
> **customer portal**, **reporting**, **knowledge base** — all cross at once,
> deliberately breadth-first. Plan: [docs/roadmap-2.7.md](docs/roadmap-2.7.md);
> per-workstream notes in `docs/2.7-workstream-{a,b,c,d}-notes.md`.
> - **The SLA/event spine is the foundation, and the reason reporting is
>   trustworthy.** `TicketEvent` is an append-only fact table fed by a second
>   `eventBus` subscriber (alongside, not instead of, `audit_log`), with
>   company/team/assignee/priority **denormalised onto each row** so a report
>   grouped by company reflects the company *at the time*.
>   `TicketSlaSnapshot` freezes SLA targets when promised — previously "did we
>   hit SLA last quarter?" changed answer when someone edited a policy today.
>   Snapshots hold no FK to `SlaPolicy`, and **triggers reject UPDATE/DELETE on
>   both reporting tables**, so history is immutable even from `psql`.
>   `Note.workedAt` gives time entries a work date. The boot backfill is
>   idempotent on `(sourceAuditId, kind)` and deliberately **does not fabricate
>   historical SLA snapshots** — older promises stay explicitly unknown rather
>   than plausibly wrong.
> - **Reporting reports percentiles, never a bare mean.** p50/p90 via
>   `percentile_cont` in Postgres; a mean response time is dominated by outliers
>   and lies. Any window overlapping backfilled data is labelled *"estimates,
>   not recorded history"*. Chart colour comes from a **fixed validated
>   palette** with separate light/dark steps, **not** `theme.palette` — seven
>   user-selectable themes would otherwise destroy colourblind safety. Every
>   chart has a table view. The **TIME calendar** renders a technician's day so
>   the *gaps* are visible, and reports entries with no start/stop as *unplaced*
>   rather than dropping them.
> - **The portal's requester is a `Contact`, never a staff `User` with a role.**
>   Magic-link sign-in; sessions carry a scope with a DB CHECK enforcing exactly
>   one principal. The serialization boundary is an **explicit allowlist with
>   its own test**, so a new `Ticket` field cannot start leaking. Duplicate
>   contact emails **fail closed** — guessing between them would turn a CRM
>   data-quality problem into an authorization decision. Ownership transfer and
>   merge both **quarantine** a ticket from portal reads: owning the row is not
>   proof of entitlement to the prior conversation.
> - **Knowledge-base visibility is safe by construction** — the portal-facing
>   repository functions cannot express "internal", hard-code published+portal,
>   and re-check before serializing.
> - **`portal.enabled` gates all of it, default off.** Upgrading must never hand
>   a shop a live customer-facing surface it did not ask for. Enforced in the KB
>   seam, both portal route plugins, and per-request on live requester sessions,
>   so switching it off takes effect immediately rather than at session expiry.
> - **The rule:** "badly" means sparse and unpolished. It never means lying to
>   the user, skipping RBAC/audit/mobile, or shipping a metric that looks right
>   and isn't.

> **As of 2.7.1 ("Drafts you can find"):** the first real-install report on 2.7's
> knowledge base was "the KB doesn't work" — from a healthy deploy. New articles
> default to drafts, Browse lists published rows only, and the empty state
> advised rewording the search when nothing was published at all, so an author's
> articles simply were not there and nothing said why. Browse stays
> published-only (correct for a reader); what it now does is give the reason —
> authors see a count of the drafts the current filter is hiding plus a jump to
> Manage, the empty state stops blaming the wording, create is reachable from
> both modes, and the editor states what a draft means before it is saved.
> `GET /kb/articles` and `list_kb_articles` gain a `published` filter that
> `listForAuthors` already supported; it is **rejected** without
> `includeUnpublished` rather than silently ignored, because the staff listing is
> hard-coded to published rows and would answer "only drafts" with an empty list
> reading as "no drafts exist" — the same quiet lie the release fixes. **The
> lesson worth keeping:** a filter that silently does nothing, and an empty state
> that explains itself with a cause that cannot apply, are indistinguishable from
> a broken feature.

> **As of 2.7.2 ("The query nobody ran"):** both KB list endpoints had been
> returning **500** since 2.7.0 — `42883: function left(text, bigint) does not
> exist`. `LEFT(body_text, ${EXCERPT_LENGTH + 1})` binds a JS number, Prisma
> sends it as `int8`, and Postgres defines only `left(text, integer)`, so the
> statement failed at *plan time* for every caller regardless of rows.
> `listPublishedForStaff` and `listForAuthors` both used it, so there was no
> working list view at all; 2.7.1's discoverability fix was real but was the
> second bug, not the first. Fixed with a named `::int` cast
> (`EXCERPT_SQL_LENGTH`).
> - **The lesson, which is the durable part:** 826 tests passed while every
>   request 500'd. The unit suite mocks `$queryRaw`, and **a mock accepts any
>   string as SQL** — `expect(query.text).toContain('LEFT(body_text,')` proved
>   only that we composed the query, never that Postgres would run it. The
>   real-Postgres suite that could have caught it didn't cover either list
>   function and was gated behind `KB_POSTGRES_TESTS=1`, which nothing in CI
>   set; the workflow even declared a `DATABASE_URL` with no database behind it,
>   which is what made the skip look like configuration.
> - **Therefore:** raw SQL is only proven by executing it. Any change to a
>   `$queryRaw`/`Prisma.sql` statement needs a case in a `*.postgres.test.ts`
>   suite, and CI runs those in a separate `postgres-tests` job with a service
>   container so an unavailable runner fails visibly instead of skipping
>   silently. Asserting on composed SQL text is not coverage.

> **As of 2.8.0 ("Access & Signal"):** Portal v2 makes customer access a
> reviewable record, then closes the conversation with feedback rather than a
> silent auto-login or an untraceable score.
> - **Registration is a queue, not an entitlement.** `POST /portal/register`
>   always returns the same accepted response before matching or persistence;
>   it is throttled independently by normalized email and IP, and a domain match
>   is only a review hint. Admin-only `PortalRegistration` review atomically
>   reuses an exact-one Contact or creates one on the matched Company, records
>   the review, and creates the access record; no match or an ambiguous legacy
>   identity 409s rather than guessing. The magic link is dispatched after the
>   transaction, so SMTP latency cannot roll back an audited approval.
> - **`PortalGrant` is the access record.** It retains the contact/company as at
>   grant time, who granted/revoked it, both instants, and `effectiveFrom`; it is
>   audited and its history is listed per contact. `findUniqueRequesterByEmail`
>   now requires an active grant, so a uniquely matching CRM email alone no
>   longer becomes portal access when `portal.enabled` is switched on.
>   Revocation means revoked immediately, not just for the next login:
>   `portalGrantRepository.revoke()` deletes the contact's live portal
>   sessions and unredeemed magic links in the same transaction as the grant
>   update, reusing the credential sweep the ambiguous-identity path already
>   trusted, so a revoked contact cannot keep browsing on an existing cookie.
> - **The note default was a live safety bug, not a cosmetic checkbox.**
>   `POST /tickets/:id/notes` previously inferred `public` and sync-pending from
>   `noteType: 'note'`; because the composer had no visibility control, an
>   ordinary staff note silently became customer-visible and eligible to push to
>   Jira/ConnectWise. `visibility` now defaults to `internal`; only an explicit
>   `public` value queues/pushes it, and TicketDialog's unchecked lock-labelled
>   **Visible to customer** control makes that polarity visible at composition.
> - **Company scope is an opt-in widening, not an upgrade surprise.**
>   `portal.ticketScope` remains `own` unless an admin selects `company`; then
>   `portalRepository.resolveTicketWhere()` admits the requester's company
>   tickets from their active grant's `effectiveFrom`, plus their personally
>   requested tickets at any age. It re-validates the Contact/session identity
>   first and fails closed to no tickets if that identity no longer holds.
> - **Named technicians require both consents.** `portal.technicianIdentity`
>   stays anonymous by default, and `UserPortalProfile.optedIn` is the
>   technician's separate publication choice. `portalSerializer` selects an
>   explicit profile allowlist rather than login email; avatar URLs bind
>   `userId` and storage key with an HMAC-SHA256 signature, and their public
>   handler re-checks both named identity and opt-in on every read. Profiles
>   retain `avatarStorageBackend` because an avatar must still be read/deleted
>   from the backend it was written to after the storage default changes.
> - **CSAT is immutable customer input with a local close loop.**
>   `TicketFeedback` has a create/read-only repository surface, permits multiple
>   ratings per ticket, and snapshots ticket company/team/assignee at submission;
>   `feedback.submitted` notifies the assignee. Requesters can submit positive,
>   neutral, or negative feedback and — when enabled — mark a ticket Resolved;
>   self-solve resolves merge tombstones to their target before taking the same
>   scope-aware ownership lock.
> - **The report is recorded facts, not reconstructed history.**
>   `feedbackBreakdown()` groups submitted ratings by company and returns the
>   normal report envelope with reconstruction explicitly false; `/reports/feedback`
>   and `report_feedback` expose it, while ReportsView renders a grouped
>   positive/neutral/negative chart for the top ten companies and a table for
>   every returned row.

> **As of 2.8.1 ("Ledger & Log"):** process infrastructure, no behavior change. A dev-process
> discipline — Claude orchestrates, Codex CLI implements/reviews at one of three tiers
> (Luna/Terra/Sol) — is established via `docs/dev-process.md` and
> `.claude/agents/codex-{luna,terra,sol}.agent.md`, mirroring what already runs on two sibling
> projects; the standing rules are drawn from this repo's own incidents (2.7.2's mocked-`$queryRaw`
> outage, 2.7.1's empty-state gap, 2.8.0's note-visibility default, 1.12.0's email-signature crash),
> not imported wholesale. All 24 `RELEASE_NOTES_vX.Y.Z.md` files moved from the repo root to
> `docs/releases/`; the tag-triggered GitHub Release workflow and every link to them were updated to
> match.

> **As of 2.8.2 ("First Coat"):** phase one of an ongoing UX/quality pass — a shared motion system,
> not a new feature. `theme.ts` gained a `MuiCssBaseline` reduced-motion override (previously
> honored only by the Network map's canvas) plus shared `MuiButtonBase`/`MuiCard`/`MuiChip`/
> `MuiTableRow` transition tokens, so every clickable surface and card hover shares one hover/press
> feel instead of each component tuning its own (or none). The notification bell's badge pops on a
> live arrival. No schema/API change. Later phases will look at Kanban drag physics, route
> transitions, and the Reports charts individually.

> **As of 2.10.0 ("Sounding Line"):** sync gets a definite answer to *how much* reaches a PSA,
> and the admin console gets the kit-based redesign. **Sync scope:** tickets record their owning
> job (`Ticket.syncJobId`, migration `1_sync_scope` + a boot backfill where provable); the filter
> matches technicians by remote ID; ConnectWise pushes includes into its query; `POST
> /sync/preview` counts a first run; an owned ticket that leaves its job's filter gets one final
> reconcile and then `syncState = detached` with a stated reason, resuming automatically if it
> returns; full scans sweep owned tickets the remote no longer returns; bypass requests
> (`sync_bypass_requests`) pin a ticket on any admin's approval; New ticket / Send to PSA create
> in Jira or ConnectWise (`services/syncOutService.ts`). **Admin console:** `components/admin/kit.tsx`
> (page header, section card, setting row, empty state, icon+word status chip, toast) builds every
> panel; `AdminView.tsx` is a shell over one file per panel; the Overview scores setup readiness.
> **Release tooling:** `verify-baseline-upgrade.mjs` expects migrations after `0_init` — adoption
> must keep every pre-existing value and alter no 2.8 object, then apply every later migration.
> Rolling back to 2.9.0 by image swap is unsafe after first start (it can't read `detached`).

> **As of 2.9.0 ("True Bearing"):** the schema moves through **versioned migrations**, and the
> public surface stops overclaiming. `scripts/apply-schema.mjs` replaces `db push` in Compose and
> the Kubernetes init container: fresh databases get `prisma migrate deploy`; an existing 2.8.x
> `db push` database is **adopted as `0_init` only after a fingerprint** — `prisma migrate diff`
> against the frozen `prisma/baseline/schema-2.8.prisma` must show nothing beyond the two
> pgExtras-owned `ticket_events` B-tree indexes, or it is refused with nothing written. The rule is
> the one #51's review taught: *"a table called `tickets` exists" is not evidence of a schema.*
> `scripts/verify-baseline-upgrade.mjs` proves it in CI against real installs built by the published
> images. Docs: README integration-maturity table (Jira beta; ConnectWise/NinjaOne/Datto alpha),
> a site Pricing section in place of an unbacked hosting offer, `SECURITY.md`, a rehearsed
> `docs/backup-restore.md`, and an upgrade guide whose rollback advice is now true — an older
> `db push` image drops newer tables, so rollback means restoring the pre-upgrade backup.

Key design goals:
- Excellent standalone ticketing experience first
- Sync to/from external platforms second
- **MCP parity is a release invariant:** every ticket workflow exposed through web/REST must ship with equivalent MCP tools and protocol-level discovery/call coverage in the same change and release
- **Mobile-first web client — every view must remain usable on a 360px-wide touch screen (hard requirement; see [docs/mobile.md](docs/mobile.md))**
- Strong SOLID + GoF patterns at integration boundaries
- Full audit log on every mutation (revision history)

---

## Architecture

```
web-client (React + MUI)
     │  /api/* proxied by Vite dev server → backend:8060
     ▼
backend (Fastify + TypeScript)
     │  Prisma ORM  ·  auth (local/OIDC/SAML + sessions + RBAC)
     ▼
PostgreSQL :5432  ← source of truth
     │
  sync providers
     ├── ConnectWiseProvider  (two-way: CW Manage tickets + notes)
     ├── JiraProvider         (two-way: Jira Cloud issues + comments)
     ├── NetVizProvider       (probe → device ingest)
     ├── TacticalRmmProvider  (device sync + script runner)
     ├── NinjaOneProvider     (device sync + script runner — OAuth2 client-credentials)
     ├── DattoRmmProvider     (device sync + quick-job runner — OAuth2 password grant)
     └── imapService          (inbound mail → tickets since 1.6; scheduler-driven, not a TicketProvider)
```

GoF patterns in use:
- **Strategy** — `TicketProvider`, `DeviceProvider`, and `ScriptRunner` interfaces (see `src/providers/`, `src/runners/`)
- **Repository** — `src/repositories/` wraps all Prisma queries; routes never touch Prisma directly
- **Observer (append-only log)** — every mutation goes through `auditRepository.record()` before responding
- **Registry** — `src/rmm/registry.ts` maps a device-source key (`tactical_rmm` / `ninjaone` / `datto_rmm`) to an `RmmAdapter` bundling its config-check + `DeviceProvider` + script catalogue + live snapshot

### Multi-RMM (Tactical / NinjaOne / Datto)
Devices + scripts flow through two Strategy families keyed by provider:
`DeviceProvider` (sync) and `ScriptRunner` (scripts), with `rmm/registry.ts` as the
single lookup the routes use instead of hard-coding a platform. `/rmm/status`
reports every RMM's `configured`/`hasScriptCatalog`; `/scripts?provider=` and
`POST /devices/sync?provider=` select the RMM (both default to Tactical for
back-compat); `/devices/:id/live?provider=` and script-run bodies can select one
of a device's external references. `DeviceExternalRef` retains each provider's
external id while the legacy device columns mirror the primary source. External
sync resolves by provider reference, then MAC, company-scoped serial, or
hostname+company, so
one physical configuration record can merge telemetry from several RMMs without
losing local asset fields. NinjaOne and Datto both
authenticate with cached OAuth2 tokens (`ninjaService` client-credentials,
`dattoService` password grant against the fixed `public-client`). Datto script runs
are asynchronous **quick jobs** (queue a component UID, poll the job) and Datto
exposes no component catalogue over the API, so the run dialog collects the UID by
hand. Config for all three is seeded from env and editable in **Admin →
Integrations** (`ninjaone` / `datto` settings rows; DB wins). Adding another RMM =
a service client + a `DeviceProvider` + a `ScriptRunner` + one `RmmAdapter` in the
registry + the two enum values.

### Two-way ticket sync (Jira — BETA / ConnectWise — ALPHA)
External tickets sync in both directions, staying visible as external and badged by
their sync state. `TicketProvider` gained `canWriteBack` + `getTicket` /
`updateTicket` / `pushNote`; `ConnectWiseProvider` and `JiraProvider` (Jira Cloud
v3, ADF bodies, email+token auth) implement them. `services/twoWaySync.ts` owns the
reconcile: each ticket carries `syncState` (`synced` / `pending` / `conflict` /
`error`), a `remoteHash` fingerprint, and `syncedAt`. A local edit marks the ticket
`pending` (in the route layer, so inbound apply doesn't self-trigger) and kicks a
reconcile that pushes status/priority/assignee + unsynced notes. **Conflict policy
is flag-and-hold**: if the remote also changed since `syncedAt`, the ticket goes
`conflict` and auto-sync pauses until a human resolves it (`POST
/tickets/:id/resolve-conflict` with `local` or `remote`); `POST /tickets/:id/sync`
reconciles on demand. Batch sync (`syncService`) routes two-way providers through
reconcile instead of the blind inbound overwrite used for read-only sources. Config
for Jira lives on `Connection` records managed in **Admin → Ticket sync** (see 2.5.0
above); ConnectWise is still one legacy account from env / Admin. **Maturity:** Jira
has been exercised against one live Cloud tenant (the 2.5 `/search/jql` migration and
the 200-empty bad-credential finding both came from it) — beta. ConnectWise has
never been exercised against a live tenant and `connectionTest.ts` says so rather than
faking a pass — alpha. Keep README "Integration maturity", `docs/documentation.html`
integration tags, and this section in agreement when either changes.

**Sync scope (2.10.0; `docs/roadmap-sync-scope.md`).** What a job syncs is decided per job:
`Ticket.syncJobId` records the owning job (boot backfill assigns it where provable). The shared
filter (`services/syncFilter.ts`) matches technicians by remote ID (`assigneeId`: Jira accountId,
ConnectWise owner/resource identifier) and both providers push includes into the first-run query.
`services/syncScope.ts` is the pure decision table; when an owned, unpinned ticket leaves its job's
filter it gets one final reconcile (so "closed" or "reassigned" lands locally) and then
`syncState = detached` with a plain-language `syncDetachReason` — local copy kept, nothing travels,
automatic resume if it comes back into scope. Full scans sweep owned tickets the remote didn't return
(narrowed filters, moved boards). Anyone may request a bypass; any admin approves
(`services/syncBypassService.ts`), which pins the ticket (`syncScopePinned`). New ticket can create in
the PSA (`services/syncOutService.ts`, `POST /tickets/:id/sync-out`); sent tickets are pinned and
adopt the PSA's status/priority vocabulary. `POST /sync/preview` counts a job's first run.

### Auth flow (1.1.0)
- `middleware/auth.ts` runs on every request. It resolves a **session cookie** (browser login), a **personal access token** (`Authorization: Bearer adk_…`, resolved locally — see below), or an **OIDC bearer token** (API clients) to a `request.user` carrying a role, then enforces baseline RBAC (`readonly` can't mutate). `requireRole('admin')` gates admin surfaces. Public paths: `/ping`, `/probe/*`, and the `/auth/*` login endpoints.

### Personal access tokens / MCP auth
- **Personal access tokens (PATs)** let credential-limited programmatic clients — the **MCP voice agent** being the motivating case — authenticate *as a real user*. Users mint/revoke their own from the account menu (**API tokens**); the raw `adk_…` token is shown once and only its SHA-256 hash is stored (`ApiToken`, mirrors `Session`). A PAT carries the owner's role, so RBAC is unchanged. Minting is gated to interactive logins (a token can't farm more tokens); admins may revoke anyone's. Service: `services/auth/apiTokens.ts`; routes: `routes/apiTokens.ts`.
- **Audit attribution** stays the real user, tagged with the channel they came through: `actorFor(username, channel)` yields `alice` (web), `alice (api)` (token REST), or `alice (mcp)` (MCP). The actor flows via `request.actorSub`, so every existing repository audit records the right person + channel with no route changes. The MCP server is built per SSE connection bound to that connection's user (`buildMcpServer(actor)`) — MCP mutations are no longer a flat `'mcp'`.
- **Connecting MCP:** header-capable clients can point SSE at `/mcp/sse` with `Authorization: Bearer <token>` (see `.mcp.json`, which reads `${ANCHORDESK_TOKEN}`). OAuth-capable clients such as ChatGPT's custom connector run the full authorization-code + PKCE flow against **AnchorDesk's own built-in OAuth server** (see below). The `/mcp/*` endpoints are *not* public — they require a valid PAT, OIDC bearer, or session. With `OIDC_DISABLED=true` (dev) every request is the dev admin, including MCP.
- **Built-in OAuth server (MCP):** AnchorDesk is its own OAuth 2.0 authorization server for MCP, rather than delegating to the OIDC issuer — clients like ChatGPT require **Dynamic Client Registration** (RFC 7591), which few external IdPs allow, and self-hosting keeps the resource + authorization servers on one origin (what these clients expect). `/.well-known/oauth-protected-resource` advertises `APP_BASE_URL` as the authorization server; `/.well-known/oauth-authorization-server` (RFC 8414) points at `/oauth/register` (DCR — public clients, PKCE, no secret), `/oauth/authorize` (session-gated consent screen; an unauthenticated user is bounced to the SPA login via `?oauth_return=` and returned after sign-in), and `/oauth/token`. **The issued access token is a freshly minted PAT** for the approving user, so the existing bearer path validates it offline with zero new code and it's revocable from **Account → API tokens**. Auth codes are single-use, PKCE-S256-bound, and short-lived. Logic: `services/auth/oauthProvider.ts`; routes: `routes/oauth.ts`; nginx + Vite proxy `/oauth` and `/.well-known/oauth-authorization-server` to the backend. Adding these endpoints as an MCP connector: point ChatGPT's custom connector at `${APP_BASE_URL}/mcp/sse` — discovery, registration, and consent are automatic.
- Login flows live in `routes/auth.ts` → services in `services/auth/` (`password`, `sessions`, `oidcService`, `samlService`, `totp`, `authConfig`, `bootstrap`).
- Auth config is seeded from env on first boot into the `auth_settings` row, then editable from **Admin → Authentication** (DB wins). Secrets are write-only over the API.

---

## Local dev setup

### Prerequisites
- Node.js 22.12 or newer (CI baseline), npm
- Docker + Docker Compose

### 1. Start the database

```bash
docker compose up -d db adminer
```

Adminer (DB browser) runs at http://localhost:8081 — server `db`, user `stadmin`, db `anchordesk`.

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
# Edit backend/.env — at minimum set DATABASE_URL and OIDC_DISABLED=true for local dev
```

### 3. Run Prisma migrations

```bash
cd backend
npx prisma migrate deploy # apply the committed migrations
npx prisma studio         # optional: visual DB browser at localhost:5555
```

### 4. Start backend and frontend

```bash
# Terminal 1
cd backend && npm start

# Terminal 2
cd web-client && npm run dev
```

Frontend binds to 127.0.0.1 on port 5173. Open http://localhost:5173 for the default OAuth origin.
All `/api/*` requests proxy to backend:8060. Keep the dev server on loopback.

### 5. Full Docker stack (production-like)

```bash
docker compose up --build
```

Services: frontend :5173, backend :8060, PostgreSQL :5432, Adminer :8081.

> **Logging in:** with `OIDC_DISABLED=true` every request runs as a dev admin (no login screen). For a real login, set `AUTH_SESSION_SECRET` + `BOOTSTRAP_ADMIN_PASSWORD` — the first boot creates a local admin; MFA enrollment is then required on first sign-in (set `MFA_REQUIRED=false` to skip).

---

## Environment variables

See [backend/.env.example](backend/.env.example) for the full list.

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | `postgresql://user:pass@host:5432/anchordesk` |
| `APP_BASE_URL` | Prod | Public URL; builds OIDC/SAML callback URLs |
| `AUTH_SESSION_SECRET` | Prod | Signs session cookies (`openssl rand -hex 32`) |
| `BOOTSTRAP_ADMIN_PASSWORD` | First boot | Creates first local admin when users table is empty |
| `AUTH_LOCAL_ENABLED` | Optional | `false` = SSO-only |
| `MFA_REQUIRED` | Optional | TOTP MFA for local accounts — **on by default** |
| `OIDC_ISSUER_URL` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | Optional | OIDC SSO (env seed; editable in Admin) |
| `SAML_ENTRY_POINT` / `SAML_ISSUER` / `SAML_IDP_CERT` | Optional | SAML 2.0 SSO |
| `OIDC_DISABLED` | Dev only | Set `true` to skip auth entirely (every request = dev admin) |
| `CWM_*` / `TRMM_*` / `SMTP_*` | Optional | ConnectWise / Tactical RMM / mail |

### OIDC provider examples

**Azure AD:**
```
OIDC_ISSUER_URL=https://login.microsoftonline.com/<tenant-id>/v2.0
```

**Authentik:**
```
OIDC_ISSUER_URL=https://authentik.yourdomain.com/application/o/<app-slug>/
```

---

## API endpoints

### Auth (1.1.0)

| Method | Path | Description |
|---|---|---|
| GET | `/auth/config` | Public — which login methods are enabled |
| POST | `/auth/login` | Local login → session cookie (or `mfaRequired`/`enrollmentRequired`) |
| POST | `/auth/mfa/verify` `/setup` `/enable` | TOTP verify / enroll (QR) / confirm |
| DELETE | `/auth/mfa` | Disable own MFA |
| GET | `/auth/oidc/login` · `/auth/oidc/callback` | OIDC SSO handshake |
| GET | `/auth/saml/login` · POST `/auth/saml/callback` · GET `/auth/saml/metadata` | SAML SSO |
| GET | `/auth/me` · POST `/auth/logout` · POST `/auth/password` | Current user / logout / change own password |
| PUT | `/auth/theme` | Save the current user's validated palette id |
| PUT | `/auth/kanban-columns` | Save/reset the current user's ordered board statuses |
| GET/PUT | `/auth/portal-profile` | Technician's opt-in portal display profile (login email is not published) |
| POST | `/auth/portal-profile/avatar` | Technician avatar upload (PNG/JPEG/GIF/WebP; 2 MiB maximum) |
| GET/POST | `/auth/tokens` · DELETE `/auth/tokens/:id` | Self-service personal access tokens (list / mint / revoke) |
| * | `/users`, `/users/:id`, `/users/:id/password` | Admin user CRUD (admin role) |
| GET/PATCH | `/auth/settings` | Admin: view/edit auth config (admin role) |

### Local tickets (PostgreSQL — source of truth)

| Method | Path | Description |
|---|---|---|
| GET | `/tickets` | List tickets — **paged** `{ items, total, page, pageSize }` (filters include status, assignee, company, label, `teamId`, typed `cf.<key>` equality, q, closed visibility, `parentId`, `hasParent`, `includeMerged`, page, pageSize) |
| GET | `/tickets/search?q=` | **Postgres full-text search** (ranked) |
| GET | `/tickets/:id` | Get one ticket with notes and its read-only feedback trail |
| POST | `/tickets` | Create ticket (`dueAt`: optional ISO 8601 manual deadline) |
| PATCH | `/tickets/:id` | Update ticket fields (`dueAt`: ISO 8601, or `null` to restore the SLA resolution target) |
| DELETE | `/tickets/:id` | Soft-delete (status → Deleted) |
| GET | `/tickets/:id/history` | Full audit log for this ticket |
| GET | `/tickets/:id/merge-preview?targetId=` | Dry run: what would move, plus warnings and blockers |
| POST | `/tickets/:id/merge` | `{ targetId, acknowledge? }` — 400 with `requiresAcknowledgement` until every warning is echoed back; 409 on a blocker |
| POST | `/tickets/:id/unmerge` | Replays the merge ledger exactly; 422 if that ledger is unreadable |
| GET | `/tickets/:id/children` | Child tickets (one level) |
| GET | `/tickets/:id/notes` | List notes |
| POST | `/tickets/:id/notes` | Add note; internal unless `visibility: 'public'` is explicit |
| PATCH | `/tickets/:id/notes/:noteId` | Edit note |
| DELETE | `/tickets/:id/notes/:noteId` | Delete note |
| GET | `/tickets/:id/time` · POST | Total logged minutes / log time (duration **or** `start`+`stop`) |
| POST | `/tickets/:id/email` | Send HTML email from the ticket — sanitized, threaded, recorded as an `email` note |
| GET | `/mail/status` | SMTP config status for the composer (no credentials) |

### Customer portal (2.8.0)

| Method | Path | Description |
|---|---|---|
| POST | `/portal/register` | Public, portal-enabled self-registration; returns one generic accepted response and is rate-limited by email and IP |
| GET | `/portal-registrations?status=` | Admin: review queue (`pending`, `approved`, or `rejected`) |
| POST | `/portal-registrations/:id/approve` · `/reject` | Admin: approve atomically (Contact + grant + post-commit magic link) or reject one pending request |
| GET | `/contacts/:id/portal-grants` | Portal-grant history for a contact, newest first |
| POST | `/contacts/:id/portal-grant` · `/revoke` | Grant a contact access (optional `effectiveFrom`) or revoke its active grant |
| GET/PATCH | `/portal-settings` | Admin: portal gate plus `ticketScope`, technician identity, attachment, and self-solve settings |
| GET/PATCH | `/feedback-settings` | Admin: CSAT enablement and solve-time prompt settings |
| GET | `/portal-profile-avatar/:token` | Public HMAC-signed avatar read; returns only while named identity and technician opt-in remain live |
| POST | `/portal/tickets/:id/feedback` | Requester: submit positive/neutral/negative feedback with an optional comment (when CSAT is enabled) |
| POST | `/portal/tickets/:id/solve` | Requester: mark an accessible ticket Resolved (when self-solve is enabled) |

### Teams, fields, automation, and views (2.1.0)

| Method | Path | Description |
|---|---|---|
| GET | `/teams` · `/teams/:id` | Authenticated team/membership lookup for queues and pickers |
| POST/PATCH/DELETE | `/teams/*` | Admin team CRUD and membership management |
| GET | `/custom-fields` | Active definitions; `includeArchived=true` is available to admins |
| POST/PATCH/DELETE | `/custom-fields/*` | Admin definition management; deletion archives to preserve ticket data |
| GET/POST/PATCH/DELETE | `/automations/*` | Admin event-rule management, including SLA escalation rules |
| GET/POST/PATCH/DELETE | `/views/*` | Own plus shared saved filters; only admins may publish/edit shared views |
| GET/POST/DELETE | `/devices/:id/external-refs/*` | Provider identities attached to one physical device |

### Reporting (2.8.0)

| Method | Path | Description |
|---|---|---|
| GET | `/reports/feedback` | Staff: recorded positive/neutral/negative feedback counts by company; accepts the normal report filters |

### External ticket sync (2.5.0)

| Method | Path | Description |
|---|---|---|
| GET/POST | `/connections` | Admin: list/create Jira account credentials (safe DTO; secrets never returned) |
| PATCH/DELETE | `/connections/:id` | Admin: rotate credentials/edit/delete; Jira site identity is immutable and referenced rows block deletion |
| POST | `/connections/:id/test` | Admin: non-mutating identity + visible-project check |
| GET/POST | `/sync/providers` | Admin: list/create jobs with safe scope/filter config and explicit run health |
| PATCH/DELETE | `/sync/providers/:providerId` | Admin: edit or delete a job |
| POST | `/sync/run?provider=` | Admin: run one job or all enabled jobs |
| GET | `/sync/runs` · `/sync/runs/:runId` | Admin: durable attempt summaries and bounded record-level activity |
| GET | `/sync/log` | Admin: recent record-oriented activity (legacy/detail endpoint) |

### ConnectWise passthrough (requires CWM_* env vars)

| Method | Path | Description |
|---|---|---|
| GET | `/cw/tickets/open` | Open tickets from CW board |
| GET | `/cw/tickets/:ticketId` | Single CW ticket |
| GET | `/cw/tickets/:ticketId/notes` | CW ticket notes |
| GET | `/cw/tickets/by-resource/:resource` | CW tickets filtered by technician |

### Utility
| GET | `/ping` | Health check — returns `pong` |

---

## Key files

| File | Purpose |
|---|---|
| `backend/prisma/schema.prisma` | Database schema (single source of truth for DB structure) |
| `backend/src/db/prisma.ts` | Singleton PrismaClient |
| `backend/src/repositories/ticketRepository.ts` | All ticket DB operations + audit recording |
| `backend/src/repositories/noteRepository.ts` | All note DB operations + audit recording |
| `backend/src/repositories/auditRepository.ts` | Audit log write + query |
| `backend/src/repositories/userRepository.ts` | User CRUD + SSO upsert + TOTP helpers (secrets never serialized) |
| `backend/src/repositories/portalGrantRepository.ts` · `portalRegistrationRepository.ts` | Audited portal access provenance and the admin-reviewed self-registration queue |
| `backend/src/repositories/userPortalProfileRepository.ts` | Technician-owned portal identity/profile and avatar storage coordinates |
| `backend/src/repositories/ticketFeedbackRepository.ts` | Immutable customer-feedback writes and staff read trail |
| `backend/src/repositories/teamRepository.ts` · `customFieldRepository.ts` · `savedViewRepository.ts` | Team queues, custom-field definitions, and owner-scoped saved filters |
| `backend/src/services/automation/` · `automationRepository.ts` | Pure rule evaluation + event-driven, audited actions and SLA escalation |
| `backend/src/repositories/deviceRepository.ts` | Local asset record, provider-reference identity/merge, and ticket links |
| `backend/src/middleware/auth.ts` | Unified session + bearer auth, RBAC (`requireRole`) |
| `backend/src/services/auth/` | `password`, `sessions`, `oidcService`, `samlService`, `totp`, `authConfig`, `bootstrap` |
| `backend/src/routes/auth.ts` | Login flows (local/OIDC/SAML), MFA, logout, self-service |
| `backend/src/routes/users.ts` | Admin user management + `/auth/settings` |
| `backend/src/db/pgExtras.ts` | Postgres full-text + partial indexes; ticket numbering, `pg_trgm`, and legacy external identity are fail-closed startup invariants |
| `backend/src/providers/TicketProvider.ts` | **Strategy interface** for external sync sources |
| `backend/src/repositories/connectionRepository.ts` · `syncProviderRepository.ts` · `syncRunRepository.ts` | External accounts, editable job scope/revisions, and durable run health |
| `backend/src/services/syncService.ts` · `syncScheduler.ts` | Shared manual/scheduled reconciliation path; durable account-level overlap guard |
| `backend/src/services/merge/mergeService.ts` · `mergeLedger.ts` | Reversible ticket merge (never pushes) + the re-validated undo inventory |
| `backend/src/providers/NetVizProvider.ts` | netviz device-ingest normalizer (**owns the wire contract**) |
| `backend/src/services/mail/MailTransport.ts` | **Strategy interface** for outbound mail (SMTP impl alongside) |
| `backend/src/services/mail/ticketMail.ts` | Send + thread + record an email on a ticket (route delegates here) |
| `backend/src/services/mail/threading.ts` · `sanitizeHtml.ts` | Pure RFC 5322 threading helpers · shared inbound/outbound HTML sanitizer |
| `backend/src/services/portalVocab.ts` | Canonical portal-registration and feedback-rating vocabularies |
| `backend/src/services/portalProfileAvatar.ts` | HMAC-signed portal-avatar URL, validation, and storage-key helpers |
| `backend/src/routes/tickets.ts` | CRUD + full-text search for local tickets |
| `web-client/src/api/client.ts` | Frontend API client — all fetch calls go here |
| `web-client/src/auth/` | `AuthContext`, `LoginView`, `AccountMenu` |
| `web-client/src/components/DeviceInventoryView.tsx` | Provider-neutral device inventory, external references, and linked tickets |
| `web-client/src/components/AdminView.tsx` | Admin console shell: rail/section switcher, `?admin=` routing, toast provider. One panel per section in `components/admin/*Panel.tsx` |
| `web-client/src/components/admin/kit.tsx` · `nav.tsx` · `AdminRail.tsx` | The console kit (`AdminPage`, `SectionCard`, `SettingRow`, `EmptyState`/`EmptyRow`, `StatusChip`, `PanelLoading`/`PanelError`, `CopyField`, `useAdminToast`, `hideOnPhone`) — build new panels from it, colors from the palette only; section registry (labels, descriptions, search keywords); desktop rail + phone bottom-sheet switcher |
| `web-client/src/components/admin/OverviewPanel.tsx` | Stat tiles, setup readiness (`buildChecks` over integrations/auth/SLA/mailboxes/probes), activity timeline |
| `web-client/src/components/admin/TicketSyncPanel.tsx` · `SyncRunHistoryDialog.tsx` | Connection/job setup, filters, truthful health, and activity drill-down |
| `backend/src/services/syncScope.ts` · `syncFilter.ts` · `repositories/syncScopeRepository.ts` | Sync scope: per-job ownership, technician-ID filters, detach/resume with reasons |
| `backend/src/services/syncBypassService.ts` · `syncOutService.ts` · `syncScopeQueries.ts` · `routes/syncScope.ts` | Bypass requests, create-in-PSA, people picker and first-run preview |
| `web-client/src/components/SyncScopeBar.tsx` · `admin/SyncBypassQueue.tsx` | Ticket view: why sync stopped, bypass request/approve, Send to PSA; admin approval queue |
| `web-client/src/App.tsx` | Main React component, auth gating, state management |
| `docs/architecture.md` | Architecture diagram and pattern rationale |
| `docs/schema.md` | Database schema documentation |
| `docs/providers.md` | How to add ticket providers and device/RMM adapters |
| `docs/dev-process.md` | Codex CLI routing policy (Luna/Terra/Sol), worktree conventions, and the standing rules this project has actually learned from |
| `docs/releases/` | Full per-version `RELEASE_NOTES_vX.Y.Z.md` history (see `CHANGELOG.md` at the repo root for the condensed log) |

---

## Adding a new sync provider

See [docs/providers.md](docs/providers.md).

Short version:
1. Create `backend/src/providers/YourProvider.ts` implementing `TicketProvider`
2. Add your provider type to the `ProviderType` enum in `prisma/schema.prisma`
3. Insert a row into `sync_providers` with your config JSON
4. Wire it into the sync service (Phase 3)

---

## Running tests

```bash
# Backend (Node.js 22.12+, matching CI)
cd backend
npm ci
npx prisma validate
npx prisma generate
npm test
npm run build

# Frontend
cd ../web-client
npm ci
npm test
npm run lint
npm run build
```

Backend tests use **Jest 30 + @swc/jest** (`backend/jest.config.js`) — SWC
transpiles TS for tests while `npm run build` (TypeScript 7 native `tsc`) owns
type checking, matching CI order. The dev runner is **tsx** (`npm start` =
`tsx watch src/index.ts`). The security-critical
auth primitives are covered in `backend/src/services/auth/__tests__/` (password
hashing, TOTP, recovery codes) plus provider normalization, custom-field
validation, automation evaluation, and auth serializers/guards. New DB-touching
tests should target the repositories/routes. UI changes also run the mocked
desktop drive and mobile screenshot matrix described in `docs/mobile.md`.

---

## Database schema changes

Generate and apply every relational schema change through a versioned
migration:

```bash
cd backend
npx prisma migrate dev --name describe_your_change   # generates + applies the migration
```

The generated file under `backend/prisma/migrations/` is part of the diff and
gets reviewed like code. `db push` is acceptable only against a scratch
database that is about to be discarded. Any committed `schema.prisma` change
without a matching migration fails CI.

Schema ownership has three layers. Prisma migrations own relational DDL.
`backend/src/db/pgExtras.ts` owns PostgreSQL-only objects that Prisma cannot
express and asserts the critical subset on every boot. Partial indexes,
cross-column checks, triggers, and similar objects belong there rather than in
a Prisma migration. `backend/src/db/dataMigrations.ts` owns idempotent row-level
repairs that run on every boot.

**Adopting pre-migration installs is 2.8.x-only and fingerprinted twice.**
`scripts/apply-schema.mjs` records `0_init` against an existing `db push`
database only after (1) `prisma migrate diff` shows it equals the frozen
`prisma/baseline/schema-2.8.prisma` apart from the two pgExtras-owned B-tree
indexes, and (2) a catalog check confirms the objects that diff cannot see —
the 2.8 CHECK constraint, the three append-only/hierarchy triggers, and each
allowlisted index's real definition. Anything else is refused with nothing
written; adoption outside the `public` schema is refused outright. Never edit
`schema-2.8.prisma` or `0_init` — CI asserts they are the same schema, and the
fixtures under `prisma/baseline/fixtures/` are real installs from the published
images. `scripts/verify-baseline-upgrade.mjs` is the proof; run it (it needs a
Postgres role that can `CREATE DATABASE` and `psql` on PATH) after touching
`apply-schema.mjs`. See `prisma/baseline/README.md`.
