# AnchorDesk 2.12.0 — Large ticket attachments

- Admin → Integrations → Attachment storage now has a per-file limit of 1–2,048 MiB. Existing installs default to 25 MiB. The limit covers technician and customer uploads.
- Larger browser uploads use 8 MiB requests, display progress and retry interrupted part writes. Local disk and S3-compatible stores support the same workflow. Files become visible on the ticket after completion. Incomplete sessions expire after 24 hours and are cleaned up hourly.
- The portal names files that exceed the configured size before sending any file bytes. Migration 4 preserves existing attachments and supports the full 2 GiB boundary.
