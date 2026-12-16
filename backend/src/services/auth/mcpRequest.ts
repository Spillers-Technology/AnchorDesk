import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { UserRole } from '@prisma/client';

/** Only the authenticated POST can supply credentials. Never accept routing,
 * identity or headers as tool arguments, or retain a token on the SSE session. */
type Message = {
  id: number;
  role: UserRole;
  authorization?: string;
  cookie?: string;
};
const message = new AsyncLocalStorage<Message>();
export function withMcpMessage<T>(req: FastifyRequest, run: () => T): T {
  const { authorization, cookie } = req.headers;
  return message.run({ id: req.user.id, role: req.user.role, authorization, cookie }, run);
}

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Invoke = (method: Method, url: string, payload?: object, contentType?: string) =>
  Promise<{ statusCode: number; body: string; rawPayload: Buffer }>;

/** This context only labels an already authenticated request. It cannot grant
 * access or bypass the regular onRequest hook or per-route preHandlers. */
export const mcpCaller = new AsyncLocalStorage<Pick<Message, 'id' | 'role'>>();

export function mcpInvoker(app: FastifyInstance, id: number, role: UserRole): Invoke {
  return async (method, url, payload, contentType) => {
    const current = message.getStore();
    if (!current || current.id !== id || current.role !== role) throw new Error('Reconnect to AnchorDesk');
    const { authorization, cookie } = current;
    const headers = {
      ...(authorization && { authorization }),
      ...(cookie && { cookie }),
      ...(contentType && { 'content-type': contentType }),
    };
    return mcpCaller.run({ id, role }, async () => app.inject({ method, url, headers, payload }));
  };
}
