import { createHash } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { config } from '../config/config';
import { prisma } from '../db/prisma';
import { canHoldAttendedScreenView } from '../repositories/userRepository';
import { createSupportHandoff, hostedSupportConfig, readSupportHandoff, TERMINAL_SUPPORT_STATES } from '../services/hostedSupport';
import { parseId } from '../util/ids';

export async function hostedSupportRoutes(server: FastifyInstance) {
  if (!hostedSupportConfig()) return;
  const throttle = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  server.get<{ Params: { id: string } }>('/tickets/:id/attended-support', throttle, async (req, reply) => {
    const ticketId = parseId(req.params.id);
    if (ticketId === null) return reply.status(400).send({ error: 'Invalid ticket ID' });
    if (!await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true } })) {
      return reply.status(404).send({ error: 'Ticket not found' });
    }
    const handoffs = await prisma.hostedSupportHandoff.findMany({
      where: { ticketId },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    const reconciled = await Promise.all(handoffs.map(async (entry) => {
      if (TERMINAL_SUPPORT_STATES.includes(entry.state)) return entry;
      try {
        const state = await readSupportHandoff(entry.id);
        // A slower poll must not overwrite a newer state already written by
        // another request. Keep an existing durable session ID on peer retries.
        if (state.state === entry.state && state.sessionId === entry.sessionId) return entry;
        const updated = await prisma.hostedSupportHandoff.updateMany({
          where: { id: entry.id, updatedAt: entry.updatedAt, state: entry.state },
          data: { state: state.state, sessionId: state.sessionId ?? entry.sessionId },
        });
        if (updated.count) return { ...entry, ...state, sessionId: state.sessionId ?? entry.sessionId };
      } catch {
        return { ...entry, statusUnavailable: true };
      }
      return prisma.hostedSupportHandoff.findUnique({ where: { id: entry.id } });
    }));
    return reconciled.filter((entry) => entry !== null);
  });

  server.post<{ Params: { id: string } }>('/tickets/:id/attended-support', throttle, async (req, reply) => {
    const ticketId = parseId(req.params.id);
    if (ticketId === null) return reply.status(400).send({ error: 'Invalid ticket ID' });
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { authProvider: true, subject: true, isActive: true, role: true, attendedScreenView: true },
    });
    if (req.authChannel !== 'web' || !user?.isActive || user.authProvider !== 'oidc' || !user.subject ||
        !canHoldAttendedScreenView(user.role) || !user.attendedScreenView) {
      return reply.status(403).send({ error: 'Attended screen view requires a workspace grant' });
    }

    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { mergedIntoId: true } });
    if (!ticket) return reply.status(404).send({ error: 'Ticket not found' });
    if (ticket.mergedIntoId !== null) return reply.status(409).send({ error: 'Start support from the active ticket' });

    // Correlate requests without sending ticket title, notes, contacts or a
    // customer-supplied workspace or identity to Flyw8t.
    const ticketRef = createHash('sha256').update(config.hostedWorkspaceId + ':' + ticketId).digest('hex');
    let handoff: Awaited<ReturnType<typeof createSupportHandoff>>;
    try {
      handoff = await createSupportHandoff({
        issuer: config.hostedOwnerIssuer, subject: user.subject,
      }, ticketRef);
    } catch {
      return reply.status(502).send({ error: 'Flyw8t could not prepare attended support' });
    }
    await prisma.hostedSupportHandoff.create({
      data: { id: handoff.id, ticketId, requestedBy: req.user.id, actor: req.actorSub, state: 'pending' },
    });
    reply.header('cache-control', 'no-store');
    return reply.status(201).send(handoff);
  });
}
