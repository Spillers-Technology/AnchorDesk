import { randomUUID } from 'node:crypto';
import type { UserRole } from '@prisma/client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Invoke } from '../services/auth/mcpRequest';
import type { Operation } from './mcpCatalog';
import { adminOperations } from './mcpAdmin';
import { operations } from './mcpOperations';
import { syncOperations } from './mcpSync';

export const catalog = [...adminOperations, ...operations, ...syncOperations];
export const readable = catalog.filter(op => !op.admin && op.method === 'GET').map(op => op.name);

function result(text: string, isError = false) {
  return { content: [{ type: 'text' as const, text }], ...(isError && { isError: true }) };
}

function pathFor(op: Operation, fields: Record<string, unknown>) {
  return op.path.replace(/:(\w+)/g, (_, key: string) => {
    const value = String(fields[key]);
    delete fields[key];
    if (!value || value === '.' || value === '..' || /[\\/%?#\x00-\x1f]/.test(value)) {
      throw new Error('Invalid path field');
    }
    return encodeURIComponent(value);
  });
}

function binaryBody(op: Operation, fields: Record<string, unknown>) {
  const data = Buffer.from(String(fields.base64), 'base64');
  if (data.toString('base64') !== fields.base64) return null;
  if (op.format === 'part') return { data, type: 'application/octet-stream' };
  if (data.length > 2 * 1024 * 1024) return null;
  const boundary = randomUUID();
  const header = '--' + boundary + '\r\nContent-Disposition: form-data; name="avatar"; filename="avatar.' +
    String(fields.contentType).slice(6) + '"\r\nContent-Type: ' + fields.contentType + '\r\n\r\n';
  return { data: Buffer.concat([Buffer.from(header), data, Buffer.from('\r\n--' + boundary + '--\r\n')]),
    type: 'multipart/form-data; boundary=' + boundary };
}

async function dispatch(op: Operation, args: Record<string, unknown>, invoke: Invoke) {
  const fields = { ...args };
  let url = pathFor(op, fields);
  let payload: object | undefined;
  let contentType: string | undefined;
  if (op.format === 'avatar' || op.format === 'part') {
    const body = binaryBody(op, fields);
    if (!body) return result('Check the base64 encoding and upload size.', true);
    payload = body.data;
    contentType = body.type;
  } else if (op.method === 'GET' || op.format === 'query') {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) query.set(key, String(value));
    }
    if (query.size) url += '?' + query.toString();
  } else if (op.method !== 'DELETE') {
    if (op.method === 'PATCH' && !Object.keys(fields).length) return result('Supply a field to update.', true);
    payload = fields;
  }
  const response = await invoke(op.method, url, payload, contentType);
  const status = response.statusCode;
  if (status < 200 || status >= 300) {
    // No server stacks, raw provider bodies, credential errors or redirects.
    if (status >= 400 && status < 500 && !/password|auth_settings|connection|_settings|mailbox|email/.test(op.name)) {
      try {
        const error = JSON.parse(response.body).error;
        if (typeof error === 'string') return result(status + ' ' + error.slice(0, 500), true);
      } catch { /* non-JSON error */ }
    }
    return result('AnchorDesk rejected ' + op.name + ' (HTTP ' + status + ').', true);
  }
  if (op.format === 'export') {
    const offset = Number(fields.offset ?? 0);
    const bytes = response.rawPayload;
    if (offset > bytes.length) return result('Offset exceeds export size.', true);
    const end = Math.min(offset + Number(fields.length ?? 65536), bytes.length);
    return result(JSON.stringify({ size: bytes.length, offset, nextOffset: end < bytes.length ? end : null,
      base64: bytes.subarray(offset, end).toString('base64') }));
  }
  return result(response.body || '{"ok":true}');
}

export function registerOperations(server: McpServer, role: UserRole, invoke: Invoke) {
  for (const op of catalog) {
    if (op.admin && role !== 'admin') continue;
    if (role === 'readonly' && op.method !== 'GET') continue;
    const readOnlyHint = op.method === 'GET' || op.name === 'preview_automation' || op.name === 'preview_sync';
    server.registerTool(op.name, {
      description: (op.admin ? 'Admin only. ' : '') + op.description,
      inputSchema: z.strictObject(op.shape),
      annotations: { readOnlyHint, destructiveHint: !readOnlyHint, idempotentHint: readOnlyHint },
    }, async args => {
      try {
        return await dispatch(op, args, invoke);
      } catch {
        return result('Could not complete ' + op.name + '. Check inputs and the current session.', true);
      }
    });
  }
}
