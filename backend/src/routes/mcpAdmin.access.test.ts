import Fastify from 'fastify';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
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

it('reuses real REST validation and records MCP audit attribution through authenticated SSE', async () => {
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
  const transport = new SSEClientTransport(new URL('/mcp/sse', base), {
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
