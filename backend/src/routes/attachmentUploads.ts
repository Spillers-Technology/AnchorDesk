import { FastifyInstance, FastifyRequest } from 'fastify';
import { prisma } from '../db/prisma';
import * as portal from '../repositories/portalRepository';
import { requesterPrincipalFor } from '../types/principal';
import { getPortal } from '../services/settingsService';
import { PART_BYTES, uploadError, uploadPolicy } from '../services/attachmentPolicy';
import { startUpload, writeUploadPart, finishUpload, UploadOwner } from '../services/attachmentUploads';
import { serializePortalAttachment } from '../services/portalSerializer';

type Params = { id: string; uploadId: string; part: string };
type Request = FastifyRequest<{ Params: Params }>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function attachmentUploadRoutes(server: FastifyInstance, options: { portal: boolean }) {
  server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: PART_BYTES }, (_req, body, done) => done(null, body));
  server.addHook('onRequest', async (req, reply) => {
    if (options.portal) {
      reply.header('Cache-Control', 'private, no-store');
      if (!requesterPrincipalFor(req)) throw uploadError(403, 'Requester session required.');
      const settings = await getPortal();
      if (!settings.enabled || !settings.allowAttachments) throw uploadError(403, 'Portal attachments are disabled.');
    }
  });
  const owner = async (req: Request): Promise<UploadOwner> => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || (req.params.uploadId && !uuid.test(req.params.uploadId))) {
      throw uploadError(400, 'Invalid ticket or upload ID.');
    }
    const requester = requesterPrincipalFor(req);
    const allowed = requester ? await portal.ownsTicket(requester, id)
      : await prisma.ticket.findFirst({ where: { id, status: { not: 'Deleted' } }, select: { id: true } });
    if (!allowed) throw uploadError(404, 'Ticket unavailable.');
    return { ticketId: id, requester: requester ?? undefined, actor: req.actorSub,
      owner: requester ? 'contact:' + requester.contactId + ':' + requester.companyId : 'staff:' + req.user.id };
  };

  server.get('/attachment-upload-policy', async () => uploadPolicy());
  server.post<{Params: Params; Body: { filename: string; contentType?: string; size: number }}>('/tickets/:id/uploads', {
    config: options.portal ? { rateLimit: { max: 12, timeWindow: '1 hour', keyGenerator: (req: FastifyRequest) => 'upload:' + (requesterPrincipalFor(req)?.contactId ?? req.ip), hook: 'preHandler' } } : {},
  }, async (req, reply) => {
    const who = await owner(req);
    const { filename, size, contentType } = req.body ?? {};
    if (typeof filename !== 'string' || (contentType !== undefined && typeof contentType !== 'string')) throw uploadError(400, 'Invalid attachment.');
    return reply.code(201).send(await startUpload(who, { filename, size, contentType: contentType || 'application/octet-stream' }));
  });
  server.put<{Params: Params}>('/tickets/:id/uploads/:uploadId/:part', { bodyLimit: PART_BYTES }, async (req, reply) => {
    const who = await owner(req);
    if (!Buffer.isBuffer(req.body)) throw uploadError(400, 'Expected binary attachment data.');
    await writeUploadPart(who, req.params.uploadId, Number(req.params.part), req.body);
    return reply.code(204).send();
  });
  server.post<{Params: Params}>('/tickets/:id/uploads/:uploadId/complete', async (req, reply) => {
    const attachment = await finishUpload(await owner(req), req.params.uploadId);
    if (!attachment) throw uploadError(404, 'Attachment unavailable.');
    return reply.send(options.portal ? serializePortalAttachment(attachment) : attachment);
  });
}
