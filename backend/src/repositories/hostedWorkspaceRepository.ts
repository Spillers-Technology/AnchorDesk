import { Prisma } from '@prisma/client';
import { config, hostedOidcEnabled } from '../config/config';
import { prisma } from '../db/prisma';
import { ensureAuthSettings } from '../services/auth/authConfig';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../services/auth/password';
import * as audit from './auditRepository';
import { seedHostedSupportGrants } from './hostedSupportGrantRepository';

export const HOSTED_STAFF_LIMIT = 20;
export const isOidcSubject = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 255 && /^[\x21-\x7e]+$/.test(value);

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
      !isOidcSubject(ownerSubject) || ownerIssuer !== ownerIssuer.trim()) {
    throw new Error('Hosted workspaces require the exact verified HTTPS owner issuer and subject');
  }
  const oidc = hostedOidcEnabled();
  if (config.oidcDisabled || config.adminEmails.length || config.saml.entryPoint) {
    throw new Error('Hosted workspaces cannot use SAML, an admin allowlist or the development auth bypass');
  }
  if (oidc && (config.oidcIssuerUrl !== ownerIssuer || !config.oidcClientId || !config.oidcClientSecret ||
      !config.hostedOidcRequiredAcr || /\s/.test(config.hostedOidcRequiredAcr) ||
      (config.oidcRedirectUri && config.oidcRedirectUri !== `${config.appBaseUrl}/api/auth/oidc/callback`))) {
    throw new Error('Hosted OIDC requires the bound HTTPS issuer, dedicated client, exact callback URL and MFA assurance value');
  }
  if (config.hostedOidcDiscoveryUrl) {
    const discovery = URL.canParse(config.hostedOidcDiscoveryUrl) ? new URL(config.hostedOidcDiscoveryUrl) : null;
    if (!oidc || !discovery || discovery.origin !== issuer.origin || discovery.username || discovery.password ||
        discovery.search || discovery.hash || !discovery.pathname.endsWith('/.well-known/openid-configuration')) {
      throw new Error('Hosted OIDC discovery must be a well-known document on the bound issuer origin');
    }
  }
  if (!oidc && (!config.authLocalEnabled || !config.mfaRequired || config.oidcClientId || config.hostedOidcRequiredAcr)) {
    throw new Error('Hosted staging requires local MFA or a complete hosted OIDC configuration');
  }
  if (!config.appBaseUrl.startsWith('https://') ||
      !process.env.AUTH_SESSION_SECRET || config.sessionSecret.length < 32 ||
      !process.env.ENCRYPTION_KEY || !/^[0-9a-f]{64}$/i.test(config.encryptionKey) ||
      config.encryptionKey === '0'.repeat(64)) {
    throw new Error('Hosted workspaces require HTTPS, a dedicated session secret, and a dedicated encryption key');
  }
  const settings = await ensureAuthSettings();
  if (settings.samlEnabled || (!oidc && (!settings.localEnabled || !settings.mfaRequired || settings.oidcEnabled))) {
    throw new Error('Saved auth settings are incompatible with hosted staff access');
  }

  const owner = config.bootstrapAdmin;
  const username = owner.username.trim().toLowerCase();
  const email = owner.email.trim().toLowerCase();
  // Hash before taking the lock. The locked section is database operations only.
  const passwordHash = !oidc && owner.password.length >= MIN_PASSWORD_LENGTH ? await hashPassword(owner.password) : null;
  await withHostedStaffLock(async (db) => {
    const existing = await db.hostedWorkspace.findUnique({ where: { singleton: 1 }, include: { owner: true } });
    if (existing) {
      if (existing.id !== workspaceId) throw new Error('Hosted workspace does not match this database');
      if (existing.ownerIssuer !== ownerIssuer || existing.ownerSubject !== ownerSubject) {
        throw new Error('Hosted owner identity does not match this database');
      }
      if (!oidc && existing.owner.authProvider === 'oidc') {
        throw new Error('This hosted workspace requires OIDC');
      }
      if (oidc && existing.owner.authProvider === 'local') {
        await db.user.update({
          where: { id: existing.ownerUserId },
          data: { authProvider: 'oidc', subject: ownerSubject, passwordHash: null, attendedScreenView: false },
        });
        await db.user.updateMany({
          where: { authProvider: 'local' },
          data: { isActive: false, attendedScreenView: false },
        });
        await db.session.deleteMany({ where: { scope: 'staff' } });
        await audit.record({
          entityType: 'user',
          entityId: existing.ownerUserId,
          action: 'update',
          changedBy: 'bootstrap',
          newValue: { authProvider: 'oidc' },
        }, db);
      }
      if (oidc) await seedHostedSupportGrants(db);
      return;
    }
    if (await db.user.count()) throw new Error('A new hosted workspace requires an empty staff directory');
    if ((!oidc && !passwordHash) || !username || !email || email === 'admin@localhost') {
      throw new Error('Provide a named bootstrap owner and email, with a password only for private local staging');
    }

    const user = await db.user.create({
      data: {
        username,
        email,
        displayName: username,
        passwordHash,
        authProvider: oidc ? 'oidc' : 'local',
        subject: oidc ? ownerSubject : null,
        passwordChangedAt: passwordHash ? new Date() : null,
        role: 'workspace_owner',
      },
    });
    await db.hostedWorkspace.create({ data: { id: workspaceId, ownerUserId: user.id, ownerIssuer, ownerSubject } });
    if (oidc) await seedHostedSupportGrants(db);
    await audit.record({
      entityType: 'user',
      entityId: user.id,
      action: 'create',
      changedBy: 'bootstrap',
      newValue: { username, role: user.role, authProvider: user.authProvider },
    }, db);
  });
}
