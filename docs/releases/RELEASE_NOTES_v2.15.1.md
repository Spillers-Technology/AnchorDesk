# AnchorDesk 2.15.1 — Technician portraits (patch)

The assignee picker now shows a portrait or initials beside each name on new tickets, existing tickets and bulk edits. Look for **You** to assign work to yourself. Roles and usernames help distinguish people with the same display name. **Leave unchanged** and **Unassigned** remain separate choices in bulk edits.

[Desktop picker](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.15.1/docs/assets/screenshots/anchordesk-assignee.jpg) · [Phone picker](https://github.com/Spillers-Technology/AnchorDesk/blob/v2.15.1/docs/assets/screenshots/anchordesk-mobile-assignee.jpg)

## Photo visibility

The picker reuses the Portal v2 image. Administrators control named technician identities under Customer portal. Technicians upload a photo and choose whether to share it under **Account → Portal profile**. This is the same opt-in that can show the technician's name and photo to customers on portal replies. Keep it off to use initials. This release changes no sharing settings.

The staff API and MCP `list_assignees` now include a nullable `avatarUrl`. The existing image endpoint rechecks both permissions on every request. Missing, private or unavailable photos fall back to initials.

## Upgrade

Update the backend and web client together to 2.15.1. There are no migrations or new configuration requirements. To roll back, restore the 2.15.0 images. See [the 2.15.0 workspace guide](https://github.com/Spillers-Technology/AnchorDesk/releases/tag/v2.15.0) for editing shortcuts.
