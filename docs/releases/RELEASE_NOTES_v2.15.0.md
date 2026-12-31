# AnchorDesk 2.15.0 — Ticket workspace (minor)

Open a ticket from the board, table or cards. The latest activity appears first, with the actions for adding a note, logging time, managing files and sending configured email within reach. On desktop, the timeline and ticket details scroll independently. On a phone, switch between Activity, Details, Hierarchy and Checklist.

- Click the title or pencil to rename the ticket. Enter saves and Escape cancels the edit.
- Start an internal note and switch to time or files without losing the draft. Ctrl or Command + Enter posts the note. Turning on **Visible to customer** changes the action to **Publish to customer**.
- Select a time preset or enter a start and stop. Review the duration and work note before logging. Failed saves retain the input for retry.
- Filter the timeline by notes, email or time. Reverse the order or open revision history at the top of Activity.
- Link existing child tickets from a parent or set a parent on a standalone ticket. Open the child rollup from Hierarchy. Merge is also in Hierarchy.
- Choose or drop files in Files. Removing an attachment or time entry requires confirmation.

Drafts are held in the current dialog. Save them before refreshing the browser. The app asks before discarding unsaved ticket work on close or when following a related ticket.

[Desktop preview](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.15.0/docs/assets/screenshots/anchordesk-ticket-modal.jpg) · [Phone preview](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.15.0/docs/assets/screenshots/anchordesk-mobile-ticket.jpg)

## Mail reliability

An IMAP connection error during polling can no longer terminate the ticket server through an unhandled error event. Failed polls retain the last processed message position.

## Upgrade

Update the backend and web client together to 2.15.0. There are no new migrations, configuration changes or API changes since 2.14.2. To roll back, restore both 2.14.2 images.
