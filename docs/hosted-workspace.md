# AnchorDesk hosted workspace staging

Use a fresh, dedicated AnchorDesk installation per workspace. Give it a distinct HTTPS origin, database and database role, session signing secret, encryption key and attachment storage credentials. CRM companies represent customers inside that installation.

Set `HOSTED_WORKSPACE_ID` to the workspace UUID and `HOSTED_WORKSPACE_OWNER_ISSUER` and `HOSTED_WORKSPACE_OWNER_SUBJECT` to the exact upstream identity that the platform verified. The application stores those values and its initial owner together. A restart with the workspace ID removed or any of these values changed fails closed. Supply `APP_BASE_URL`, a dedicated `AUTH_SESSION_SECRET` of at least 32 characters and a dedicated 64-character hex `ENCRYPTION_KEY`. Keep the local password and TOTP policy enabled. Probe `GET /ping/hosted-workspace` on the backend port for a hosted-mode readiness check.

The initial named local account uses `BOOTSTRAP_ADMIN_USERNAME`, `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` and has the workspace-owner role. This account is for operator-controlled staging and recovery. Public onboarding requires a verified OIDC login bound to the recorded owner identity and an explicit invitation or identity allowlist for staff. The staging build disables staff SSO and public setup.

The owner can add named local staff, with one seat per active account and up to 20 including the owner. Portal contacts use a separate requester identity. Deactivation invalidates sessions, returns a seat and clears a technician's attended screen-view grant. A return to technician or active status requires a new grant. The owner manages these grants under Staff access and can explicitly grant themself attended screen view.

Hosted staging uses browser sessions for staff. Integration settings and legacy RMM routes and jobs, ticket email, API tokens, MCP, and live WebSockets are disabled. Customer portal verification mail, if offered, needs a separately scoped and rate-limited relay. Use a platform-owned relay dedicated to the workspace. Customers have no SMTP settings access.

An attended screen-view grant is local authorization data. End-to-end use requires a platform-controlled mapping between the AnchorDesk workspace and the Flyw8t organization, a verified link between the AnchorDesk account ID and Flyw8t's exact OIDC issuer and subject, enforcement on the Flyw8t side, and fresh participant consent. Public signup and cross-product support sessions remain pending.
