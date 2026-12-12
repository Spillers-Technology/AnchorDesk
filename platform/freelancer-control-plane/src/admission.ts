import { createHash } from 'node:crypto';

// A verified address may consume one invitation. It never selects an account.
export function verifiedMailbox(claims: { email?: unknown; email_verified?: unknown }): string | null {
  if (claims.email_verified !== true || typeof claims.email !== 'string') return null;
  const email = claims.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email) || email.length > 254) return null;
  return createHash('sha256').update(email).digest('hex');
}

export function readInvitations(raw: string): Set<string> {
  const entries = raw.split(',').map(value => value.trim()).filter(Boolean);
  if (entries.some(key => !/^[0-9a-f]{64}$/.test(key))) throw new Error('invalid_invitation_digest');
  return new Set(entries);
}
