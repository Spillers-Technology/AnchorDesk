# MCP Authentication

AnchorDesk 2.14.2 supports two Model Context Protocol transports. Use
`https://your-anchordesk.example.com/mcp/http` for Streamable HTTP clients
such as Google Antigravity. Keep existing SSE connections on `/mcp/sse`.
Both accept the same personal tokens and OAuth flow described below. Substitute
`/mcp/http` for `/mcp/sse` in the examples for a Streamable HTTP client.

For Antigravity CLI, run `agy mcp add --type http anchordesk https://your-anchordesk.example.com/mcp/http`.
Open `/mcp` in the CLI, select the server and authenticate with the intended
staff account. Use a dedicated readonly account for reporting. Even a read
can expose ticket content to the client. Review the consent screen before connecting.

The HTTP endpoint authenticates each POST independently. It returns JSON
for requests and accepts notifications without a persistent session. A GET
returns 405 after authentication. Forward the Authorization and Accept headers
and the path-specific discovery URL `/.well-known/oauth-protected-resource/mcp/http`.
Set APP_BASE_URL to the canonical HTTPS origin. Requests that supply an Origin
must match it.

The MCP
server can create and update tickets, add notes, log time, send ticket email,
work complete ticket checklists and reusable templates, use
labels/teams/custom fields/views, search, and read ticket history, so `/mcp/*`
is never public in a real deployment.

There are two supported authentication paths.

## Tool coverage

Every tool runs as the user who owns the personal token or approved the OAuth
connection. The same REST validation, RBAC, and audit actor are used by the web
client and MCP server.

| Area | Tools / behavior |
|---|---|
| Ticket read | `list_tickets`, `get_ticket`, and typo-tolerant `search_tickets`; list filters include status, assignee, company, label, team, text, and closed visibility |
| Ticket write | `create_ticket` and `update_ticket`, including queue `teamId` and validated `customFields` |
| Conversation | `add_note`, `log_time`, and threaded `send_ticket_email` |
| Audit | `get_ticket_history` returns the actor-attributed ticket revision stream |
| Labels | `list_labels` and `set_ticket_label` (apply or remove) |
| Configuration | `list_teams` and `list_custom_fields` expose the ids/keys agents need for ticket writes |
| Views | `list_saved_views` returns the current user's personal views plus admin-published shared filter sets; pass a view's filters to `list_tickets` |
| Checklists | Full item and template coverage is listed below; `get_ticket` also embeds the ordered working checklist |

### Staff welcome email in 2.14.1

As an administrator, call `send_welcome_email` with the active user’s `id`, their saved `expectedEmail`, a single-line `subject` (up to 160 characters), a plain-text `message` (up to 3,000 characters) and `mode: "preview"`. Review the HTML, sign-in link and SMTP configuration flag. After explicit approval, repeat the same inputs with `mode: "send"`. The server checks the address again. If delivery is uncertain, check the relay before retrying to avoid duplicates.

### Staff and admin workflows

An admin connection discovers 221 tools. New route-backed operations use the signed-in user's role and repeat authentication on the selected Fastify route. Every route and HTTP method is fixed in the server catalog. A role change requires reconnecting. The existing service-backed tools keep their own role checks and the transport limits readonly calls to the read allowlist.

| Area | Starting points |
|---|---|
| Dashboard and audit | `get_admin_overview`, `list_audit_events`, `export_time_by_company` |
| People and security | `list_assignees`, `list_users`, `update_user`, `get_auth_settings`, `update_auth_settings` |
| Work organization | `create_team`, `add_team_member`, `list_contracts`, `create_project`, `get_project_rollup`, `list_sla_policies` |
| Configuration | `create_label`, `create_custom_field`, `archive_custom_field`, `preview_automation`, `update_ui_settings` |
| Company and contacts | `list_companies`, `get_company`, `create_contact`, `update_contact`, `get_company_time` |
| Tickets and account | `update_note`, `export_ticket`, `list_my_time_entries`, `list_notifications`, `update_kanban_columns`, `create_saved_view` |
| Mail and portal | `list_mailboxes`, `poll_mailbox`, `list_mail_identities`, `list_mail_templates`, `update_portal_settings`, `update_feedback_settings` |
| Integrations and sync | `get_integrations`, `list_connections`, `preview_sync`, `list_sync_runs`, `resolve_ticket_conflict`, `list_sync_bypass_requests` |
| Infrastructure | `list_probes`, `get_netviz_sync_status`, `list_devices`, `link_ticket_device`, `list_scripts`, `get_script_job` |

