/**
 * All user DB access. Routes never touch Prisma's user model directly.
 *
 * Local usernames/emails are stored lowercased so lookups are case-insensitive
 * on Postgres (which is case-sensitive by default, unlike the old MariaDB
 * collation). passwordHash is never returned by the list/serialize helpers.
 */
import { AuthProvider, Prisma, User, UserRole } from '@prisma/client';
import { prisma } from '../db/prisma';
import * as audit from './auditRepository';
import { config, hostedOidcEnabled } from '../config/config';
import { projectHostedSupportGrant } from './hostedSupportGrantRepository';
import { assertStaffSeat, HOSTED_STAFF_LIMIT, withHostedStaffLock } from './hostedWorkspaceRepository';

/** Whether an SSO identity's email is in the AUTH_ADMIN_EMAILS allowlist. */
function isAllowlistedAdmin(email?: string | null): boolean {
  return !!email && config.adminEmails.includes(email.trim().toLowerCase());
}

/** Shape safe to send to clients — never includes secrets (password/TOTP). */
export type PublicUser = Omit<User, 'passwordHash' | 'totpSecret' | 'totpRecovery' | 'attendedScreenView'> & {
  hasPassword: boolean;
  mfaEnabled: boolean;
  hostedWorkspace?: true;
  staffSeatLimit?: number;
  hostedOidc?: true;
  attendedScreenView?: boolean;
};

export function toPublic(u: User): PublicUser {
  const { passwordHash, totpSecret, totpRecovery, attendedScreenView, ...rest } = u;
  return {
    ...rest,
    hasPassword: !!passwordHash,
    mfaEnabled: u.totpEnabled,
    ...(config.hostedWorkspaceId && {
      hostedWorkspace: true as const,
      staffSeatLimit: HOSTED_STAFF_LIMIT,
      ...(hostedOidcEnabled() && { hostedOidc: true as const }),
      attendedScreenView: u.isActive && canHoldAttendedScreenView(u.role) && attendedScreenView === true,
    }),
  };
}

export function list(): Promise<User[]> {
  return prisma.user.findMany({ orderBy: { username: 'asc' } });
}

export function findById(id: number): Promise<User | null> {
  return prisma.user.findUnique({ where: { id } });
}

/** Local accounts only — keyed on the lowercased username. */
export function findLocalByUsername(username: string): Promise<User | null> {
  return prisma.user.findFirst({
    where: { username: username.trim().toLowerCase(), authProvider: 'local' },
  });
}

export async function count(): Promise<number> {
  return prisma.user.count();
}

export interface CreateLocalInput {
  username: string;
  passwordHash: string;
  displayName?: string;
  email?: string;
  role?: UserRole;
}

export async function createLocal(input: CreateLocalInput, actor: string): Promise<User> {
  if (config.hostedWorkspaceId) {
    if (hostedOidcEnabled()) throw new HostedStaffValidationError('Use a verified OIDC invitation');
    if (input.role && input.role !== 'technician' && input.role !== 'readonly') {
      throw new HostedStaffValidationError('Only technician and read-only staff accounts can be added');
    }
    return withHostedStaffLock(async (db) => {
      await assertStaffSeat(db);
      return insertLocal(input, actor, db);
    });
  }
  return insertLocal(input, actor, prisma);
}

export function inviteHostedOidcStaff(
  input: Omit<CreateLocalInput, 'passwordHash'> & { subject: string },
  actor: string,
): Promise<User> {
  if (!hostedOidcEnabled() || (input.role && input.role !== 'technician' && input.role !== 'readonly')) {
    throw new HostedStaffValidationError('Invalid hosted staff invitation');
  }
  return withHostedStaffLock(async (db) => {
    await assertStaffSeat(db);
    return createHostedOidcStaff(db, input, actor);
  });
}

export async function createHostedOidcStaff(
  db: Prisma.TransactionClient,
  input: Omit<CreateLocalInput, 'passwordHash'> & { subject: string },
  actor: string,
): Promise<User> {
  const user = await db.user.create({
    data: {
      authProvider: 'oidc',
      subject: input.subject,
      username: input.username.trim().toLowerCase(),
      displayName: input.displayName?.trim() || input.username,
      email: input.email?.trim().toLowerCase() || null,
      role: input.role ?? 'technician',
    },
  });
  await audit.record({
    entityType: 'user',
    entityId: user.id,
    action: 'create',
    changedBy: actor,
    newValue: { username: user.username, role: user.role, authProvider: 'oidc' },
  }, db);
  await projectHostedSupportGrant(db, input.subject, false);
  return user;
}

