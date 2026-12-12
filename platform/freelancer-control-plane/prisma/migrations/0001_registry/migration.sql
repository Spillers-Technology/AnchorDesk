CREATE TABLE hosted_workspaces (
  id UUID PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  owner_issuer VARCHAR(1000) NOT NULL,
  owner_subject VARCHAR(255) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  anchordesk_origin VARCHAR(500),
  flyw8t_organization_id VARCHAR(128),
  handoff_token_ciphertext TEXT,
  grant_read_token_ciphertext TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hosted_workspaces_owner_identity_key UNIQUE(owner_issuer, owner_subject)
);
CREATE TABLE registry_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  issuer VARCHAR(1000) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX registry_sessions_expires_at_idx ON registry_sessions(expires_at);
CREATE TABLE provisioning_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL UNIQUE REFERENCES hosted_workspaces(id) ON DELETE CASCADE,
  state VARCHAR(32) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_until TIMESTAMPTZ,
  last_error VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX provisioning_outbox_ready_idx ON provisioning_outbox(state, available_at);

CREATE TABLE support_grant_feeds (
  workspace_id UUID PRIMARY KEY REFERENCES hosted_workspaces(id) ON DELETE CASCADE,
  cursor VARCHAR(200) NOT NULL DEFAULT '0',
  next_poll_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error VARCHAR(500),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE support_grant_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence BIGSERIAL NOT NULL UNIQUE,
  workspace_id UUID NOT NULL REFERENCES hosted_workspaces(id) ON DELETE CASCADE,
  issuer VARCHAR(1000) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  revision VARCHAR(200) NOT NULL,
  enabled BOOLEAN NOT NULL,
  state VARCHAR(32) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT support_grant_outbox_revision_key UNIQUE(workspace_id, issuer, subject, revision)
);
CREATE INDEX support_grant_outbox_ready_idx ON support_grant_outbox(state, available_at, sequence);
CREATE INDEX support_grant_outbox_identity_idx ON support_grant_outbox(workspace_id, issuer, subject, sequence);