For a new project, read the contract and staff lists, then supply the selected contract ID and complete member ID list. Project and contract updates replace the full settings. Use the existing contract SLA shape with both response and resolution targets. Standalone policies remain separate.

For attachments, call `get_attachment_upload_policy`, then `start_attachment_upload`. Send each part as padded base64 with `upload_attachment_part` starting at 1. Finish with `complete_attachment_upload`. Follow `nextOffset` until null on downloads and printable exports. A client or reverse proxy with a smaller body limit may prevent large uploads.

**Review permissions before upgrading.** Existing OAuth connections and personal tokens inherit their owner's access. Admin identities can change accounts, authentication and external integrations. Limit membership, protect secret inputs and revoke unused tokens. Sign-in, setup, consent, MFA, personal password change and token minting require the interactive account flows. Customer sessions, hosted-only operations, probe ingestion and the private support relay keep separate identities.

**Visibility change.** `add_note` now defaults to internal. Send `visibility: "public"` explicitly for customer-visible notes that can sync externally. Outbound mail checks the selected sender against the authenticated user. New MCP automations and sync jobs start disabled unless explicitly enabled. Use `run_sync` for one named job and `run_all_sync_jobs` for every enabled job.

### Checklist tool matrix

Every ticket-checklist operation available through REST has an MCP counterpart.
Item deadlines remain independent from the ticket's manual/SLA clocks, and
applying a template copies its items so later template edits never rewrite
ticket work.

| Tool | Purpose | Role |
|---|---|---|
| `list_checklist_templates` | List active templates; pass `includeInactive: true` to include disabled templates | authenticated |
| `list_ticket_checklist` | Return one ticket's ordered working checklist | authenticated |
| `apply_checklist_template` | Copy a template's items onto a ticket and calculate relative deadlines | technician/admin |
| `add_checklist_item` | Add an ad-hoc item with optional ISO 8601 `dueAt` | technician/admin |
| `toggle_checklist_item` | Mark an item done/undone with who/when attribution | technician/admin |
| `update_checklist_item` | Change an item's `text`, `done`, `dueAt`, or `sortOrder` | technician/admin |
| `delete_checklist_item` | Remove an item from a ticket | technician/admin |
| `create_checklist_template` | Create a reusable template and its ordered items | admin |
| `update_checklist_template` | Change name, description, active state, or replace the ordered items | admin |
| `delete_checklist_template` | Delete a template without touching items already copied to tickets | admin |

`get_ticket` also includes the working checklist alongside the ticket and its
notes. All mutations keep the approving/token owner's audit identity with the
`(mcp)` channel marker.

## Option 1: Personal Access Token

Use this path for MCP clients that can send custom HTTP headers.

1. Sign in to AnchorDesk.
2. Open the account menu and create an API token.
3. Copy the token once. AnchorDesk stores only its SHA-256 hash, so it cannot
   show the same raw token again later.
4. Configure your MCP client with:

```json
{
  "type": "sse",
  "url": "https://your-anchordesk.example.com/mcp/sse",
  "headers": {
    "Authorization": "Bearer adk_..."
  }
}
```

This is the simplest path for local tools, service agents, and clients that
support request headers.

## Option 2: Built-In OAuth

Use this path for OAuth-capable MCP clients such as ChatGPT custom connectors.

