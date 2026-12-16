# AnchorDesk 2.14.0 — Staff and admin workflows over MCP (minor)

The self-hosted MCP server now covers all 21 admin sections. Administrators can manage projects and contracts, routing, users and authentication, mail, automation, integrations, inventory, sync, portal settings and audit review. Staff can manage their own views, contacts, tickets, time entries, attachments and account preferences.

## Before upgrading

- Review existing token owners and OAuth connections. An admin connection can manage accounts, change sign-in settings, run device actions and affect external services. Revoke unneeded access under Account → API tokens.
- **Notes now default to internal.** Set `visibility` to `public` only for intentional customer-visible notes. Check existing automations that relied on the old default. Ticket mail uses the authenticated sender and verifies access to the selected identity.
- New automation and sync jobs created via MCP default to disabled. Review the scope before enabling them. Running all jobs is a separate action.
- The interactive login, consent, MFA, personal password change and token creation flows stay in the browser. Hosted beta and requester access boundaries are unchanged.
- No new database migrations from 2.13.0. Upgrade the API and web images together. Permit 12 MiB requests on the MCP proxy for 8 MiB binary upload parts.

## After upgrading

Reconnect and refresh the client's tool list. Review permissions before enabling new actions. Verify the server reports 2.14.0 and check `get_admin_overview` with an administrator, then test a personal view with a technician. See the [tool and upgrade guide](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.14.0/docs/mcp-auth.md).

A regression test compares the mounted staff endpoints and admin navigation with MCP discovery. The PostgreSQL suite exercises a full workflow over authenticated SSE.
