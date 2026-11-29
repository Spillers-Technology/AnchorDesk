import { getStorage } from './settingsService';

export const PART_BYTES = 8 * 1024 * 1024;
export const uploadError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

export async function uploadPolicy() {
  const maxMiB = (await getStorage()).maxAttachmentMiB ?? 25;
  return { maxFileBytes: maxMiB * 1024 * 1024, partBytes: PART_BYTES };
}

export async function enforceUploadLimit(size: number, limit?: number) {
  const maxFileBytes = limit ?? (await uploadPolicy()).maxFileBytes;
  if (size > maxFileBytes) throw uploadError(413, 'File exceeds the configured ' + (maxFileBytes / 1048576) + ' MiB attachment limit.');
}