AnchorDesk is its own OAuth 2.0 authorization server for MCP. No external IdP
or OIDC application is required for this flow.

The flow is:

1. The client points at `https://your-anchordesk.example.com/mcp/sse`.
2. The client discovers resource metadata from:

```text
https://your-anchordesk.example.com/.well-known/oauth-protected-resource
```

3. The client discovers authorization-server metadata from:

```text
https://your-anchordesk.example.com/.well-known/oauth-authorization-server
```

4. The client dynamically registers at `/oauth/register`.
5. The user is sent to `/oauth/authorize`.
6. If the user is not signed in, AnchorDesk redirects to the normal app login
   and returns to consent afterward.
7. Approving consent issues a short-lived authorization code bound to PKCE.
8. The client redeems the code at `/oauth/token`.
9. AnchorDesk returns an access token that is a freshly minted personal access
   token for the approving user.

The resulting MCP actions run as that user. RBAC and audit attribution are the
same as web/API-token activity, and the grant can be revoked from **Account ->
API tokens**.

## ChatGPT Setup

1. In ChatGPT, create a custom connector.
2. Set the server URL to:

```text
https://your-anchordesk.example.com/mcp/sse
```

3. Choose OAuth authentication.
4. Let ChatGPT discover/register automatically.
5. Complete the AnchorDesk login and consent prompt.

You do not need to create an OAuth client in Azure AD, Authentik, Okta, or any
other external IdP for MCP. OIDC and SAML are still available for normal browser
SSO, but MCP OAuth is handled by AnchorDesk itself.

### Refresh actions after an AnchorDesk upgrade

Reconnect general MCP clients and request `tools/list` again. In ChatGPT, an authorized app manager can refresh the connected server, review changed actions and adjust workspace permissions. Test in a new chat with an account that has the intended role. See [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

## Deployment Checks

Set `APP_BASE_URL` to the public origin clients will use:

```dotenv
APP_BASE_URL=https://tickets.example.com
```

After deployment, these URLs should return JSON, not the AnchorDesk web app
HTML:

```text
https://tickets.example.com/.well-known/oauth-protected-resource
https://tickets.example.com/.well-known/oauth-authorization-server
```

The bundled nginx config and Vite dev proxy forward `/.well-known/*` and
`/oauth/*` to the backend. If you use a custom reverse proxy, make sure these
routes are above any single-page-app fallback.

## Troubleshooting

### Metadata URL shows the app shell

Your web proxy is routing `/.well-known/*` to the frontend fallback instead of
the backend. Move the well-known proxy rule above the SPA catchall.

### ChatGPT cannot register

Check that `POST /oauth/register` reaches the backend and that `APP_BASE_URL`
matches the public origin. Registered redirect URIs must be exact and must use
HTTPS, except for localhost development.

### The consent page redirects to login repeatedly

The user does not have a valid AnchorDesk session after login. Check cookie
domain, `APP_BASE_URL`, reverse-proxy `X-Forwarded-*` headers, and session
secret configuration.

### Token exchange fails

Authorization codes are single-use, short-lived, and PKCE-bound. A replayed
code, mismatched `code_verifier`, unknown client, or changed redirect URI is
rejected intentionally.

### MCP calls get 401 after OAuth succeeds

The access token is validated through AnchorDesk's bearer-token path. Confirm
the generated API token has not expired or been revoked, and confirm the user is
active.

### ChatGPT connects but new checklist tools are missing

The workspace is still using its frozen approved-action snapshot. Refresh and
enable the actions on Enterprise/Edu, or recreate and republish the app on
Business, using the steps under [ChatGPT Setup](#refresh-actions-after-an-anchordesk-upgrade).
Starting a new chat alone does not update the workspace snapshot.

### The connector has the wrong permissions

MCP actions use the approving user's AnchorDesk role. A `readonly` user can read
through MCP but cannot mutate tickets or send email. Use a technician or admin
account when the connector needs write access.
