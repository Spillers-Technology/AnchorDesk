import { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { config, hostedOidcEnabled } from '../config/config';
import { requireRole } from '../middleware/auth';
import { cancelStaffInvitation, issueStaffInvitation, listStaffInvitations } from '../repositories/hostedStaffInvitationRepository';
import { normalizePortalEmail } from '../services/auth/portalMagicLinks';

export async function hostedStaffInvitationRoutes(server: FastifyInstance) {
  const requireHostedOidc: preHandlerHookHandler = async (_req, reply) => {
    if (!hostedOidcEnabled()) return reply.status(404).send();
  };
  const ownerOnly = { preHandler: [requireHostedOidc, requireRole('workspace_owner')] };

  server.get('/users/invitations', ownerOnly, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return listStaffInvitations();
  });

  server.post('/users/invitations', {
    ...ownerOnly,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const body = (req.body ?? {}) as { username?: unknown; displayName?: unknown; email?: unknown; role?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : username;
    const email = normalizePortalEmail(body.email);
    if (!username || username.length > 100 || displayName.length > 150 || !email || email.length > 255 ||
        (body.role !== 'technician' && body.role !== 'readonly')) {
      return reply.status(400).send({ error: 'Provide staff details, intended email and role' });
    }
    const { token, ...invitation } = await issueStaffInvitation({
      username, displayName: displayName || username, email, role: body.role, issuedBy: req.user.id,
    });
    reply.header('cache-control', 'no-store');
    return reply.status(201).send({ ...invitation, url: config.appBaseUrl + '/#staff-invite=' + token });
  });

  server.delete<{ Params: { id: string } }>('/users/invitations/:id', ownerOnly, async (req, reply) => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(req.params.id)) {
      return reply.status(400).send({ error: 'Invalid invitation ID' });
    }
    if (!(await cancelStaffInvitation(req.params.id)).count) return reply.status(404).send({ error: 'Invitation unavailable' });
    return reply.status(204).send();
  });
}
