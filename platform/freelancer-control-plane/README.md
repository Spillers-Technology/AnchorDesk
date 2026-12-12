# Freelancer beta control plane

This is an opt-in control plane source package. It is not referenced by Flux and
contains no live credentials. It has three separate entry points so the public
registration process, reconciler and infrastructure deployer can run with
separate service accounts and environment sets:

- `start:registry` serves the public signup and workspace status pages.
- `start:worker` consumes durable provisioning and grant outboxes.
- `start:deployer` accepts fixed internal workspace and credential operations.

## Public registration

The callback is exactly `FREELANCER_REGISTRY_REDIRECT_URI`, currently intended
to be `https://freelancer.spillerstech.us/auth/callback`. It must share the
configured `APP_ORIGIN`. OIDC discovery uses the provider-specific URL for the
static `freelancer-registry` client, while the signed token issuer must equal
the canonical `OIDC_ISSUER_URL`. Use the isolated beta broker at
`https://id-beta.spillerstech.us/`; never configure the internal operator issuer
here. The callback validates signature, issuer, client audience, state, nonce,
PKCE, the configured ACR, and signed `amr` containing `mfa`. Callback query and
token data are excluded from application logs.

The handler reads only the restricted `PUBLIC_REGISTRY_DATABASE_URL`, its one client ID/secret, a
cookie signing key, and public broker settings. It does not read the worker or
deployer credentials. The public browser may submit only a workspace name. `PUBLIC_REGISTRY_DATABASE_URL` must be a column-scoped role that can select/insert only the workspace and session fields needed by the handler, insert the single outbox row needed for admission, and cannot read or mutate encrypted downstream credentials or grant-feed records. The worker uses a separate role for those tables. Migrations use a third operator-only role.
The workspace UUID, namespace, callback URI, issuer, subject, database, storage,
credentials and Flyw8t grant are server-owned. Owner uniqueness is the exact
canonical `(issuer, subject)` pair; the address digest controls invitations only.

New workspace admission requires a verified, signed email claim whose normalized
address digest is in the operator-managed `INVITED_MAILBOX_DIGESTS` Secret,
positive `MAX_HOSTED_WORKSPACES` and an enabled identity source. The database
accepts each invitation once. The issuer and subject remain the account key.
No unrestricted registration path is available. Keep the invitation list empty
until the deployment has passed isolation checks. Refresh the registry pods
when changing the list. Removing an invitation does not disable existing users.
GitOps pre-creates empty namespaces with one RoleBinding each. Inject the same
comma-separated UUID list as `WORKSPACE_IDS` in the registry and deployer. An
empty list closes admission. Keep allocated workspace rows and IDs permanently,
including during suspension and recovery. Never repurpose a namespace.
Capacity admission takes a PostgreSQL advisory transaction lock and
writes the workspace and provisioning outbox row in one transaction. Repeated
submissions by the founding identity return the original workspace.

## Durable worker and fixed deployer API

`start:worker` uses a distinct `WORKER_REGISTRY_DATABASE_URL` database role and receives only the private
deployer bearer, beta Flyw8t provisioning token, and a 32-byte credential
wrapping key. The worker claims outbox records with `FOR UPDATE SKIP LOCKED`,
leases them, retries with bounded exponential delay and stores only redacted
error codes. Workspace-scoped `fw8ad_` and `adkgr_` credentials are generated
once, stored AES-GCM encrypted in the registry database, and passed only to the
private deployer. They are never returned to the signup handler or browser.

The deployer API is private and fixed:

- `PUT /internal/v1/workspaces/{workspace_uuid}` with `{name,owner:{issuer,subject}}`.
- `PUT /internal/v1/workspaces/{workspace_uuid}/credentials` with
  `{flyw8t_handoff_token,hosted_support_grant_read_token}`.

