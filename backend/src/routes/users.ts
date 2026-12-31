/**
 * Admin user management + auth settings. All routes require the admin role.
 *
 * Local accounts are created/edited here; SSO users appear automatically on
 * first login and can have their role/active state managed. Guard rails prevent
 * locking yourself out (can't remove or demote the last active admin).
 */
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '@prisma/client';
import { config, hostedOidcEnabled } from '../config/config';
import { HostedStaffLimitError, isOidcSubject } from '../repositories/hostedWorkspaceRepository';
import { hasPrismaCode } from '../util/prismaErrors';
import { requireRole } from '../middleware/auth';
import * as userRepo from '../repositories/userRepository';
import * as audit from '../repositories/auditRepository';
import { mailTransport } from '../services/mail/SmtpMailTransport';
import { welcomeEmail, welcomeInput } from '../services/mail/welcomeEmail';
import { hashPassword } from '../services/auth/password';
import {
  getAuthSettings,
  updateAuthSettings,
  toPublicSettings,
  UpdateAuthSettingsInput,
} from '../services/auth/authConfig';
import { resetOidcCache } from '../services/auth/oidcService';
import { resetSamlCache } from '../services/auth/samlService';
import { getPortal } from '../services/settingsService';
import { portalProfileAvatarUrl } from '../services/portalProfileAvatar';

interface IdParam {
  id: string;
}

const ROLES: UserRole[] = ['admin', 'technician', 'readonly'];
const isRole = (r: unknown): r is UserRole => typeof r === 'string' && ROLES.includes(r as UserRole);

