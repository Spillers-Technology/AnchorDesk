import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { prisma } from '../src/db/prisma';
import { ensureRuntimeDependencies } from '../src/db/pgExtras';
import { registerAuthHook } from '../src/middleware/auth';
import { registerRoutes } from '../src/registerRoutes';
import * as tokens from '../src/services/auth/apiTokens';

jest.mock('openid-client', () => ({}));
if (process.env.ANCHORDESK_POSTGRES_INTEGRATION !== '1') {
  throw new Error('Run with npm run test:postgres against an isolated schema.');
}

it('drives a project from admin setup through ticket, private note and saved view over SSE', async () => {
  const app = Fastify({ forceCloseConnections: true });
  const client = new Client({ name: 'mcp-postgres', version: '1' });
  try {
    await ensureRuntimeDependencies();
    const user = await prisma.user.create({ data: { username: 'mcp-admin-fixture', email: 'admin@example.test', role: 'admin' } });
    const { secret } = await tokens.create(user.id, 'integration', 'fixture');
    await app.register(rateLimit, { global: false });
    await app.register(websocket);
    await registerAuthHook(app);
    registerRoutes(app);
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    const authorization = 'Bearer ' + secret;
    await client.connect(new SSEClientTransport(new URL('/mcp/sse', base), {
      requestInit: { headers: { authorization } },
      eventSourceInit: { fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set('authorization', authorization);
        return fetch(input, { ...init, headers });
      } },
    }));
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      const content = result.content as { text: string }[];
      if (result.isError) throw new Error(name + ' failed: ' + content[0].text);
      return JSON.parse(content[0].text);
    }
    const preview = await call('send_welcome_email', {
      id: user.id, mode: 'preview', expectedEmail: user.email, subject: 'Welcome', message: 'See you at nine.',
    });
    expect(preview.html).toContain('See you at nine.');
    const mailbox = await call('create_mailbox', {
      name: 'MCP inbox', host: 'imap.example.test', username: 'test', password: 'fixture-secret', enabled: false,
    });
    expect(mailbox.hasPassword).toBe(true);
    expect(JSON.stringify(mailbox)).not.toContain('fixture-secret');
    expect(JSON.stringify(await call('list_mailboxes'))).not.toContain('fixture-secret');
    await call('delete_mailbox', { id: mailbox.id });
    const contract = await call('create_contract', { name: 'MCP pilot', sla: { responseMinutes: 30, resolutionMinutes: 60 } });
    const project = await call('create_project', { name: 'MCP project', memberIds: [user.id], contractId: contract.id });
    const team = await call('create_team', { name: 'MCP triage' });
    await call('add_team_member', { teamId: team.id, userId: user.id });
    const ticket = await call('create_ticket', { title: 'Check queue', projectId: project.id, teamId: team.id, assigneeId: user.id });
    expect(ticket).toMatchObject({ contractId: contract.id, projectId: project.id, assigneeId: user.id });
    // Exercise the same database over both transports, with independent identities.
    const http = new Client({ name: 'mcp-http', version: '1' });
    const reader = new Client({ name: 'mcp-reader', version: '1' });
    const url = new URL('/mcp/http', base);
    const auditor = await prisma.user.create({ data: {
      username: 'mcp-read-fixture', email: 'reader@example.test', role: 'readonly',
    } });
    const readToken = await tokens.create(auditor.id, 'integration', 'fixture');
    const readHeaders = { authorization: 'Bearer ' + readToken.secret };
    try {
      await http.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization } } }));
      await reader.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: readHeaders } }));
      expect((await reader.listTools()).tools.map(t => t.name)).toContain('list_tickets');
      const list = await reader.callTool({ name: 'list_tickets', arguments: { projectId: project.id } });
      expect(list.isError).not.toBe(true);
      expect(JSON.stringify(list.content)).toContain('Check queue');
      const denied = await fetch(url, {
        method: 'POST', headers: { ...readHeaders, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 17, method: 'tools/call', params: {
          name: 'add_note', arguments: { ticketId: ticket.id, content: 'Forbidden' },
        } }),
      });
      expect(denied.status).toBe(403);
      const made = await http.callTool({ name: 'add_note', arguments: { ticketId: ticket.id, content: 'HTTP note' } });
      expect(made.isError).not.toBe(true);
      expect(JSON.parse((made.content as { text: string }[])[0].text)).toMatchObject({ authorId: user.id });
    } finally {
      await Promise.all([http.close(), reader.close()]);
    }
    const note = await call('add_note', { ticketId: ticket.id, content: 'Staff only' });
    expect(note).toMatchObject({ visibility: 'internal', authorId: user.id });
    const view = await call('create_saved_view', { name: 'MCP view', filters: { projectId: project.id }, shared: true });
    const result = await call('list_tickets', view.filters);
    expect(result.items.map((row: { id: number }) => row.id)).toContain(ticket.id);
    expect(await call('list_audit_events', { entityType: 'ticket' })).toContainEqual(
      expect.objectContaining({ entityId: ticket.id, changedBy: 'mcp-admin-fixture (mcp)' }));
    await call('delete_saved_view', { id: view.id });
    await call('delete_ticket', { id: ticket.id });
  } finally {
    await client.close();
    await app.close();
    await prisma.$disconnect();
  }
}, 30000);
