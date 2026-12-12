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

// Operators pre-authorize empty namespaces. The registry can allocate a slot
// once, never mint additional infrastructure privileges via a signup request.
export function workspaceSlots(input: string): string[] {
  const ids = input.split(',').map(x => x.trim()).filter(Boolean);
  if (ids.length !== new Set(ids).size || ids.some(id => !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id))) {
    throw new Error('invalid_workspace_slots');
  }
  return ids;
}
