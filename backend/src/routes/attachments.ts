import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import * as attachmentRepo from '../repositories/attachmentRepository';
import * as ticketRepo from '../repositories/ticketRepository';
import { currentStorage, storageForBackend, buildKey } from '../services/storage';

import { storeMultipartFile } from '../services/storage/storeMultipartFile';
import { uploadPolicy } from '../services/attachmentPolicy';

interface IdParam { id: string }

export async function attachmentRoutes(server: FastifyInstance) {
  // List attachment metadata for a ticket.
  server.get('/tickets/:id/attachments', async (req: FastifyRequest<{ Params: IdParam }>, reply: FastifyReply) => {
    const ticketId = parseInt(req.params.id);
    return reply.send(await attachmentRepo.listForTicket(ticketId));
  });

  // Upload one or more files to a ticket (multipart/form-data). Each file part is
  // streamed into the configured storage backend, then a metadata row is written.
  server.post('/tickets/:id/attachments', async (req: FastifyRequest<{ Params: IdParam }>, reply: FastifyReply) => {
    const ticketId = parseInt(req.params.id);
    const ticket = await ticketRepo.getById(ticketId);
    if (!ticket) return reply.status(404).send({ error: 'Ticket not found' });

    if (!req.isMultipart()) return reply.status(400).send({ error: 'Expected multipart/form-data' });

    const storage = await currentStorage();
    const { maxFileBytes } = await uploadPolicy();
    const created = [];
    try {
      for await (const part of req.files({ limits: { fileSize: maxFileBytes + 1, files: 10 } })) {
        const key = buildKey(ticketId, part.filename);
        const contentType = part.mimetype || 'application/octet-stream';
        const size = await storeMultipartFile(storage, key, contentType, part, maxFileBytes);
        const row = await attachmentRepo.create(
          {
            ticketId,
            filename: part.filename,
            contentType,
            size,
            storageBackend: storage.backend,
            storageKey: key,
            createdBy: req.actorSub,
            portalVisible: false,
          },
          req.actorSub,
        );
        created.push(row);
      }
    } catch (err) {
      req.log.error({ err }, 'Attachment upload failed');
      return reply.status(413).send({ error: (err as Error).message || 'Upload failed' });
    }

    if (created.length === 0) return reply.status(400).send({ error: 'No files in request' });
    return reply.status(201).send(created);
  });

  // Download an attachment's bytes, streamed from its recorded backend.
  server.get('/attachments/:id/download', async (req: FastifyRequest<{ Params: IdParam }>, reply: FastifyReply) => {
    const row = await attachmentRepo.getById(parseInt(req.params.id));
    if (!row) return reply.status(404).send({ error: 'Attachment not found' });

    const storage = await storageForBackend(row.storageBackend);
    let stream;
    try {
      stream = await storage.get(row.storageKey);
    } catch (err) {
      req.log.error({ err }, 'Attachment fetch failed');
      return reply.status(404).send({ error: 'Attachment bytes not found' });
    }
    // An MCP read returns one bounded page. Do not buffer a large object in
    // Fastify's injection response, and leave normal HTTP streaming unchanged.
    if (req.authChannel === 'mcp') {
      const query = req.query as Record<string, string>;
      const offset = Number(query.offset ?? 0);
      const length = Number(query.length ?? 65536);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > row.size ||
          !Number.isInteger(length) || length < 1 || length > 262144) {
        stream.destroy();
        return reply.status(400).send({ error: 'Invalid attachment range' });
      }
      const end = Math.min(offset + length, row.size);
      const chunks: Buffer[] = [];
      let position = 0;
      for await (const chunk of stream) {
        const bytes = Buffer.from(chunk);
        if (position + bytes.length > offset) {
          chunks.push(bytes.subarray(Math.max(0, offset - position), end - position));
        }
        position += bytes.length;
        if (position >= end) break;
      }
      if (position < end) return reply.status(502).send({ error: 'Incomplete attachment' });
      return reply.send({ size: row.size, offset, nextOffset: end < row.size ? end : null,
        base64: Buffer.concat(chunks).toString('base64') });
    }
    reply.header('Content-Length', row.size);
    reply.header('Content-Type', row.contentType);
    reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(row.filename)}"`);
    return reply.send(stream);
  });

  // Delete an attachment (bytes + metadata row).
  server.delete('/attachments/:id', async (req: FastifyRequest<{ Params: IdParam }>, reply: FastifyReply) => {
    const row = await attachmentRepo.getById(parseInt(req.params.id));
    if (!row) return reply.status(404).send({ error: 'Attachment not found' });
    const storage = await storageForBackend(row.storageBackend);
    await storage.delete(row.storageKey).catch((err) => req.log.warn({ err }, 'Storage delete failed'));
    await attachmentRepo.remove(row.id, req.actorSub);
    return reply.status(204).send();
  });
}
