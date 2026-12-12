import { timingSafeEqual } from 'node:crypto';
import fastify from 'fastify';
import { deployerConfig } from './deployerConfig.js';
import { deployWorkspace, installWorkspaceCredentials } from './provisioning.js';

const app = fastify({ logger: false, disableRequestLogging: true, bodyLimit: 16 * 1024 });
const expectedToken = Buffer.from(deployerConfig.apiToken);
function authorized(header: string | undefined): boolean {
  if (!header?.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  return supplied.length === expectedToken.length && timingSafeEqual(supplied, expectedToken);
}
function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function objectWithExactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && Object.keys(value).every((key) => keys.includes(key));
}

app.get('/healthz', async () => ({ ok: true }));
app.put<{ Params: { workspaceId: string } }>('/internal/v1/workspaces/:workspaceId', async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
  if (!isUuid(request.params.workspaceId) || !deployerConfig.slots.includes(request.params.workspaceId)) return reply.code(400).send({ error: 'invalid_workspace_id' });
  const body = request.body as unknown;
  if (!objectWithExactKeys(body, ['name', 'owner']) || typeof body.name !== 'string' ||
      !objectWithExactKeys(body.owner, ['issuer', 'subject']) || typeof body.owner.issuer !== 'string' || typeof body.owner.subject !== 'string') {
    return reply.code(400).send({ error: 'invalid_request' });
  }
  try {
    return await deployWorkspace(request.params.workspaceId, body.name, body.owner as { issuer: string; subject: string });
  } catch (error) {
    const type = error instanceof Error ? error.message : 'provisioning_failed';
    const code = type.endsWith('_invalid') ? 400 : 503;
    console.error(JSON.stringify({ event: 'tenant_deploy_failed', workspace_id: request.params.workspaceId, reason: /^[a-z0-9_:-]{1,80}$/i.test(type) ? type : 'provisioning_failed' }));
    return reply.code(code).send({ error: code === 400 ? 'invalid_request' : 'provisioning_unavailable' });
  }
});

app.put<{ Params: { workspaceId: string } }>('/internal/v1/workspaces/:workspaceId/credentials', async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: 'unauthorized' });
  if (!isUuid(request.params.workspaceId) || !deployerConfig.slots.includes(request.params.workspaceId)) return reply.code(400).send({ error: 'invalid_workspace_id' });
  const body = request.body as unknown;
  if (!objectWithExactKeys(body, ['flyw8t_handoff_token', 'hosted_support_grant_read_token']) ||
      typeof body.flyw8t_handoff_token !== 'string' || typeof body.hosted_support_grant_read_token !== 'string') {
    return reply.code(400).send({ error: 'invalid_request' });
  }
  try {
    await installWorkspaceCredentials(request.params.workspaceId, body.flyw8t_handoff_token, body.hosted_support_grant_read_token);
    return { workspace_id: request.params.workspaceId, installed: true };
  } catch (error) {
    const type = error instanceof Error ? error.message : 'credential_install_failed';
    console.error(JSON.stringify({ event: 'tenant_credentials_failed', workspace_id: request.params.workspaceId, reason: /^[a-z0-9_:-]{1,80}$/i.test(type) ? type : 'credential_install_failed' }));
    return reply.code(type.endsWith('_invalid') ? 400 : 503).send({ error: type.endsWith('_invalid') ? 'invalid_request' : 'credential_install_unavailable' });
  }
});

async function main() {
  await app.listen({ host: deployerConfig.bind, port: deployerConfig.port });
}
main().catch((error) => {
  console.error(JSON.stringify({ event: 'deployer_start_failed', type: error instanceof Error ? error.name : 'Error' }));
  process.exitCode = 1;
});
