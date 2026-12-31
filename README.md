<div align="center">

# AnchorDesk
<img width="1440" height="960" alt="AnchorDesk Kanban board showing ticket cards with SLA, label, source, and sync badges" src="docs/assets/screenshots/anchordesk-board.jpg" />

**A local-first ticketing platform for MSPs and IT teams — that also sees and acts on the machines behind the tickets.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/Spillers-Technology/AnchorDesk?color=6750A4)](https://github.com/Spillers-Technology/AnchorDesk/releases)
[![Build images](https://github.com/Spillers-Technology/AnchorDesk/actions/workflows/publish-images.yml/badge.svg)](https://github.com/Spillers-Technology/AnchorDesk/actions/workflows/publish-images.yml)
[![Stack](https://img.shields.io/badge/stack-React%20·%20Fastify%20·%20Prisma%20·%20PostgreSQL-555.svg)](#architecture)

[**Website**](https://spillerstech.us/AnchorDesk/) · [Quickstart](#quickstart) · [Architecture](#architecture) · [API](#api) · [Docs](docs/)

</div>

---

## What it is

**AnchorDesk** is a self-hosted ticketing system where your **local PostgreSQL database is the source of truth**. External platforms — ConnectWise Manage, IMAP mailboxes, network probes, and RMM tools — feed the local store without becoming a hard dependency. Run it standalone, then connect the pieces of your stack you actually use.

What sets it apart from a plain helpdesk: each ticket can become an operations cockpit. Link the **devices** involved, inspect their source and status, run RMM scripts, send email, and keep the resulting activity on the ticket. Core changes are recorded in an **append-only audit log** with actor and before/after data.

And it travels: the web client is **mobile-first**, so triaging the board, replying to a customer, or running a script from a phone in the field works as well as it does at a desk.

<div align="center">
<img width="360" alt="AnchorDesk Kanban board on a phone: full toolbar, SLA and label chips, and touch-visible card actions at 360px" src="docs/assets/screenshots/anchordesk-mobile-board.jpg" />
</div>

## What ships in 2.15

Version 2.15.1 adds [technician portraits](docs/releases/RELEASE_NOTES_v2.15.1.md) to the assignee picker. Pick yourself by the **You** label, or check the role and username to tell people with the same name apart.

[Try a sample ticket](https://spillerstech.us/AnchorDesk/#demo) or [tour the desktop and phone screens](https://spillerstech.us/AnchorDesk/#views). Edit a title in place, filter activity and switch between notes, time and files without losing your draft. See the [ticket workspace release notes](docs/releases/RELEASE_NOTES_v2.15.0.md) for shortcuts and upgrade details.

### Also in 2.14 and 2.13

- **Staff and admin workflows over MCP.** Connect through Streamable HTTP or SSE with the same role checks.
- **Project dashboards.** Follow ticket progress, checklist completion and immediate child tickets across projects.

### Also in 2.12

Set the maximum ticket attachment size under **Admin → Integrations → Attachment storage**. The default is 25 MiB. The staff and customer portals support up to 2,048 MiB per file and display progress during large uploads.

### Also in 2.11

- **Projects and contracts.** Filter the board by project and see the inherited service expectations and SLA deadlines on the ticket.
- **Markdown ticket descriptions.** Open tickets render headings, lists, tables, links, and fenced code.
- **Device inventory.** See linked tickets and provider references on one device record. Connect NetViz 1.2 or later to import probe and company assignments.

### Also in 2.10

- **🧭 Sync scope** — each sync job owns the tickets it imported and filters technicians by their Jira or ConnectWise identity; preview a job's size before enabling it; a ticket that leaves a job's scope stops syncing *and says why*, with a bypass request any admin can approve; and new tickets can be created straight in the PSA. See [docs/roadmap-sync-scope.md](docs/roadmap-sync-scope.md).
- **🛠️ Admin console redesign** — an Overview that scores setup readiness from your real settings, *Find a setting* search, a phone-friendly section switcher, and one consistent design across every panel.

From 2.9:

- **🧱 Versioned schema migrations** — upgrades apply committed, recorded migrations instead of reconciling the schema to whatever image is running. An existing 2.8.x install is adopted as the baseline only after its schema is verified; anything else is refused rather than half-migrated. See [docs/upgrading.md](docs/upgrading.md).

From 2.8:

- **🚪 Customer portal** (2.7–2.8) — requesters sign in by magic link to submit and follow their own tickets. Access is a reviewable record: self-registration lands in an admin approval queue, each contact's access is an audited, revocable grant, company-wide visibility is an opt-in widening, and technicians stay anonymous unless both the shop and the technician opt in. The whole portal is **off by default**.
- **📊 Reporting you can defend** (2.7) — response and resolution times as p50/p90 percentiles from an append-only event history, SLA targets frozen at the moment they were promised, a TIME calendar that shows a technician's unlogged gaps, and CSAT grouped by company. Any window touching backfilled data says so on the chart; every chart has a table view.
- **📚 Knowledge base** (2.7) — internal and portal-visible articles with drafts, authored in the ticket editor and searched with the same full-text + trigram stack as tickets.
- **⭐ Customer feedback and self-solve** (2.8) — requesters rate support positive / neutral / negative with an optional comment, and can mark their own ticket solved. Ratings are immutable once submitted.
- **🔗 Ticket merge and parent/child** (2.6) — merges are reversible through a recorded ledger, never push anything to an external system, and keep mail threading on the surviving ticket; one-level hierarchy is enforced by both the application and a database trigger.
- **🔍 Sync you can check** (2.6) — several Jira accounts per install, a non-mutating connection test, editable sync jobs with include/exclude filters, and a run history that separates Healthy, Degraded, and Failed from the incremental watermark.

**Also landed recently:** checklists with reusable templates, a reworked admin console with a visual automation builder, a first-run setup wizard, and enforced ticket vocabulary (2.4); manual ticket deadlines, draggable Kanban columns, and the Fastify 5 / React 19 platform refresh (2.2); team queues, saved views, SLA escalation, and multi-RMM configuration records (2.1); built-in OAuth 2.0 + PKCE for MCP clients such as ChatGPT (1.16).

### Integration maturity

| Integration | Status | What that means |
|---|---|---|
| IMAP / SMTP email | Available | The core email-to-ticket path; any standards-compliant mailbox and relay |
| netviz probes | Available | Reference device-discovery probe, maintained alongside AnchorDesk |
| Tactical RMM | Available | The original RMM adapter |
| Jira Cloud (two-way) | **Beta** | Exercised against one live Jira Cloud tenant; conflict handling is flag-and-hold |
| ConnectWise Manage (two-way) | **Alpha** | Written to the published API but **never exercised against a live tenant**; its connection test is not implemented yet and says so |
| NinjaOne, Datto RMM | **Alpha** | Written to the published APIs; not yet validated against a paid tenant |

Promoting ConnectWise, NinjaOne, and Datto out of alpha is a 3.0.0 gate — see [docs/roadmap-3.0.0.md](docs/roadmap-3.0.0.md). If you run one of them and would test against a real tenant, that is exactly the design-partner conversation we want (see [Support and pricing](#support-and-pricing)).

The core platform also includes:

- **✉️ Multi-identity email** — send as shared boxes (help@, support@) or a personal alias on your SMTP domain, with **Cc/Bcc**, contact **autocomplete**, per-tech **signatures**, reusable **boilerplate templates**, and paste/drop **inline images**. The From header uses the chosen identity while the SMTP envelope stays your relay so SPF/DKIM still pass. <sub>(Your relay must allow sending as the chosen From address — normal for same-domain aliases; if it enforces sender = auth-user it will reject and AnchorDesk surfaces a clear error.)</sub>
- **🏷️ Labels & mailbox tagging** — managed, colored labels on tickets; each IMAP mailbox can auto-apply a label so catchall vs help@ vs a personal inbox arrive tagged differently.
- **🖼️ Inline images** — images in emails and internal notes render inline (lazy-loaded, never overflowing the timeline); inbound inline images are captured as attachments.
- **🧾 Script logs on the ticket** — RMM script runs append their output to the ticket timeline (live).
- **⬇️ Download ticket** — export a ticket to a self-contained printable HTML document (activity + inline attachments) for Print → PDF.
- **🔎 Fuzzy search** — typo-tolerant Postgres `pg_trgm` search combined with full-text, reaching across priority, ticket number, and the conversation/timeline.
- **📎 Attachments** — drag-and-drop files onto a ticket or attach them to an outgoing email; inbound email attachments are captured automatically. Bytes live on local disk or any **S3-compatible** store (AWS S3, MinIO, Cloudflare R2, Backblaze B2), selectable by env var or in **Admin → Integrations**.
- **🔔 Live updates & notifications** — a WebSocket channel pushes ticket, note, and SLA changes in real time: lists, the Kanban board, and the open ticket update without a refresh, and a notification bell alerts you to assignments, customer replies, and SLA risk.
- **⏰ SLA tracking + manual deadlines** — per-priority / per-company response & resolution targets with live countdown chips (green → amber → red) on lists, cards, the board, and the ticket; an explicit ticket deadline can override the resolution target without changing the response clock, and warning/breach events can notify directly or drive escalation rules.
- **🎫 Local-first ticketing** — create and edit tickets, route teams, assign technicians, manage custom fields and notes, save filtered views, and use card/table/Kanban layouts. The list is server-paginated with server-side search and filtering, so it scales past large ticket counts.
- **🧰 Ticket cockpit** — one ticket view with status, priority, source, company & contact, assignee picker, activity timeline, time tracking, linked devices, script jobs, and email.
- **🏢 Companies & contacts (CRM)** — first-class company and contact records, company pages, company-scoped tickets and devices, and inline contact creation from a ticket.
- **⏱️ Time tracking** — log billable time as a quick duration or a start/stop window; entries total per ticket and are editable on the timeline.
- **📥 Email-to-ticket** — poll one or more IMAP mailboxes, create tickets from new messages, and thread replies into existing tickets by `In-Reply-To` and `References`, preserving sanitized inbound HTML.
- **📤 Ticket email** — compose sanitized **HTML** replies from inside a ticket with a rich-text editor; outbound mail sets threading headers so customer replies land back on the same ticket, rendered as an inbound/outbound conversation on the timeline.
- **🧭 Admin console** — live ticket/device/probe/user/mailbox counts, recent activity, user and auth management, integration settings, mailbox management, inventory, and an audit-log viewer.
- **🔐 Auth + RBAC** — local accounts, OIDC, and SAML 2.0 can run side by side. TOTP MFA is required by default for local accounts, with `admin`, `technician`, and `readonly` roles.
- **🖥️ Device inventory + network map** — ingest devices from [netviz](#probes--devices), sync them from multiple RMMs, or add them manually; retain local asset/lifecycle data, group the radial map by probe or company, and link devices to tickets.
- **⚡ RMM actions** — Tactical RMM, NinjaOne, and Datto RMM adapters can share one device through provider-specific references, expose selectable live snapshots, run scripts or quick jobs through the chosen provider, and retain job status/output.
- **🔄 Two-way ticket sync** — ConnectWise Manage and Jira Cloud can reconcile ticket status, priority, assignee, and notes in both directions. Conflicts are flagged and held until a human keeps local or remote changes. Jira is beta (exercised against a live Cloud tenant); ConnectWise is alpha (never exercised against a live tenant) — see [Integration maturity](#integration-maturity).
- **📝 Audit history** — ticket, note, device, user, mailbox, and other managed-record changes append actor-attributed history; admins can browse recent events across entities.
- **🤖 MCP server** — built-in [Model Context Protocol](https://modelcontextprotocol.io) tools let authenticated agents manage tickets, complete ticket checklists, administer reusable checklist templates (admin role), add notes/time/email, work with labels/teams/custom fields/saved views, search, and read history. Header-capable clients can use AnchorDesk personal access tokens; OAuth-capable clients such as ChatGPT can discover AnchorDesk's own authorization server, dynamically register, ask the user for consent, and receive a revocable per-user token.
- **📦 Self-hosting included** — Docker Compose, Kubernetes manifests, and tagged backend/web images on GHCR.

## Architecture

```text
web-client (React + MUI)
     │  /api/* + /mcp proxied to backend
     ▼
backend (Fastify + TypeScript)
     │  Prisma ORM · local/OIDC/SAML auth · RBAC · schedulers · MCP server
     ▼
PostgreSQL  ← source of truth (tickets, notes, audit, users, devices, mailboxes, script jobs)
     ▲
     │  adapters and pollers
     ├── ConnectWise / Jira    (two-way tickets + notes)
     ├── NetVizProvider        (probe → device ingest)
     ├── Tactical / Ninja / Datto RMM (device sync + scripts)
     └── IMAP / SMTP           (email-to-ticket + outbound mail)
```

Design patterns at the integration boundary:

- **Strategy** — `TicketProvider`, `DeviceProvider`, and `ScriptRunner` interfaces (`backend/src/providers/`, `backend/src/runners/`).
- **Repository** — `backend/src/repositories/` wraps Prisma queries for the application routes.
- **Append-only audit log** — repositories record managed-record changes with actor and before/after values.

See [docs/architecture.md](docs/architecture.md) for the full diagram and rationale.

## Quickstart

**Prerequisites:** Node.js 22.12 or newer (the CI baseline) and Docker with Compose.

Create a root `.env` for Compose:

```dotenv
DB_NAME=anchordesk
DB_USER=mtapp
DB_PASSWORD=change-me
```

Then start the database and configure the backend:

```bash
# PostgreSQL + Adminer DB browser (:8081)
docker compose up -d db adminer

# Backend configuration
cp backend/.env.example backend/.env
# Match DATABASE_URL to the Compose values above:
# postgresql://mtapp:change-me@localhost:5432/anchordesk
# For quick local development, set OIDC_DISABLED=true.
# For a real login, set AUTH_SESSION_SECRET, ENCRYPTION_KEY,
# and BOOTSTRAP_ADMIN_PASSWORD instead.

# Install dependencies and deploy the committed migrations
cd backend
npm ci
npx prisma migrate deploy
```

Run the backend and frontend in separate terminals:

```bash
cd backend && npm start                       # :8060
cd web-client && npm ci && npm run dev        # :5173
```

Open **http://localhost:5173**. The dev server listens on IPv4 loopback and proxies `/api/*`, `/probe/*`, and `/mcp/*` to the backend.
For isolated container development, set `BACKEND_ORIGIN=http://backend:8060`, run
`npm run dev -- --host 0.0.0.0` inside the container and publish only
`127.0.0.1:5173:5173` on the host. Keep untrusted containers off that network.
See the [Vite security review](docs/security/CVE-2026-140097.md) before restarting an existing development environment.

For the complete Compose stack, run `docker compose up --build`. Tagged release images are published as:

- `ghcr.io/spillers-technology/anchordesk-backend:2.15.1`
- `ghcr.io/spillers-technology/anchordesk-web-client:2.15.1`

Before running AnchorDesk for real work, read [docs/backup-restore.md](docs/backup-restore.md) — the database **and** your `ENCRYPTION_KEY` are both needed to restore.

## Configuration

See [backend/.env.example](backend/.env.example) for the complete backend configuration. Auth and integration environment variables seed the database; edits made later in the Admin UI take precedence.

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | `postgresql://user:pass@host:5432/anchordesk` |
| `APP_BASE_URL` | Production | Public URL used to build OIDC/SAML callbacks |
| `AUTH_SESSION_SECRET` | Production | Signs session cookies (`openssl rand -hex 32`) |
| `ENCRYPTION_KEY` | Production | 64 hex characters used for AES-256-GCM encryption of stored mailbox passwords |
| `BOOTSTRAP_ADMIN_PASSWORD` | First boot | Creates the first local admin when the users table is empty |
| `MFA_REQUIRED` | Optional | TOTP MFA for local accounts — **on by default** |
| `OIDC_ISSUER_URL` / `OIDC_CLIENT_ID` | Optional | OIDC SSO (Azure AD, Authentik, Okta, and other compliant IdPs) |
| `SAML_ENTRY_POINT` / `SAML_IDP_CERT` | Optional | SAML 2.0 SSO |
| `OIDC_DISABLED` | Development only | Set `true` to bypass auth as the development admin |
| `CWM_*` | Optional | Seeds ConnectWise Manage credentials |
| `TRMM_*` | Optional | Seeds Tactical RMM device sync and script runner credentials |
| `SMTP_*` | Optional | Seeds outbound SMTP settings; IMAP mailboxes are created in Admin → Mailboxes |
| `TICKET_NUMBER_DIGITS` | Optional | Public ticket-number width, 4–6 (default 5) |

Auth methods can be configured after first boot from **Admin → Authentication**. SMTP, ConnectWise, and Tactical RMM can be managed from **Admin → Integrations**. Secrets are write-only in API responses.

## API

Local tickets are the source of truth. Integrations ingest into or act on those local records.

| Area | Routes |
|---|---|
| **Auth** | `POST /auth/login`, `/auth/mfa/*`, `/auth/oidc/*`, `/auth/saml/*`, `/oauth/*`, `GET /auth/me`, `POST /auth/logout` |
| **Admin** | `/admin/overview`, `/admin/audit`, user CRUD, auth settings, integration settings, and mailbox CRUD/polling |
| **Tickets** | `GET/POST /tickets` (paginated `{ items, total, page, pageSize }`; filters include `teamId` and typed `cf.<key>` equality), `GET /tickets/search?q=`, `GET/PATCH/DELETE /tickets/:id` (`dueAt` is an ISO 8601 manual deadline; `null` clears it), ticket history, notes, and `/tickets/:id/time` |
| **Workflow** | Team/membership CRUD under `/teams`; custom-field definitions under `/custom-fields`; admin rules under `/automations`; personal/shared filters under `/views`; per-user columns at `PUT /auth/kanban-columns` |
| **Devices** | Device CRUD/history, `/devices/:id/external-refs`, provider-selectable `/devices/:id/live`, and ticket link/unlink routes |
| **Probes** | `POST/PATCH /probes`, `POST /probe/heartbeat`, and `POST /probe/devices` |
| **Scripts** | Tactical catalog, device sync, immediate/scheduled jobs, and job history |
| **Mail** | SMTP status and `POST /tickets/:id/email`; IMAP polling is managed under `/mailboxes` |
| **Sync** | Provider list/status, inbound sync runs, and sync logs; legacy read-only `/cw/tickets/*` routes remain available |
| **MCP** | Streamable HTTP at `/mcp/http` and SSE transport at `/mcp/sse` with client messages at `/mcp/messages`; staff and admin tools cover tickets, projects, contracts, queues, CRM, mail, automation, devices, sync, audit and settings under the connection’s normal permissions; OAuth protected-resource metadata at `/.well-known/oauth-protected-resource`; authorization-server metadata at `/.well-known/oauth-authorization-server` |
| **Health** | `GET /ping` → `pong` |

Probes authenticate with an `X-Probe-Key` API key and are exempt from browser auth. Other routes require a session cookie or bearer token (personal access token or OIDC bearer where configured) unless `OIDC_DISABLED=true`. `readonly` users cannot mutate data, and sensitive administration and sync operations require the `admin` role.

### MCP authentication

AnchorDesk supports two MCP auth paths:

- **Personal access token:** use an MCP client that can send custom headers and point it at `/mcp/sse` with `Authorization: Bearer <token>`.
- **OAuth:** point an OAuth-capable MCP client such as ChatGPT at `https://<your-app-base-url>/mcp/sse`. AnchorDesk publishes discovery metadata, accepts Dynamic Client Registration at `/oauth/register`, gates `/oauth/authorize` on the normal AnchorDesk login, and exchanges the PKCE-bound code at `/oauth/token` for a freshly minted personal access token for the approving user. OIDC is no longer required for MCP OAuth.

See [docs/mcp-auth.md](docs/mcp-auth.md) for a step-by-step ChatGPT setup guide and troubleshooting notes.

## Probes & devices

A probe is a scanner deployed on a customer LAN that pushes discovered devices into AnchorDesk. The reference probe is [netviz](https://github.com/Spillers-Technology/netviz). An admin registers a probe from **Admin → Probes** (or `POST /probes`) and receives its API key once. A probe can be linked to a **company**, which then flows onto every device it discovers. The probe heartbeats and posts device records, which are merged into the local configuration record, displayed in the **Network** view, and available to link to tickets. Provider identities live in `DeviceExternalRef`; sync matches that identity first, then MAC, company-scoped serial, or hostname plus company, so multiple RMMs and probes can describe one physical device without duplicating it or overwriting local asset fields.

The wire contract lives in [backend/src/providers/NetVizProvider.ts](backend/src/providers/NetVizProvider.ts).

## Documentation

- [docs/architecture.md](docs/architecture.md) — patterns, request lifecycle, and auth
- [docs/mobile.md](docs/mobile.md) — mobile-first support: device classes, touch rules, and the verification matrix
- [docs/mcp-auth.md](docs/mcp-auth.md) — MCP authentication, complete tool coverage, and ChatGPT action refresh guidance
- [docs/schema.md](docs/schema.md) — database schema
- [docs/providers.md](docs/providers.md) — adding a sync provider
- [docs/upgrading.md](docs/upgrading.md) — the upgrade procedure and per-version notes
- [docs/backup-restore.md](docs/backup-restore.md) — what to back up, how, and a restore you can rehearse
- [SECURITY.md](SECURITY.md) — supported versions and how to report a vulnerability
- [docs/releases/](docs/releases/) — full per-version release notes (latest: [2.15.1 — Technician portraits](docs/releases/RELEASE_NOTES_v2.15.1.md)); see [CHANGELOG.md](CHANGELOG.md) for the condensed log
- [CLAUDE.md](CLAUDE.md) — developer reference

## Support and pricing

- **The software is free.** MIT-licensed, every feature, no seat limits, no license key. Self-host it for as long as you like.
- **Deployment support is paid and quoted per engagement** — setup, integration wiring, upgrades, and direct help from the person who built it. Email [help@spillerstech.us](mailto:help@spillerstech.us?subject=AnchorDesk%20deployment%20support) with your team size and the tools you need connected.
- **One design-partner opening.** If you are an MSP or IT team willing to run AnchorDesk in production and give regular, candid feedback, deployment support is free for you. It matters most if you run ConnectWise Manage, NinjaOne, or Datto RMM, whose adapters need a real tenant to leave alpha.

Managed hosting is not offered yet: it waits on versioned schema migrations and a rehearsed restore path (both 3.0.0 gates), because a host has to be able to promise both.

Found a security problem? Please don't open an issue — see [SECURITY.md](SECURITY.md).

## Contributing

Issues and PRs are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the local
checks and pull-request expectations. New integrations should implement the
relevant strategy interface and keep data access behind repositories; see
[docs/providers.md](docs/providers.md).

## License

[MIT](LICENSE) © Joseph Spillers
