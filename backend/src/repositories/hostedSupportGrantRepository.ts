import { Prisma } from '@prisma/client';
import { config } from '../config/config';
import { prisma } from '../db/prisma';

// Call only inside the hosted staff transaction and its workspace lock. The
// ordered cursor is safe because another transaction cannot publish before
// this one commits, even if a later transaction uses a higher sequence value.
export async function projectHostedSupportGrant(db: Prisma.TransactionClient, subject: string, enabled: boolean) {
  await db.$executeRaw`
    INSERT INTO hosted_support_grants (issuer, subject, enabled)
    VALUES (${config.hostedOwnerIssuer}, ${subject}, ${enabled})
    ON CONFLICT (issuer, subject) DO UPDATE
    SET enabled = EXCLUDED.enabled, revision = EXCLUDED.revision
  `;
}

export async function seedHostedSupportGrants(db: Prisma.TransactionClient) {
  const issuer = config.hostedOwnerIssuer;
  await db.$executeRaw`
    INSERT INTO hosted_support_grants (issuer, subject, enabled)
    SELECT ${issuer}, u.subject, u.is_active AND u.attended_screen_view AND u.role IN ('technician', 'workspace_owner')
    FROM users u
    WHERE u.auth_provider = 'oidc' AND u.subject IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM hosted_support_grants g WHERE g.issuer = ${issuer} AND g.subject = u.subject
      )
    ON CONFLICT (issuer, subject) DO NOTHING
  `;
}

export function listHostedSupportGrants(after: bigint, limit: number) {
  return prisma.hostedSupportGrant.findMany({
    where: { revision: { gt: after } },
    orderBy: { revision: 'asc' },
    take: limit,
  });
}
