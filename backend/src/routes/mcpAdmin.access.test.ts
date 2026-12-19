import Fastify from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { registerAuthHook } from '../middleware/auth';
import * as tokens from '../services/auth/apiTokens';
import * as projects from '../repositories/projectRepository';
import { mcpRoutes } from './mcp';
import { attachmentRoutes } from './attachments';
import { Readable } from 'node:stream';
import { projectRoutes } from './projects';

jest.mock('openid-client', () => ({}));

jest.mock('../services/auth/apiTokens', () => ({
  ...jest.requireActual('../services/auth/apiTokens'),
  isPatFormat: (token: string) => token === 'test-admin-token',
  resolve: jest.fn(),
}));
jest.mock('../repositories/projectRepository', () => ({
  ...jest.requireActual('../repositories/projectRepository'),
  saveContract: jest.fn(),
}));

jest.mock('../repositories/attachmentRepository', () => ({
  getById: async () => ({ size: 7, storageBackend: 'local', storageKey: 'sample' }),
}));
jest.mock('../services/storage', () => ({
  storageForBackend: async () => ({ get: async () => Readable.from([Buffer.from('abc'), Buffer.from('defg')]) }),
}));

const resolveToken = jest.mocked(tokens.resolve);
const saveContract = jest.mocked(projects.saveContract);

afterEach(() => {
  resolveToken.mockReset();
  saveContract.mockReset();
  jest.restoreAllMocks();
});

it.each(['SSE', 'HTTP'])('reuses REST validation and audit attribution through authenticated %s', async protocol => {
  const app = Fastify({ forceCloseConnections: true });
  const admin = {
    id: 7, username: 'alice', displayName: 'Alice', email: null, role: 'admin',
    authProvider: 'local', themePref: null, kanbanColumns: null,
  };
  resolveToken.mockResolvedValue(admin as Awaited<ReturnType<typeof tokens.resolve>>);
  saveContract.mockResolvedValue({ id: 3, name: 'Pilot', expectations: null, slaPolicy: null });
  await registerAuthHook(app);
  await app.register(projectRoutes);
  await app.register(attachmentRoutes);
  await app.register(mcpRoutes);
  const base = await app.listen({ host: '127.0.0.1', port: 0 });
  const headers = { Authorization: 'Bearer test-admin-token' };
  const client = new Client({ name: 'admin-route-test', version: '1.0.0' });
  const transport = protocol === 'HTTP'
    ? new StreamableHTTPClientTransport(new URL('/mcp/http', base), { requestInit: { headers } })
    : new SSEClientTransport(new URL('/mcp/sse', base), {
    requestInit: { headers },
    eventSourceInit: {
      fetch: (input, init) => {
        const authHeaders = new Headers(init?.headers);
        authHeaders.set('Authorization', headers.Authorization);
        return fetch(input, { ...init, headers: authHeaders });
      },
    },
  });
  try {
    await client.connect(transport);
    const invalid = await client.callTool({
      name: 'create_contract',
      arguments: { name: 'Pilot', sla: { responseMinutes: 10, resolutionMinutes: 5 } },
    });
    expect(invalid.isError).toBe(true);
    expect(saveContract).not.toHaveBeenCalled();

    const created = await client.callTool({ name: 'create_contract', arguments: { name: 'Pilot' } });
    expect(created.isError).toBeUndefined();
    expect(saveContract).toHaveBeenLastCalledWith(null, { name: 'Pilot', expectations: null, sla: null }, 'alice (mcp)');

    const rest = await app.inject({ method: 'POST', url: '/contracts', headers, payload: { name: 'Pilot' } });
    expect(rest.statusCode).toBe(201);
    expect(saveContract).toHaveBeenLastCalledWith(null, { name: 'Pilot', expectations: null, sla: null }, 'alice (api)');
    const page = await client.callTool({ name: 'download_attachment', arguments: { id: 6, offset: 2, length: 3 } });
    expect(page.content).toEqual([{ type: 'text', text: JSON.stringify({ size: 7, offset: 2, nextOffset: 5, base64: 'Y2Rl' }) }]);

    // Each JSON-RPC request and its internal REST invocation authenticate.
    // A different account or role on the second resolution must not get through.
    for (const changed of [{ ...admin, id: 8 }, { ...admin, role: 'technician' }, null]) {
      resolveToken.mockResolvedValueOnce(admin as Awaited<ReturnType<typeof tokens.resolve>>)
        .mockResolvedValueOnce(changed as Awaited<ReturnType<typeof tokens.resolve>>);
      const denied = await client.callTool({ name: 'create_contract', arguments: { name: 'Another' } });
      expect(denied.isError).toBe(true);
    }
    expect(saveContract).toHaveBeenCalledTimes(2);
    expect(resolveToken).toHaveBeenCalledWith('test-admin-token');
  } finally {
    await client.close();
    await app.close();
  }
});

it('advertises the correct OAuth resource and checks the origin and method for HTTP', async () => {
  const app = Fastify();
  await registerAuthHook(app);
  await app.register(mcpRoutes);
  try {
    const url = '/mcp/http';
    const challenge = await app.inject({ method: 'POST', url });
    expect(challenge.statusCode).toBe(401);
    const metadata = '/.well-known/oauth-protected-resource/mcp/http';
    expect(challenge.headers['www-authenticate']).toContain(metadata);
    const discovery = await app.inject({ method: 'GET', url: metadata });
    expect(discovery.statusCode).toBe(200);
    expect(new URL(discovery.json().resource).pathname).toBe(url);
    resolveToken.mockResolvedValue({ id: 8, username: 'reader', role: 'readonly' } as Awaited<ReturnType<typeof tokens.resolve>>);
    const headers = { authorization: 'Bearer test-admin-token' };
    const get = await app.inject({ method: 'GET', url, headers });
    expect(get.statusCode).toBe(405);
    expect(get.headers.allow).toBe('POST');
    const missing = await app.inject({
      method: 'POST', url: '/mcp/messages?sessionId=missing', headers,
      payload: { method: 'tools/call', params: { name: 'add_note' } },
    });
    expect(missing.statusCode).toBe(404);
    const legacy = await app.inject({ url: '/.well-known/oauth-protected-resource/mcp/sse' });
    expect(new URL(legacy.json().resource).pathname).toBe('/mcp/sse');
    const foreign = await app.inject({ method: 'POST', url, headers: { ...headers, origin: 'https://foreign.invalid' }, payload: {} });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json().error).toBe('Invalid MCP origin');
    resolveToken.mockResolvedValue({ id: 7, username: 'alice', role: 'admin' } as Awaited<ReturnType<typeof tokens.resolve>>);
    const end = await app.inject({ method: 'DELETE', url, headers });
    expect(end.statusCode).toBe(405);
    expect(end.headers.allow).toBe('POST');
    const close = jest.spyOn(McpServer.prototype, 'close');
    jest.spyOn(McpServer.prototype, 'connect').mockRejectedValueOnce(new Error('Setup failed'));
    const failed = await app.inject({ method: 'POST', url, headers, payload: {} });
    expect(failed.statusCode).toBe(500);
    expect(close).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
  }
});