export async function userRoutes(server: FastifyInstance) {
  const adminOnly = { preHandler: requireRole('admin') };
  const hosted = !!config.hostedWorkspaceId;
  const staffManager = hosted ? { preHandler: requireRole('workspace_owner') } : adminOnly;

  // Assignable users (admins + technicians) for the ticket assignee picker.
  // Authenticated but not admin-only — any user can see who a ticket can go to.
  server.get('/assignees', async (_req, reply) => {
    const [users, portal] = await Promise.all([userRepo.listAssignable(), getPortal()]);
    // Use the same revocable image URL as portal replies. Never return the
    // profile itself, a storage key or a private upload's URL in this list.
    return reply.header('Cache-Control', 'no-store').send(users.map(({ id, username, displayName, role, portalProfile }) => ({
      id, username, displayName, role,
      avatarUrl: portal.technicianIdentity === 'named' && portalProfile?.optedIn
        && portalProfile.avatarStorageKey && portalProfile.avatarContentType
        ? portalProfileAvatarUrl(id, portalProfile.avatarStorageKey)
        : null,
    })));
  });

  // ─── Users ────────────────────────────────────────────────────────────────
  server.get('/users', staffManager, async (_req, reply) => {
    const users = await userRepo.list();
    return reply.send(users.map(userRepo.toPublic));
  });

  server.post('/users', staffManager, async (req: FastifyRequest, reply: FastifyReply) => {
    const body = (req.body ?? {}) as {
      username?: string;
      password?: string;
      oidcSubject?: string;
      displayName?: string;
      email?: string;
      role?: string;
    };
    const inviteOidc = hostedOidcEnabled();
    if (!body.username || (!inviteOidc && !body.password)) {
      return reply.status(400).send({ error: 'username and password are required' });
    }
    if (body.role && !isRole(body.role)) return reply.status(400).send({ error: 'invalid role' });
    if (hosted && (
      typeof body.username !== 'string' || !body.username.trim() ||
      (!inviteOidc && typeof body.password !== 'string') || typeof body.email !== 'string' ||
      !/^[^@\s]+@[^@\s]+$/.test(body.email.trim())
    )) return reply.status(400).send({ error: 'Provide a username and email address for each person' });
    if (inviteOidc && (!isOidcSubject(body.oidcSubject) || body.password !== undefined)) {
      return reply.status(400).send({ error: 'Provide the exact verified OIDC subject for this staff invitation' });
    }

    const existing = await userRepo.findLocalByUsername(body.username);
    if (existing) return reply.status(409).send({ error: 'username already exists' });

    try {
      const staff = {
        username: body.username,
        displayName: body.displayName,
        email: body.email,
        role: isRole(body.role) ? body.role : 'technician' as const,
      };
      const user = inviteOidc
        ? await userRepo.inviteHostedOidcStaff({ ...staff, subject: body.oidcSubject! }, req.actorSub)
        : await userRepo.createLocal({ ...staff, passwordHash: await hashPassword(body.password!) }, req.actorSub);
      return reply.status(201).send(userRepo.toPublic(user));
    } catch (err) {
      if (err instanceof HostedStaffLimitError) return reply.status(409).send({ error: err.message });
      if (hosted && hasPrismaCode(err, 'P2002')) {
        return reply.status(409).send({ error: inviteOidc ? 'Username or OIDC subject is already assigned' : 'username already exists' });
      }
      return reply.status(400).send({ error: (err as Error).message });
    }
  });

  server.patch<{ Params: IdParam }>('/users/:id', staffManager, async (req, reply) => {
    const id = parseInt(req.params.id, 10);
    const body = (req.body ?? {}) as {
      displayName?: string;
      email?: string;
      role?: string;
      isActive?: boolean;
      attendedScreenView?: boolean;
    };
    if (body.role !== undefined && !isRole(body.role)) return reply.status(400).send({ error: 'invalid role' });

    if (hosted && (
      (body.isActive !== undefined && typeof body.isActive !== 'boolean') ||
      (body.attendedScreenView !== undefined && typeof body.attendedScreenView !== 'boolean') ||
      (body.email !== undefined && (typeof body.email !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(body.email.trim())))
    )) return reply.status(400).send({ error: 'Invalid workspace staff fields' });

    const target = await userRepo.findById(id);
    if (!target) return reply.status(404).send({ error: 'user not found' });

    // Don't let the last active admin be demoted or deactivated.
    const losingAdmin =
      target.role === 'admin' &&
      target.isActive &&
      ((body.role !== undefined && body.role !== 'admin') || body.isActive === false);
    if (losingAdmin && (await userRepo.countActiveAdmins()) <= 1) {
      return reply.status(400).send({ error: 'Cannot demote or deactivate the last active admin' });
    }

    try {
      const user = await userRepo.update(id, {
        displayName: body.displayName,
        email: body.email,
        role: isRole(body.role) ? body.role : undefined,
        isActive: body.isActive,
        attendedScreenView: hosted ? body.attendedScreenView : undefined,
      }, req.actorSub);
      return reply.send(userRepo.toPublic(user));
    } catch (err) {
      if (err instanceof HostedStaffLimitError) return reply.status(409).send({ error: err.message });
      if (err instanceof userRepo.HostedStaffValidationError) return reply.status(400).send({ error: err.message });
      if (hosted && hasPrismaCode(err, 'P2025')) return reply.status(404).send({ error: 'user not found' });
      throw err;
    }
  });

  server.post<{ Params: IdParam }>('/users/:id/welcome-email', {
    ...staffManager,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const id = Number(req.params.id);
    const parsed = welcomeInput.safeParse(req.body);
    if (!/^[1-9]\d*$/.test(req.params.id) || id > 2147483647 || !parsed.success) {
      return reply.code(400).send({ error: 'Check the saved email address, subject and message.' });
    }
    const target = await userRepo.findById(id);
    if (!target) return reply.code(404).send({ error: 'User not found.' });
    if (!target.isActive || !target.email || target.email.trim() !== parsed.data.expectedEmail) {
      return reply.code(409).send({ error: 'Account or email changed. Refresh the user list before sending.' });
    }
    const mail = welcomeEmail(target, parsed.data, config.appBaseUrl);
    if (!mail) return reply.code(503).send({ error: 'Set APP_BASE_URL to the AnchorDesk sign-in URL.' });
    const configured = await mailTransport.isConfigured();
    if (parsed.data.mode === 'preview') return { html: mail.html, configured };
    if (!configured) return reply.code(503).send({ error: 'Configure outgoing SMTP before sending.' });

    // Audit the request before the irreversible handoff. Never store the message or credentials here.
    await audit.record({
      entityType: 'user', entityId: id, action: 'update', changedBy: req.actorSub,
      newValue: { welcomeEmail: 'requested' },
    });
    try {
      await mailTransport.send({ ...mail, to: target.email.trim() });
    } catch {
      return reply.code(502).send({ error: 'Could not confirm delivery. Check the mail relay before retrying.' });
    }
    return { ok: true };
  });

  // Admin password reset for a local account.
  server.post<{ Params: IdParam }>(
    '/users/:id/password',
    staffManager,
    async (req, reply) => {
      if (hostedOidcEnabled()) return reply.status(404).send();
      const id = parseInt(req.params.id, 10);
      const { password } = (req.body ?? {}) as { password?: string };
      if (!password) return reply.status(400).send({ error: 'password required' });

      const target = await userRepo.findById(id);
      if (!target) return reply.status(404).send({ error: 'user not found' });
      if (target.authProvider !== 'local') {
        return reply.status(400).send({ error: 'Only local accounts have passwords' });
      }
      try {
        const hash = await hashPassword(password);
        await userRepo.setPassword(id, hash, req.actorSub);
      } catch (err) {
        return reply.status(400).send({ error: (err as Error).message });
      }
      return reply.send({ ok: true });
    }
  );

  server.delete<{ Params: IdParam }>('/users/:id', staffManager, async (req, reply) => {
    const id = parseInt(req.params.id, 10);
    if (id === req.user.id) return reply.status(400).send({ error: 'You cannot delete your own account' });

    const target = await userRepo.findById(id);
    if (!target) return reply.status(404).send({ error: 'user not found' });
    if (target.role === 'admin' && target.isActive && (await userRepo.countActiveAdmins()) <= 1) {
      return reply.status(400).send({ error: 'Cannot delete the last active admin' });
    }

    await userRepo.remove(id, req.actorSub);
    return reply.status(204).send();
  });

  // ─── Auth settings ──────────────────────────────────────────────────────────
  server.get('/auth/settings', adminOnly, async (_req, reply) => {
    const settings = await getAuthSettings();
    return reply.send(toPublicSettings(settings));
  });

  server.patch('/auth/settings', adminOnly, async (req: FastifyRequest, reply: FastifyReply) => {
    const body = (req.body ?? {}) as UpdateAuthSettingsInput;
    const updated = await updateAuthSettings(body);
    // IdP config may have changed — drop cached discovery/clients.
    resetOidcCache();
    resetSamlCache();
    return reply.send(toPublicSettings(updated));
  });
}
