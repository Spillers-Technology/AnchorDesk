import Fastify from 'fastify';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { prisma } from '../db/prisma';
import { updateSetting } from '../services/settingsService';
import { attachmentUploadRoutes } from './attachmentUploads';
import { PART_BYTES } from '../services/attachmentPolicy';
import type { RequesterPrincipal } from '../types/principal';

const suite = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;

suite('portal multipart attachment lifecycle', () => {
  it('enforces owner and file size, retries parts and commits one visible attachment', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'anchordesk-upload-'));
    const app = Fastify();
    try {
      await updateSetting('storage', { backend: 'local', localDir: dir, maxAttachmentMiB: 2048 });
      await updateSetting('portal', { enabled: true, allowAttachments: true });
      const company = await prisma.company.create({ data: { name: 'Upload integration test' } });
      const contact = await prisma.contact.create({ data: { companyId: company.id, name: 'Requester', email: 'upload@example.test' } });
      const other = await prisma.contact.create({ data: { companyId: company.id, name: 'Other', email: 'other-upload@example.test' } });
      const ticket = await prisma.ticket.create({ data: { title: 'Attachment', companyId: company.id, contactId: contact.id, ticketNumber: '71100' } });
      const principal: RequesterPrincipal = { kind: 'requester', contactId: contact.id, companyId: company.id, name: contact.name, email: contact.email! };
      app.addHook('onRequest', async req => {
        req.principal = req.headers['x-test-other'] ? { ...principal, contactId: other.id, email: other.email! } : principal;
        req.actorSub = 'requester:test (portal)';
      });
      await app.register(attachmentUploadRoutes, { portal: true, prefix: '/portal' });
      const url = '/portal/tickets/' + ticket.id + '/uploads';
      const start = (size: number) => app.inject({ method: 'POST', url, payload: { filename: 'log.zip', size } });
      expect((await start(2 ** 31 + 1)).statusCode).toBe(413);
      expect((await start(2 ** 31)).statusCode).toBe(201);
      const begin = await start(PART_BYTES + 3);
      expect(begin.statusCode).toBe(201);
      const session = url + '/' + begin.json().id;
      const send = (part: number, bytes: Buffer, otherUser = false) => app.inject({
        method: 'PUT', url: session + '/' + part, payload: bytes,
        headers: { 'content-type': 'application/octet-stream', ...(otherUser ? { 'x-test-other': 'yes' } : {}) },
      });
      const complete = () => app.inject({ method: 'POST', url: session + '/complete' });
      const chunk = Buffer.alloc(PART_BYTES, 65);
      const tail = Buffer.from('end');
      expect((await send(2, tail)).statusCode).toBe(409);
      expect((await send(1, chunk, true)).statusCode).toBe(404);
      expect((await send(1, chunk)).statusCode).toBe(204);
      expect((await send(1, chunk)).statusCode).toBe(204);
      expect((await complete()).statusCode).toBe(409);
      expect((await send(2, tail)).statusCode).toBe(204);
      const result = await complete();
      expect(result.statusCode).toBe(200);
      expect((await complete()).json().id).toBe(result.json().id);
      const [attachment] = await prisma.attachment.findMany({ where: { ticketId: ticket.id } });
      expect(attachment).toMatchObject({ size: PART_BYTES + 3, portalVisible: true });
      const bytes = await readFile(path.join(dir, attachment.storageKey));
      expect(bytes.equals(Buffer.concat([chunk, tail]))).toBe(true);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  }, 60000);
});
