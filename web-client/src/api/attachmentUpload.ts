interface Options {
  root: string;
  ticketId: number;
  files: File[];
  headers?: Record<string, string>;
  onProgress?: (label: string) => void;
}

class UploadHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Only idempotent part writes and completion are retried after a lost response. */
export async function uploadTicketFiles<T>({ root, ticketId, files, headers, onProgress }: Options): Promise<T[]> {
  async function send(path: string, init: RequestInit = {}, retry = false): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(root + path, { ...init, credentials: "same-origin", headers: { ...headers, ...init.headers } });
        if (response.ok) return response;
        const details = await response.json().catch(() => ({}));
        throw new UploadHttpError(response.status, details.message || details.error || "Upload request failed (HTTP " + response.status + ").");
      } catch (err) {
        if (!retry || attempt === 2 || (err instanceof UploadHttpError && err.status < 500)) throw err;
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
  }
  if (!files.length) return [];
  const { maxFileBytes, partBytes } = await (await send("/attachment-upload-policy")).json();
  if (!Number.isSafeInteger(partBytes) || partBytes <= 0 || !Number.isSafeInteger(maxFileBytes) || maxFileBytes < 1) {
    throw new Error("Could not read the ticket file size limit.");
  }
  for (const file of files) {
    if (file.size > maxFileBytes) {
      throw new Error(file.name + " is too large. The limit is " + (maxFileBytes / 1048576) + " MiB per file.");
    }
  }
  const base = "/tickets/" + ticketId;
  const results: T[] = [];
  for (const file of files) {
    try {
      onProgress?.(file.name + " · 0%");
      if (file.size <= partBytes) {
        const form = new FormData();
        form.append("file", file, file.name);
        results.push(...await (await send(base + "/attachments", { method: "POST", body: form })).json());
        continue;
      }
      const session = await (await send(base + "/uploads", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size }),
      })).json();
      const path = base + "/uploads/" + session.id;
      for (let start = 0; start < file.size; start += partBytes) {
        const end = Math.min(start + partBytes, file.size);
        await send(path + "/" + (1 + start / partBytes), {
          method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(start, end),
        }, true);
        onProgress?.(file.name + " · " + Math.floor(end * 100 / file.size) + "%");
      }
      results.push(await (await send(path + "/complete", { method: "POST" }, true)).json());
    } catch (err) {
      const prefix = results.length ? results.length + " file(s) already uploaded. " : "";
      throw new Error(prefix + file.name + ": " + (err instanceof Error ? err.message : "Upload failed."));
    }
  }
  return results;
}
