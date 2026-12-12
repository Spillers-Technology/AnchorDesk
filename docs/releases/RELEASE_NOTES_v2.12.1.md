# AnchorDesk 2.12.1 — Hosted workspace access

An operator can bind a dedicated AnchorDesk installation to one workspace and its verified owner. Each workspace supports 20 active staff accounts including the owner. The owner can grant individual technicians attended screen-view access and request additional capacity.

Hosted OIDC sign-in checks the workspace issuer, the signed user identity and MFA. A configured identity broker can offer Google and Microsoft sign-in. Operators must register and verify each external provider before advertising it. The public beta remains closed during integration testing.

Hosted staff cannot administer the installation's mail, RMM or identity configuration. The private grant feed carries membership changes and revocations for the workspace provisioning service. Deployment settings and migration requirements are in [Hosted workspaces](../hosted-workspace.md).
