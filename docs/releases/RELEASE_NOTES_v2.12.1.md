# AnchorDesk 2.12.1 — Hosted workspace access

An operator can bind a dedicated AnchorDesk installation to one workspace and its verified owner. Each workspace supports 20 active staff accounts including the owner. The owner can grant individual technicians attended screen-view access and request additional capacity.

Hosted OIDC sign-in checks the workspace issuer, the signed user identity and MFA. A configured identity broker can offer Google and Microsoft sign-in. Operators must register and verify each external provider before advertising it. The public beta remains closed during integration testing.

Owners can issue or cancel single-use team invitations. Accepting an invitation requires a signed identity and proof of the recipient’s address. A deployment with a dedicated transactional mail relay can send that proof directly. Staff with an explicit grant can start a ticket-linked Flyw8t session and the guest chooses whether to share their screen.

Hosted staff cannot administer the installation's mail, RMM or identity configuration. The private grant feed carries membership changes and revocations for the workspace provisioning service. Deployment settings and migration requirements are in [Hosted workspaces](../hosted-workspace.md).
