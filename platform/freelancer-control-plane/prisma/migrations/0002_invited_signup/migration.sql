ALTER TABLE registry_sessions ADD COLUMN verified_mailbox VARCHAR(64);
ALTER TABLE hosted_workspaces ADD COLUMN invitation_digest VARCHAR(64) UNIQUE;
