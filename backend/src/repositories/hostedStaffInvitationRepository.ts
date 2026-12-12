import { HostedStaffInvitation, Prisma, User } from '@prisma/client';
import { prisma } from '../db/prisma';
import { assertStaffSeat, isOidcSubject, withHostedStaffLock } from './hostedWorkspaceRepository';
import { createHostedOidcStaff } from './userRepository';
import { generateSessionToken, hashSessionToken } from '../services/auth/sessions';
import { normalizePortalEmail } from '../services/auth/portalMagicLinks';
import type { OidcResult } from '../services/auth/oidcService';

const TOKEN = /^adi_[a-f0-9]{64}$/;
export const STAFF_EMAIL_PROOF_TTL_SECONDS = 600;
const PROOF = /^adv_[a-f0-9]{64}$/;
const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
const publicFields = { id: true, email: true, username: true, displayName: true, role: true, expiresAt: true } as const;
const available = () => ({ redeemedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } });

export function listStaffInvitations() {
  return prisma.hostedStaffInvitation.findMany({
    where: available(), select: publicFields, orderBy: { createdAt: 'desc' }, take: 100,
  });
}

export async function issueStaffInvitation(input: {
  username: string; displayName: string; email: string; role: 'technician' | 'readonly'; issuedBy: number;
}) {
  const token = 'adi_' + generateSessionToken();
  const invitation = await prisma.hostedStaffInvitation.create({
    data: { ...input, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    select: publicFields,
  });
  return { ...invitation, token };
}

export function cancelStaffInvitation(id: string) {
  return withHostedStaffLock((db) => db.hostedStaffInvitation.updateMany({
    where: { id, ...available() },
    data: { cancelledAt: new Date() },
  }));
}

export async function lookupInvitationHash(raw: unknown): Promise<string | null> {
  if (typeof raw !== 'string' || !TOKEN.test(raw)) return null;
  const tokenHash = hashSessionToken(raw);
  const invitation = await prisma.hostedStaffInvitation.findFirst({
    where: { tokenHash, ...available() }, select: { id: true },
  });
  return invitation ? tokenHash : null;
}

// The caller already holds the hosted staff lock. Consume the invitation,
// claim a staff seat, create the exact OIDC identity and project its default
// grant in the same transaction that issues the browser session.
export async function redeemStaffInvitation(
  db: Prisma.TransactionClient,
  tokenHash: string,
  identity: OidcResult,
): Promise<User | null> {
  const email = normalizePortalEmail(identity.email);
  if (!identity.emailVerified || !email || !isOidcSubject(identity.subject)) return null;
  const invitation = await db.hostedStaffInvitation.findFirst({ where: { tokenHash, email, ...available() } });
  return invitation ? claimInvitation(db, invitation, identity.subject) : null;
}

export function issueInvitationEmailProof(tokenHash: string, subject: string) {
  return withHostedStaffLock(async (db) => {
    if (!isOidcSubject(subject) || await hasStaffIdentity(db, subject)) return null;
    const now = new Date();
    const invitation = await db.hostedStaffInvitation.findFirst({
      where: {
        tokenHash, ...available(), emailProofAttempts: { lt: 3 },
        OR: [{ emailProofExpiresAt: null }, { emailProofExpiresAt: { lte: now } }],
      },
    });
    if (!invitation) return null;
    const token = 'adv_' + generateSessionToken();
    const hash = hashSessionToken(token);
    await db.hostedStaffInvitation.update({
      where: { id: invitation.id },
      data: {
        emailProofHash: hash, emailProofSubject: subject,
        emailProofExpiresAt: new Date(now.getTime() + STAFF_EMAIL_PROOF_TTL_SECONDS * 1000),
        emailProofAttempts: { increment: 1 },
      },
    });
    return { token, hash, email: invitation.email, id: invitation.id };
  });
}

export function invalidateInvitationEmailProof(id: string, hash: string) {
  return prisma.hostedStaffInvitation.updateMany({
    where: { id, emailProofHash: hash },
    data: { emailProofHash: null, emailProofSubject: null, emailProofExpiresAt: null },
  });
}

export async function redeemInvitationEmailProof(
  db: Prisma.TransactionClient, input: { inviteHash: string; subject: string; token: unknown },
): Promise<User | null> {
  if (typeof input.token !== 'string' || !PROOF.test(input.token) || !isOidcSubject(input.subject)) return null;
  const invitation = await db.hostedStaffInvitation.findFirst({
    where: {
      tokenHash: input.inviteHash, ...available(), emailProofHash: hashSessionToken(input.token),
      emailProofSubject: input.subject, emailProofExpiresAt: { gt: new Date() },
    },
  });
  return invitation ? claimInvitation(db, invitation, input.subject) : null;
}

function hasStaffIdentity(db: Prisma.TransactionClient, subject: string) {
  return db.user.findUnique({ where: { authProvider_subject: { authProvider: 'oidc', subject } }, select: { id: true } });
}

async function claimInvitation(db: Prisma.TransactionClient, invitation: HostedStaffInvitation, subject: string) {
  if (invitation.role !== 'technician' && invitation.role !== 'readonly') return null;
  const existing = await hasStaffIdentity(db, subject);
  if (existing) return null;

  await assertStaffSeat(db);
  const consumed = await db.hostedStaffInvitation.updateMany({
    where: { id: invitation.id, ...available() },
    data: { redeemedAt: new Date(), emailProofHash: null, emailProofSubject: null, emailProofExpiresAt: null },
  });
  if (!consumed.count) return null;

  return createHostedOidcStaff(db, {
    username: invitation.username, displayName: invitation.displayName,
    email: invitation.email, role: invitation.role, subject,
  }, 'workspace-owner:' + invitation.issuedBy + ' (invite)');
}