Both routes require the private bearer and reject extra request keys. The
workspace route reconciles a stable Authentik confidential OIDC client whose
client ID is the workspace UUID, slug is derived from that UUID, issuer mode is
global, subject mode is Authentik `user_uuid`, callback is the exact generated
workspace callback, and OAuth grant type is authorization code only. It then
renders the fixed tenant Kustomize template, uses digest-pinned hosted app
images, generates only that tenant's database/session/encryption secrets,
creates its exact TLS ingress, and waits for backend and web rollouts. The
backend readiness probe gates on `/ping/hosted-oidc`. The owner tuple and
workspace UUID are set in the AnchorDesk instance and cannot be supplied as an
arbitrary URL, manifest or namespace by the public handler.

Use the HomeLab_ac #70 tenant template for new workspaces. The template
allocates a private 5 GiB Longhorn claim named `attachments` in each namespace,
mounted only by the backend. The deployer rejects the older S3 template.
Never point this at an existing S3 workspace. Back up the database, attachments,
derivation key and OIDC identity together before recovery or rotation.
The worker provisions the beta Flyw8t workspace, immutably binds the canonical
founding owner at revision 1, and installs the per-workspace handoff credential
at revision 1. Only after that does it install the two workspace-scoped
AnchorDesk feed/handoff credentials and mark the registry workspace ready.
Each step is idempotent and the worker retries from the first step after a
partial failure. The tenant runtime has only its handoff credential and does
not receive the Flyw8t provisioner token.

For grant projection, the worker reads the tenant's private paged support-grant
feed using that workspace's `adkgr_` credential. It validates the returned
workspace UUID and decimal cursor/revisions, durably stores ordered grants and
false tombstones before advancing the cursor, then sends each revision to the
Flyw8t idempotent grant endpoint as a JSON integer. The worker retires older pending decisions for the same identity when a newer
revision arrives. Flyw8t rejects stale revisions. Grant processing runs
independently of Kubernetes rollouts. Each feed request uses the private
backend service in the UUID-derived namespace. The worker needs the labels
and namespace in HomeLab_ac PR #70 plus the Flyw8t allowlist label
`app=workspace-provisioner` from PR #68. Set the worker's
`FLYW8T_HOSTED_API_URL` to the private platform service. Set the deployer's
value to `http://flyw8t-ticket-handoff.flyw8t-beta.svc.cluster.local:8080`
so tenant backends can reach only the ticket handoff proxy. Verify encrypted cluster transport and
NetworkPolicy enforcement before sending a bearer across nodes.

## Separate runtime identities

| Process | Required authority |
|---|---|
| Registry | Public ingress, restricted `PUBLIC_REGISTRY_DATABASE_URL` role, static beta OIDC client, cookie key |
| Worker | `WORKER_REGISTRY_DATABASE_URL` role and encryption key, private deployer token, beta Flyw8t provisioner token |
| Deployer | Private API token, isolated beta Authentik provider-management token, Kustomize/Kubernetes deploy identity |
| Tenant AnchorDesk | Its own DB/storage/OIDC client, its own `fw8ad_` handoff token and `adkgr_` feed token |

Do not mount Kubernetes service-account tokens, Authentik API credentials,
Flyw8t provisioner credentials, attachment-admin credentials, or worker keys in
the registry container. Do not expose the private deployer service publicly.

## Required acceptance before opening registration

- Add deployment manifests and network policies for the three distinct
  identities; public registration and deployer APIs remain private/closed until
  the beta broker and operator values exist.
- Provide the namespaced policy for worker-to-deployer, worker-to-Flyw8t,
  deployer-to-Kubernetes and Authentik, and tenant-to-only
  the ticket-handoff proxy. The cluster's runtime NetworkPolicy enforcement must
  be verified with disposable tenant A/B connectivity checks.
- Validate the private attachment mount and the Authentik API schema
  against the installed beta release. The provisioner config requires explicit
  flow, signing-key and `openid/profile/email` mapping IDs and pins the
  generated user subject to immutable Authentik UUID mode.
- Run real PostgreSQL-backed two-owner tests, including equal email with
  different issuer/subject, idempotent retries, closed admission, max-cap
  contention, partial deployment recovery, stale grant retries, tombstones,
  and cross-tenant secret/database isolation. A fake response or a successful
  YAML render is not runtime acceptance.

Until those items pass, keep `PUBLIC_REGISTRATION_ENABLED=false` and
`MAX_HOSTED_WORKSPACES=0`.
