# AnchorDesk 2.13.0 — Voice intake (minor)

- Voice connectors can submit a caller-provided issue, callback details, a short summary and call disposition using a dedicated create-only credential. Configure `VOICE_INTAKE_KEY_HASHES` as a JSON map from service identity to SHA-256 digest of a random `avi_` key followed by 64 hex digits.
- Repeated submissions for the same Asterisk call UUID produce one ticket. The endpoint returns an acknowledgement, applies normal ticket SLA policy and keeps unverified caller details separate from CRM identity. Migration 5 adds a nullable, unique call UUID to tickets.
