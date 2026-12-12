// src/routes/ping.ts
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { config, hostedOidcEnabled } from '../config/config';

export async function pingRoutes(server: FastifyInstance) {
  server.get('/ping', async (request: FastifyRequest, reply: FastifyReply) => {
    return 'pong\n';
  });
  if (config.hostedWorkspaceId) {
    server.get('/ping/hosted-workspace', async () => ({ hostedWorkspace: true }));
  }
  if (hostedOidcEnabled()) {
    server.get('/ping/hosted-oidc', async () => ({ hostedWorkspace: true, staffOidc: true }));
  }
}
