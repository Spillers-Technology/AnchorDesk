import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { config, hostedOidcEnabled } from '../config/config';
import { HOSTED_SUPPORT_GRANT_FEED_PATH } from '../middleware/publicPaths';
import { listHostedSupportGrants } from '../repositories/hostedSupportGrantRepository';

const MAX_CURSOR = 9223372036854775807n;
const TOKEN = /^adkgr_[A-Za-z0-9_-]{32,}$/;
const digest = (value: string) => createHash('sha256').update(value).digest();

export async function hostedSupportGrantFeedRoutes(server: FastifyInstance) {
  const secret = config.hostedSupportGrantReadToken;
  if (!secret) return;
  if (!TOKEN.test(secret)) throw new Error('Invalid hosted grant-feed credential');
  const expected = digest('Bearer ' + secret);

  server.get<{ Querystring: { after?: string; limit?: string } }>(
    HOSTED_SUPPORT_GRANT_FEED_PATH,
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req, reply) => {
      reply.header('cache-control', 'no-store');
      if (!hostedOidcEnabled()) return reply.status(404).send();
      if (!timingSafeEqual(expected, digest(req.headers.authorization ?? ''))) {
        return reply.status(401).send({ error: 'Grant feed credential required' });
      }

      const after = req.query.after ?? '0';
      const size = req.query.limit ?? '100';
      if (typeof after !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(after) ||
          BigInt(after) > MAX_CURSOR || typeof size !== 'string' || !/^(?:100|[1-9][0-9]?)$/.test(size)) {
        return reply.status(400).send({ error: 'Invalid grant feed cursor or page size' });
      }
      const limit = Number(size);
      const grants = await listHostedSupportGrants(BigInt(after), limit + 1);
      const items = grants.slice(0, limit).map((item) => ({ ...item, revision: item.revision.toString() }));
      return {
        workspace_id: config.hostedWorkspaceId,
        items,
        next_cursor: items.at(-1)?.revision ?? after,
        has_more: grants.length > limit,
      };
    },
  );
}