async function insertLocal(input: CreateLocalInput, actor: string, db: Prisma.TransactionClient): Promise<User> {
  const user = await db.user.create({
    data: {
      authProvider: 'local',
      username: input.username.trim().toLowerCase(),
      passwordHash: input.passwordHash,
      passwordChangedAt: new Date(),
      displayName: input.displayName?.trim() || input.username,
      email: input.email?.trim().toLowerCase() || null,
      role: input.role ?? 'technician',
    },
  });
  await audit.record({
    entityType: 'user',
    entityId: user.id,
    action: 'create',
    changedBy: actor,
    newValue: { username: user.username, role: user.role, authProvider: 'local' },
  }, db);
  return user;
}

/**
 * Upsert an SSO identity (OIDC or SAML). Keyed on (authProvider, subject) so
 * the same person across providers stays distinct and a renamed username never
 * forks the account. Role/isActive are NOT overwritten on update — admins own
 * those locally even when the IdP is the identity source — with one exception:
 * an email in the AUTH_ADMIN_EMAILS allowlist is promoted to admin on every
 * login (promotion-only; a non-listed user is never demoted here).
 */
export async function upsertSso(opts: {
  provider: AuthProvider;
  subject: string;
  username: string;
  displayName?: string | null;
  email?: string | null;
  defaultRole?: UserRole;
}): Promise<User> {
  if (config.hostedWorkspaceId) throw new Error('SSO is disabled for hosted workspaces');
  const forceAdmin = isAllowlistedAdmin(opts.email);
  return prisma.user.upsert({
    where: { authProvider_subject: { authProvider: opts.provider, subject: opts.subject } },
    update: {
      username: opts.username.trim().toLowerCase(),
      displayName: opts.displayName ?? undefined,
      email: opts.email?.trim().toLowerCase() ?? undefined,
      // Promote allowlisted admins; leave everyone else's role untouched.
      role: forceAdmin ? 'admin' : undefined,
      lastSeenAt: new Date(),
    },
    create: {
      authProvider: opts.provider,
      subject: opts.subject,
      username: opts.username.trim().toLowerCase(),
      displayName: opts.displayName ?? opts.username,
      email: opts.email?.trim().toLowerCase() ?? null,
      role: forceAdmin ? 'admin' : opts.defaultRole ?? 'technician',
      lastSeenAt: new Date(),
    },
  });
}

export interface UpdateUserInput {
  displayName?: string;
  email?: string;
  role?: UserRole;
  isActive?: boolean;
  attendedScreenView?: boolean;
}

export class HostedStaffValidationError extends Error {}

export function canHoldAttendedScreenView(role: UserRole) {
  return role === 'technician' || role === 'workspace_owner';
}

export async function update(id: number, input: UpdateUserInput, actor: string): Promise<User> {
  if (config.hostedWorkspaceId) {
    return withHostedStaffLock((db) => updateUser(id, input, actor, db));
  }
  return updateUser(id, input, actor, prisma);
}

async function updateUser(id: number, input: UpdateUserInput, actor: string, db: Prisma.TransactionClient) {
  const before = await db.user.findUnique({ where: { id } });
  const data: Prisma.UserUpdateInput = {};
  if (input.displayName !== undefined) data.displayName = input.displayName;
  if (input.email !== undefined) data.email = input.email.trim().toLowerCase() || null;
  if (input.role !== undefined) data.role = input.role;
  if (input.isActive !== undefined) data.isActive = input.isActive;

  const hosted = !!config.hostedWorkspaceId;
  if (hosted && before) {
    if (input.role && input.role !== 'technician' && input.role !== 'readonly') {
      throw new HostedStaffValidationError('Invalid role for a workspace staff account');
    }
    if (before.role === 'workspace_owner' && (input.role !== undefined || input.isActive === false)) {
      throw new HostedStaffValidationError('The workspace owner must remain active');
    }
    if (!before.isActive && input.isActive === true) {
      if (hostedOidcEnabled() && before.authProvider !== 'oidc') {
        throw new HostedStaffValidationError('Invite this person using their verified OIDC subject');
      }
      await assertStaffSeat(db);
    }

    const eligible = (input.isActive ?? before.isActive) && canHoldAttendedScreenView(input.role ?? before.role);
    if (input.attendedScreenView === true && !eligible) {
      throw new HostedStaffValidationError('Attended screen view requires an active technician or the workspace owner');
    }
    data.attendedScreenView = eligible
      ? input.attendedScreenView ?? before.attendedScreenView
      : false;
  }

  const user = await db.user.update({ where: { id }, data });

  if (hostedOidcEnabled() && before && user.authProvider === 'oidc' && user.subject &&
      (before.attendedScreenView !== user.attendedScreenView || before.isActive !== user.isActive || before.role !== user.role)) {
    await projectHostedSupportGrant(db, user.subject, user.attendedScreenView && user.isActive);
  }

  // Deactivating a user kills their live sessions immediately.
  if (input.isActive === false) {
    await db.session.deleteMany({ where: { userId: id } });
  }

  await audit.record({
    entityType: 'user',
    entityId: id,
    action: 'update',
    changedBy: actor,
    oldValue: before ? {
      role: before.role,
      isActive: before.isActive,
      ...(hosted && { attendedScreenView: before.attendedScreenView }),
    } : null,
    newValue: {
      role: user.role,
      isActive: user.isActive,
      ...(hosted && { attendedScreenView: user.attendedScreenView }),
    },
  }, db);
  return user;
}

