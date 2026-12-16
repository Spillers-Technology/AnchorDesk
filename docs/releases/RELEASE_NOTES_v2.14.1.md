# AnchorDesk 2.14.1 — Staff welcome email (patch)

Open **Admin → Users & Roles** or **Staff access** in a hosted workspace. Choose the envelope beside an active account with a saved email address. Edit the subject and personal message, select **Preview**, check the recipient and sign-in link, then choose **Send email**. You can return to **Edit** without losing your draft.

AnchorDesk formats your text as an HTML email with a personalized greeting, sign-in instructions and a plain-text alternative. Local accounts get their username. SSO accounts get organization sign-in guidance. Share credentials separately. This action leaves invitations, passwords and account activation unchanged.

## Setup and review

- Verify that `APP_BASE_URL` points to the staff site and that outgoing SMTP is configured. Preview works without SMTP. Sending requires it.
- Self-hosted administrators and hosted workspace owners can send. The server checks the active account and saved address again and records the request in the audit log without copying the subject or message. A request record does not confirm inbox delivery.
- Self-hosted administrators can also use [`send_welcome_email` over MCP](../mcp-auth.md#staff-welcome-email-in-2141). Preview first and confirm before sending.

## Upgrade and rollback

Deploy the backend and web client together at 2.14.1. No database migration or new environment variable is required. To roll back, restore both images to 2.14.0. Emails already handed to the relay cannot be recalled.
