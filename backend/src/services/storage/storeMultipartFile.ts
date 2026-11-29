import type { MultipartFile } from '@fastify/multipart';
import type { AttachmentStorage } from './AttachmentStorage';
import { PART_BYTES, uploadError } from '../attachmentPolicy';

/** Consume one MIME part with bounded memory. Small files keep their single write. */
export async function storeMultipartFile(storage: AttachmentStorage, key: string, type: string, file: MultipartFile, limit: number) {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  let total = 0;
  let uploadId: string | undefined;
  let offset = 0;
  const tags: string[] = [];
  const write = async () => {
    uploadId ??= await storage.beginUpload(key, type);
    const bytes = Buffer.concat(pending, pendingBytes);
    tags.push(await storage.writePart(key, uploadId, tags.length + 1, offset, bytes));
    offset += bytes.length;
    pending = [];
    pendingBytes = 0;
  };
  try {
    for await (const raw of file.file) {
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      total += chunk.length;
      if (total > limit) throw uploadError(413, 'Attachment exceeds the upload limit.');
      let pos = 0;
      while (pos < chunk.length) {
        const count = Math.min(PART_BYTES - pendingBytes, chunk.length - pos);
        pending.push(chunk.subarray(pos, pos + count));
        pendingBytes += count;
        pos += count;
        if (pendingBytes === PART_BYTES) await write();
      }
    }
    if (file.file.truncated) throw uploadError(413, 'Attachment exceeds the upload limit.');
    if (uploadId === undefined) {
      await storage.put(key, Buffer.concat(pending, pendingBytes), type);
    } else {
      if (pendingBytes) await write();
      await storage.finishUpload(key, uploadId, tags, total);
    }
    return total;
  } catch (error) {
    if (uploadId !== undefined) await storage.abortUpload(key, uploadId);
    throw error;
  }
}