export async function setPassword(id: number, passwordHash: string, actor: string): Promise<User> {
  const user = await prisma.user.update({
    where: { id },
    data: { passwordHash, passwordChangedAt: new Date() },
  });
  // Force re-login everywhere after a password change.
  await prisma.session.deleteMany({ where: { userId: id } });
  await audit.record({
    entityType: 'user',
    entityId: id,
    action: 'update',
    changedBy: actor,
    newValue: { passwordChanged: true },
  });
  return user;
}

export async function remove(id: number, actor: string): Promise<User | null> {
  if (config.hostedWorkspaceId) return withHostedStaffLock((db) => removeUser(id, actor, db));
  return removeUser(id, actor, prisma);
}

async function removeUser(id: number, actor: string, db: Prisma.TransactionClient): Promise<User | null> {
  const user = await db.user.findUnique({ where: { id } });
  if (!user) return null;
  await db.user.delete({ where: { id } });
  if (hostedOidcEnabled() && user.authProvider === 'oidc' && user.subject) {
    await projectHostedSupportGrant(db, user.subject, false);
  }
  await audit.record({
    entityType: 'user',
    entityId: id,
    action: 'delete',
    changedBy: actor,
    oldValue: { username: user.username, role: user.role },
  }, db);
  return user;
}

/** Count active admins — used to block removing/demoting the last admin. */
export function countActiveAdmins(): Promise<number> {
  return prisma.user.count({ where: { role: 'admin', isActive: true } });
}

/** Update a user's own email signature (sanitized HTML, set by the caller). */
export function setSignature(id: number, signatureHtml: string | null): Promise<User> {
  return prisma.user.update({ where: { id }, data: { signatureHtml } });
}

/** Update a user's own UI theme preference (a palette id, validated by the caller). */
export function setThemePref(id: number, themePref: string | null): Promise<User> {
  return prisma.user.update({ where: { id }, data: { themePref } });
}

/** Update a user's own Kanban column selection (validated by the caller; null = default). */
export function setKanbanColumns(id: number, kanbanColumns: string[] | null): Promise<User> {
  return prisma.user.update({
    where: { id },
    data: { kanbanColumns: kanbanColumns ?? Prisma.DbNull },
  });
}

/** Active users who can own a ticket (admins + technicians). For the assignee picker. */
export function listAssignable() {
  return prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: config.hostedWorkspaceId ? ['workspace_owner', 'technician'] : ['admin', 'technician'] },
    },
    select: {
      id: true, username: true, displayName: true, role: true,
      portalProfile: { select: { optedIn: true, avatarStorageKey: true, avatarContentType: true } },
    },
    orderBy: [{ displayName: 'asc' }, { username: 'asc' }],
  });
}

// ─── TOTP / MFA ────────────────────────────────────────────────────────────

/** Stage a candidate TOTP secret (not yet active — totpEnabled stays false). */
export function stageTotpSecret(id: number, secret: string): Promise<User> {
  return prisma.user.update({
    where: { id },
    data: { totpSecret: secret, totpEnabled: false, totpRecovery: Prisma.JsonNull },
  });
}

/** Activate TOTP after a code is verified; store recovery-code hashes. */
export async function enableTotp(id: number, recoveryHashes: string[], actor: string): Promise<User> {
  const user = await prisma.user.update({
    where: { id },
    data: { totpEnabled: true, totpRecovery: recoveryHashes },
  });
  await audit.record({ entityType: 'user', entityId: id, action: 'update', changedBy: actor, newValue: { mfaEnabled: true } });
  return user;
}

export async function disableTotp(id: number, actor: string): Promise<User> {
  const user = await prisma.user.update({
    where: { id },
    data: { totpEnabled: false, totpSecret: null, totpRecovery: Prisma.JsonNull },
  });
  await audit.record({ entityType: 'user', entityId: id, action: 'update', changedBy: actor, newValue: { mfaEnabled: false } });
  return user;
}

/** Consume a recovery code if it matches; returns true and removes it on success. */
export async function consumeRecoveryCode(id: number, codeHash: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id } });
  const hashes = Array.isArray(user?.totpRecovery) ? (user!.totpRecovery as string[]) : [];
  if (!hashes.includes(codeHash)) return false;
  await prisma.user.update({
    where: { id },
    data: { totpRecovery: hashes.filter((h) => h !== codeHash) },
  });
  return true;
}
