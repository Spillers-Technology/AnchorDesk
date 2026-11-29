import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { prisma } from '../db/prisma';
import * as tickets from '../repositories/ticketRepository';

interface Intake {
  callId: string;
  issue: string;
  callerName?: string;
  callback?: string;
  organization?: string;
  summary?: string;
  disposition: 'intake' | 'disconnected' | 'escalation_requested';
}

// Each connector receives its own random key. The server stores only SHA-256 digests.
function authenticate(header: string | undefined, configured: string | undefined) {
  if (!configured || !header?.startsWith('Bearer ')) return null;
  const key = header.slice(7);
  if (!/^avi_[a-f0-9]{64}$/.test(key)) return null;
  const actual = createHash('sha256').update(key).digest();
  for (const [agent, digest] of Object.entries(JSON.parse(configured))) {
    if (/^[a-z][a-z0-9_-]{0,31}$/.test(agent) && typeof digest === 'string' &&
        /^[a-f0-9]{64}$/.test(digest) && timingSafeEqual(actual, Buffer.from(digest, 'hex'))) return agent;
  }
  return null;
}

const textField = (maxLength: number) => ({ type: 'string', maxLength, minLength: 1 });
const uuid = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
export async function voiceIntakeRoutes(server: FastifyInstance) {
  server.post<{ Body: Intake }>('/voice-intake/tickets', {
    bodyLimit: 16384,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    onRequest: async (req, reply) => {
      const agent = authenticate(req.headers.authorization, process.env.VOICE_INTAKE_KEY_HASHES);
      if (!agent) return reply.code(401).send({ error: 'Voice intake credential required' });
      req.actorSub = 'voice:' + agent;
    },
    schema: { body: { type: 'object', additionalProperties: false,
      required: ['callId', 'issue', 'disposition'], properties: {
        callId: { type: 'string', pattern: uuid }, issue: textField(250),
        callerName: textField(120), callback: textField(60), organization: textField(160), summary: textField(1000),
        disposition: { type: 'string', enum: ['intake', 'disconnected', 'escalation_requested'] },
      } } },
  }, async (req, reply) => {
    const { callId, issue, callerName, callback, organization, summary, disposition } = req.body;
    const receipt = () => prisma.ticket.findUnique({ where: { voiceCallId: callId }, select: { ticketNumber: true } });
    // The UUID originates in Asterisk. A replay receives an acknowledgement only.
    const existing = await receipt();
    if (existing) return reply.send({ accepted: true });
    const description = [
      'Caller-provided details (unverified)', 'Name: ' + (callerName || 'Not provided'),
      'Callback: ' + (callback || 'Not provided'), 'Organization: ' + (organization || 'Not provided'),
      'Issue: ' + issue, 'Summary: ' + (summary || issue), 'Agent: ' + req.actorSub.slice(6),
      'Call disposition: ' + disposition, 'Call UUID: ' + callId.toLowerCase(),
    ].join('\n');
    try {
      await tickets.create({ title: issue, summary: summary ?? issue, description }, req.actorSub, { voiceCallId: callId });
    } catch (error) {
      if ((error as {code?: string}).code !== 'P2002' || !await receipt()) throw error;
      return reply.send({ accepted: true });
    }
    return reply.code(201).send({ accepted: true });
  });
}
