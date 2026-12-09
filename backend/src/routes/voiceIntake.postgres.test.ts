import Fastify from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { ensurePgExtras } from '../db/pgExtras';
import { prisma } from '../db/prisma';
import { voiceIntakeRoutes } from './voiceIntake';
import { isPublic } from '../middleware/publicPaths';

const suite = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;
suite('write-only voice service identity', () => {
  it('deduplicates concurrent original UUIDs and returns no ticket data', async () => {
    const app = Fastify();
    const aliceKey = 'avi_' + 'a'.repeat(64);
    const bobKey = 'avi_' + 'b'.repeat(64);
    const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
    const previous = process.env.VOICE_INTAKE_KEY_HASHES;
    process.env.VOICE_INTAKE_KEY_HASHES = JSON.stringify({
      alice: hashKey(aliceKey),
      bob: hashKey(bobKey),
    });
    const callId = randomUUID();
    const url = '/voice-intake/tickets';
    const payload = { callId, callerName: 'Test caller', organization: 'Reported org', issue: 'Synthetic support call',
      callback: 'Not provided', disposition: 'intake', summary: 'Audio test', companyId: 9876543 };
    try {
      await ensurePgExtras(app.log);
      await app.register(voiceIntakeRoutes);
      expect(isPublic(url, 'POST')).toBe(true);
      expect(isPublic(url, 'GET')).toBe(false);
      expect((await app.inject({ method: 'POST', url, payload })).statusCode).toBe(401);
      const send = (key: string, data = payload) =>
        app.inject({ method: 'POST', url, payload: data, headers: { authorization: 'Bearer ' + key } });
      const aliceReplies = await Promise.all([send(aliceKey), send(aliceKey)]);
      const bobReplay = await send(bobKey, { ...payload, issue: 'Different caller issue' });
      const bobFresh = await send(bobKey, { ...payload, callId: randomUUID() });
      for (const reply of [...aliceReplies, bobReplay, bobFresh]) {
        expect(reply.statusCode).toBe(200);
        expect(reply.json()).toEqual({ accepted: true });
      }
      const rows = await prisma.ticket.findMany({ where: { voiceCallId: callId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].title).toBe(payload.issue);
      expect(rows[0].description).toContain('Reported org');
      expect(rows[0].description).toContain('Agent: alice');
      expect(rows[0].companyId).not.toBe(payload.companyId);
      const audit = await prisma.auditLog.findMany({
        where: { entityType: 'ticket', entityId: rows[0].id, action: 'create' },
        select: { changedBy: true },
      });
      expect(audit).toEqual([{ changedBy: 'voice:alice' }]);
    } finally {
      if (previous === undefined) delete process.env.VOICE_INTAKE_KEY_HASHES;
      else process.env.VOICE_INTAKE_KEY_HASHES = previous;
      await app.close();
      await prisma.$disconnect();
    }
  });

  it.each(['{', 'null'])('rejects a credential if the digest configuration is %s', async (configured) => {
    const app = Fastify();
    const previous = process.env.VOICE_INTAKE_KEY_HASHES;
    process.env.VOICE_INTAKE_KEY_HASHES = configured;
    try {
      await app.register(voiceIntakeRoutes);
      const reply = await app.inject({
        method: 'POST', url: '/voice-intake/tickets',
        payload: { callId: randomUUID(), issue: 'Synthetic call', disposition: 'intake' },
        headers: { authorization: 'Bearer avi_' + 'a'.repeat(64) },
      });
      expect(reply.statusCode).toBe(401);
    } finally {
      if (previous === undefined) delete process.env.VOICE_INTAKE_KEY_HASHES;
      else process.env.VOICE_INTAKE_KEY_HASHES = previous;
      await app.close();
    }
  });
});
