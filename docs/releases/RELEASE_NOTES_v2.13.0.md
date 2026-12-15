# AnchorDesk 2.13.0 — Project dashboards (minor)

Open **Operations → Projects** to compare completed tickets with completed
checklist steps and find waiting, overdue or unplanned work. Open a parent
ticket and choose **View child rollup** for work spanning several projects.
A child can appear on multiple dashboards. Use the parent view for an
initiative total instead of adding project totals.

The read-only REST endpoints and the MCP tool `get_project_rollup` support
the same filters. See the [counting rules and examples](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.13.0/docs/project-rollups.md).
Refresh your connector's tool list to discover the new action.

## Upgrade

Back up PostgreSQL, attachments and configuration together. From 2.12.0,
review migrations 5 through 8 for workspace membership, invitation and
support access changes. Run the normal migration entrypoint and verify
staff sign-in, a project and a child rollup. If recovery is required,
restore the backup with matching application images. Hosted access remains
a private rollout. This release does not enable it on existing installations.

Development builds now use a patched Vite toolchain and bind to IPv4
loopback by default. Stop old instances and reinstall from the lockfiles.
Review any previous external access separately. See the
[security review](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.13.0/docs/security/CVE-2026-140097.md).

## Compatibility checks

Both services use Fastify 5.12.9. The API uses Nodemailer 10, and the web
client uses Vite 8.3.8. Use a clean lockfile install on Node 22. Check a
synthetic inbound message, an outbound reply to a test mailbox, and an
attachment round trip before resuming normal mail delivery. Confirm that a
second browser reconnects to ticket updates after a restart.
