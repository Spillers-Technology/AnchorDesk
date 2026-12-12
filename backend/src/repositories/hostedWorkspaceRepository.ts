import { Prisma } from '@prisma/client';
import { config } from '../config/config';
import { prisma } from '../db/prisma';
import { ensureAuthSettings } from '../services/auth/authConfig';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../services/auth/password';
import * as audit from './auditRepository';

export const HOSTED_STAFF_LIMIT = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class HostedStaffLimitError extends Error {
  constructor() {
    super(`This workspace already has ${HOSTED_STAFF_LIMIT} active staff accounts`);
  }
}

export async function assertStaffSeat(db: Prisma.TransactionClient) {
  if (await db.user.count({ where: { isActive: true } }) >= HOSTED_STAFF_LIMIT) {
    throw new HostedStaffLimitError();
  }
}

// A fresh snapshot after the lock includes the previous seat claim. Hash the
// current schema so independent workspace databases or schemas do not queue
// behind the same workspace's mutations.
export function withHostedStaffLock<T>(fn: (db: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async (db) => {
    await db.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(hashtext(current_schema()), 742921)`;
    return fn(db);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

export async function bootstrapHostedWorkspace(): Promise<void> {
  const workspaceId = config.hostedWorkspaceId;
  if (!workspaceId) {
    if (await prisma.hostedWorkspace.findUnique({ where: { singleton: 1 } })) {
      throw new Error('This database requires its original HOSTED_WORKSPACE_ID');
    }
    return;
  }

  if (!UUID.test(workspaceId)) throw new Error('HOSTED_WORKSPACE_ID must be a UUID');
  const { hostedOwnerIssuer: ownerIssuer, hostedOwnerSubject: ownerSubject } = config;
  const issuer = URL.canParse(ownerIssuer) ? new URL(ownerIssuer) : null;
  if (!issuer || issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash ||
      !ownerSubject || ownerSubject.length > 255 || !/^[\x21-\x7e]+$/.test(ownerSubject) || ownerIssuer !== ownerIssuer.trim()) {
    throw new Error('Hosted workspaces require the exact verified HTTPS owner issuer and subject');
  }
  if (config.oidcDisabled || !config.authLocalEnabled || !config.mfaRequired ||
      config.adminEmails.length || config.oidcIssuerUrl || config.saml.entryPoint) {
    throw new Error('Hosted workspaces require local accounts with MFA and no SSO or development auth bypass');
  }
  if (!config.appBaseUrl.startsWith('https://') ||
      !process.env.AUTH_SESSION_SECRET || config.sessionSecret.length < 32 ||
      !process.env.ENCRYPTION_KEY || !/^[0-9a-f]{64}$/i.test(config.encryptionKey) ||
      config.encryptionKey === '0'.repeat(64)) {
    throw new Error('Hosted workspaces require HTTPS, a dedicated session secret, and a dedicated encryption key');
  }
  const settings = await ensureAuthSettings();
  if (!settings.localEnabled || !settings.mfaRequired || settings.oidcEnabled || settings.samlEnabled) {
    throw new Error('Saved auth settings are incompatible with hosted staff access');
  }

  const owner = config.bootstrapAdmin;
  const username = owner.username.trim().toLowerCase();
  const email = owner.email.trim().toLowerCase();
  // Hash before taking the lock. The locked section is database operations only.
  const passwordHash = owner.password.length >= MIN_PASSWORD_LENGTH ? await hashPassword(owner.password) : null;
  await withHostedStaffLock(async (db) => {
    const existing = await db.hostedWorkspace.findUnique({ where: { singleton: 1 } });
    if (existing) {
      if (existing.id !== workspaceId) throw new Error('Hosted workspace does not match this database');
      if (existing.ownerIssuer !== ownerIssuer || existing.ownerSubject !== ownerSubject) {
        throw new Error('Hosted owner identity does not match this database');
      }
      return;
    }
    if (await db.user.count()) throw new Error('A new hosted workspace requires an empty staff directory');
    if (!passwordHash || !username || !email || email === 'admin@localhost') {
      throw new Error('Provide a named bootstrap owner, email and password for the new workspace');
    }

    const user = await db.user.create({
      data: {
        username,
        email,
        displayName: username,
        passwordHash,
        passwordChangedAt: new Date(),
        role: 'workspace_owner',
      },
    });
    await db.hostedWorkspace.create({ data: { id: workspaceId, ownerUserId: user.id, ownerIssuer, ownerSubject } });
    await audit.record({
      entityType: 'user',
      entityId: user.id,
      action: 'create',
      changedBy: 'bootstrap',
      newValue: { username, role: user.role, authProvider: user.authProvider },
    }, db);
  });
}
