import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

export type OwnerIdentity = { issuer: string; subject: string };
export type WorkspaceSummary = { id: string; name: string; status: string };
export class RegistrationClosedError extends Error {}
export class RegistrationFullError extends Error {}

export async function createWorkspaceForOwner(
  prisma: PrismaClient,
  owner: OwnerIdentity,
  name: string,
  admission: { open: boolean; maximum: number },
): Promise<WorkspaceSummary> {
  return prisma.$transaction(async (tx) => {
    // A concurrent retry must see the winner even if it claimed the final slot.
    // Return an integer instead of asking Prisma to decode PostgreSQL void.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('freelancer-workspace-admission'))`;
    const existing = await tx.hostedWorkspace.findUnique({
      where: { ownerIssuer_ownerSubject: { ownerIssuer: owner.issuer, ownerSubject: owner.subject } },
      select: { id: true, name: true, status: true },
    });
    if (existing) return existing;
    if (!admission.open || !Number.isSafeInteger(admission.maximum) || admission.maximum <= 0) {
      throw new RegistrationClosedError();
    }
    if (await tx.hostedWorkspace.count() >= admission.maximum) throw new RegistrationFullError();
    const id = randomUUID();
    const created = await tx.hostedWorkspace.create({
      data: { id, name: name.trim(), ownerIssuer: owner.issuer, ownerSubject: owner.subject },
      select: { id: true, name: true, status: true },
    });
    await tx.provisioningOutbox.create({ data: { workspaceId: id }, select: { id: true } });
    return created;
  }, { isolationLevel: 'ReadCommitted' });
}
