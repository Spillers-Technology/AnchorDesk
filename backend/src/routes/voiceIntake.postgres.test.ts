import Fastify from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { prisma } from '../db/prisma';
import { voiceIntakeRoutes } from './voiceIntake';
import { isPublic } from '../middleware/publicPaths';

const suite = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;
suite('write-only voice service identity', () => {
  it('deduplicates concurrent original UUIDs and returns no ticket data', async () => {
    const app = Fastify();
    const key = 'avi_' + 'a'.repeat(64);
    const previous = process.env.VOICE_INTAKE_KEY_HASHES;
    process.env.VOICE_INTAKE_KEY_HASHES = JSON.stringify({ alice: createHash('sha256').update(key).digest('hex') });
    const callId = randomUUID();
    const url = '/voice-intake/tickets';
    const payload = { callId, callerName: 'Test caller', organization: 'Reported org', issue: 'Synthetic support call',
      callback: 'Not provided', disposition: 'intake', summary: 'Audio test', companyId: 9876543 };
    try {
      await app.register(voiceIntakeRoutes);
      expect(isPublic(url, 'POST')).toBe(true);
      expect(isPublic(url, 'GET')).toBe(false);
      expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(401);
      const send = () => app.inject({ method: 'POST', url, payload, headers: { authorization: 'Bearer ' + key } });
      const replies = await Promise.all([send(), send()]);
      expect(replies.map(r => r.statusCode).sort()).toEqual([200, 201]);
      for (const r of replies) expect(r.json()).toEqual({ accepted: true });
      const rows = await prisma.ticket.findMany({ where: { voiceCallId: callId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].description).toContain('Reported org');
      expect(rows[0].companyId).not.toBe(payload.companyId);
    } finally {
      if (previous === undefined) delete process.env.VOICE_INTAKE_KEY_HASHES;
      else process.env.VOICE_INTAKE_KEY_HASHES = previous;
      await app.close();
      await prisma.$disconnect();
    }
  });
});
