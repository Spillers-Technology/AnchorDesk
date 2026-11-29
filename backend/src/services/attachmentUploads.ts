import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import * as attachments from '../repositories/attachmentRepository';
import * as portal from '../repositories/portalRepository';
import type { RequesterPrincipal } from '../types/principal';
import { buildKey, currentStorage, storageFromConfig } from './storage';
import { PART_BYTES, uploadError, enforceUploadLimit } from './attachmentPolicy';

import { getStorage } from './settingsService';

const expiry = () => new Date(Date.now() + 24 * 60 * 60 * 1000);
export type UploadOwner = { ticketId: number; owner: string; actor: string; requester?: RequesterPrincipal };
export type FileMetadata = { filename: string; contentType: string; size: number };

export async function startUpload(who: UploadOwner, file: FileMetadata) {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || !file.filename?.trim() ||
      file.filename.length > 500 || file.contentType.length > 150) throw uploadError(400, 'Invalid attachment metadata.');
  await enforceUploadLimit(file.size);
  const storage = await currentStorage();
  const storageKey = buildKey(who.ticketId, file.filename);
  const providerId = await storage.beginUpload(storageKey, file.contentType);
  try {
    return await prisma.attachmentUpload.create({
      data: { id: randomUUID(), ticketId: who.ticketId, owner: who.owner, ...file,
        backend: storage.backend, storageKey, providerId, expiresAt: expiry() },
      select: { id: true },
    });
  } catch (error) {
    await storage.abortUpload(storageKey, providerId);
    throw error;
  }
}

async function locked(tx: Prisma.TransactionClient, who: UploadOwner, id: string) {
  const rows = await tx.$queryRaw<{id: string}[]>`SELECT id FROM attachment_uploads WHERE id = ${id}::uuid
    AND ticket_id = ${who.ticketId} AND owner = ${who.owner} AND expires_at > now() FOR UPDATE`;
  if (!rows.length) throw uploadError(404, 'Upload expired or unavailable.');
  return tx.attachmentUpload.findUniqueOrThrow({ where: { id } });
}

export async function writeUploadPart(who: UploadOwner, id: string, number: number, bytes: Buffer) {
  const config = await getStorage();
  return prisma.$transaction(async tx => {
    const row = await locked(tx, who, id);
    const offset = (number - 1) * PART_BYTES;
    if (!Number.isSafeInteger(number) || number < 1 || offset >= row.size ||
        bytes.length !== Math.min(PART_BYTES, row.size - offset)) throw uploadError(400, 'Incorrect attachment part length.');
    if (number <= row.parts.length) return; // First successful write wins, including a lost acknowledgement.
    if (number !== row.parts.length + 1) throw uploadError(409, 'Upload parts in order.');
    const storage = storageFromConfig(row.backend, config);
    const tag = await storage.writePart(row.storageKey, row.providerId, number, offset, bytes);
    await tx.attachmentUpload.update({ where: { id }, data: { parts: { push: tag }, expiresAt: expiry() } });
  }, { timeout: 60000 });
}

export async function finishUpload(who: UploadOwner, id: string) {
  const config = await getStorage();
  const finalize = async (tx: Prisma.TransactionClient) => {
    const row = await locked(tx, who, id);
    if (row.attachmentId !== null) return tx.attachment.findFirst({ where: { id: row.attachmentId, ticketId: who.ticketId } });
    if (row.parts.length !== Math.ceil(row.size / PART_BYTES)) throw uploadError(409, 'Missing attachment parts.');
    await enforceUploadLimit(row.size, (config.maxAttachmentMiB ?? 25) * 1048576);
    const storage = storageFromConfig(row.backend, config);
    await storage.finishUpload(row.storageKey, row.providerId, row.parts, row.size);
    const attachment = await attachments.create({
      ticketId: who.ticketId, filename: row.filename, size: row.size, contentType: row.contentType,
      storageKey: row.storageKey, storageBackend: row.backend, createdBy: who.actor, portalVisible: !!who.requester,
    }, who.actor, tx);
    await tx.attachmentUpload.update({ where: { id }, data: { attachmentId: attachment.id, expiresAt: expiry() } });
    return attachment;
  };
  if (!who.requester) return prisma.$transaction(finalize, { timeout: 60000 });
  const scope = await portal.resolvePortalTicketScope(who.requester);
  if (!scope) return null;
  return portal.mutateOwnedTicket(who.requester, who.ticketId, scope, finalize, 60000);
}

export async function pruneExpiredUploads() {
  const rows = await prisma.attachmentUpload.findMany({
    where: { expiresAt: { lt: new Date() } }, orderBy: { expiresAt: 'asc' }, take: 100, select: { id: true },
  });
  if (!rows.length) return;
  const config = await getStorage();
  for (const { id } of rows) {
    await prisma.$transaction(async tx => {
      const expired = await tx.$queryRaw<{id: string}[]>`SELECT id FROM attachment_uploads
        WHERE id = ${id}::uuid AND expires_at <= now() FOR UPDATE SKIP LOCKED`;
      if (!expired.length) return;
      const row = await tx.attachmentUpload.findUniqueOrThrow({ where: { id } });
      if (row.attachmentId === null) {
        const storage = storageFromConfig(row.backend, config);
        await storage.abortUpload(row.storageKey, row.providerId);
      }
      await tx.attachmentUpload.delete({ where: { id } });
    }, { timeout: 60000 });
  }
}
