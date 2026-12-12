-- Apply as the database owner to a dedicated role with no inherited privileges.
-- The operator provides login credentials separately.
GRANT USAGE ON SCHEMA public TO freelancer_registry_public;
REVOKE ALL ON hosted_workspaces, registry_sessions, provisioning_outbox,
  support_grant_feeds, support_grant_outbox FROM freelancer_registry_public;

GRANT SELECT (id, name, owner_issuer, owner_subject, status, anchordesk_origin),
      INSERT (id, name, owner_issuer, owner_subject, invitation_digest)
  ON hosted_workspaces TO freelancer_registry_public;
GRANT SELECT (id, token_hash, verified_mailbox, issuer, subject, expires_at),
      INSERT (id, token_hash, verified_mailbox, issuer, subject, expires_at, created_at), DELETE
  ON registry_sessions TO freelancer_registry_public;
GRANT INSERT (workspace_id)
  ON provisioning_outbox TO freelancer_registry_public;
