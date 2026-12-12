import { randomUUID } from 'node:crypto';
import { PrismaClient, Prisma } from '@prisma/client';

export type OwnerIdentity = { issuer: string; subject: string };
export type WorkspaceSummary = { id: string; name: string; status: string };
export class RegistrationClosedError extends Error {}
export class RegistrationFullError extends Error {}

async function countHostedWorkspaces(client: Prisma.TransactionClient | PrismaClient): Promise<number> {
  const rows = await client.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(id) AS count FROM hosted_workspaces`;
  return Number(rows[0]?.count ?? 0n);
}

export async function createWorkspaceForOwner(
  prisma: PrismaClient,
  owner: OwnerIdentity,
  name: string,
  admission: { open: boolean; maximum: number },
): Promise<WorkspaceSummary> {
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.hostedWorkspace.findUnique({
        where: { ownerIssuer_ownerSubject: owner }, select: { id: true, name: true, status: true },
      });
      if (existing) return existing;
      if (!admission.open || admission.maximum === 0) throw new RegistrationClosedError();
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('freelancer-workspace-admission'))`;
      const afterLock = await tx.hostedWorkspace.findUnique({
        where: { ownerIssuer_ownerSubject: owner }, select: { id: true, name: true, status: true },
      });
      if (afterLock) return afterLock;
      if (await countHostedWorkspaces(tx) >= admission.maximum) throw new RegistrationFullError();
      const id = randomUUID();
      const created = await tx.hostedWorkspace.create({
        data: { id, name: name.trim(), ownerIssuer: owner.issuer, ownerSubject: owner.subject },
        select: { id: true, name: true, status: true },
      });
      await tx.provisioningOutbox.create({ data: { workspaceId: id }, select: { id: true } });
      return created;
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    if (error instanceof RegistrationClosedError || error instanceof RegistrationFullError) throw error;
    const existing = await prisma.hostedWorkspace.findUnique({
      where: { ownerIssuer_ownerSubject: owner }, select: { id: true, name: true, status: true },
    });
    if (existing) return existing;
    if (await countHostedWorkspaces(prisma) >= admission.maximum) throw new RegistrationFullError();
    throw error;
  }
}
