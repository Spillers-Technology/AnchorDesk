import { PrismaClient } from '@prisma/client';

export type OwnerIdentity = { issuer: string; subject: string };
export type WorkspaceSummary = { id: string; name: string; status: string };
export class RegistrationClosedError extends Error {}
export class RegistrationFullError extends Error {}

export async function createWorkspaceForOwner(
  prisma: PrismaClient,
  owner: OwnerIdentity,
  name: string,
  admission: { open: boolean; maximum: number; invitation: string; slots: string[] },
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
    if (!admission.open || !/^[a-f0-9]{64}$/.test(admission.invitation) || !Number.isSafeInteger(admission.maximum) || admission.maximum <= 0) {
      throw new RegistrationClosedError();
    }
    if (await tx.hostedWorkspace.count() >= admission.maximum) throw new RegistrationFullError();
    const allocated = await tx.hostedWorkspace.findMany({ where: { id: { in: admission.slots } }, select: { id: true } });
    const taken = new Set(allocated.map(row => row.id));
    const id = admission.slots.find(candidate => !taken.has(candidate));
    if (!id) throw new RegistrationFullError();
    // Prisma create() supplies defaulted fields such as status. Only the
    // database and worker may set those columns, so insert the exact inputs.
    const [created] = await tx.$queryRaw<WorkspaceSummary[]>`
      INSERT INTO hosted_workspaces (id, name, owner_issuer, owner_subject, invitation_digest)
      VALUES (${id}::uuid, ${name.trim()}, ${owner.issuer}, ${owner.subject}, ${admission.invitation})
      ON CONFLICT DO NOTHING
      RETURNING id, name, status`;
    if (!created) throw new RegistrationClosedError();
    await tx.$executeRaw`INSERT INTO provisioning_outbox (workspace_id) VALUES (${id}::uuid)`;
    return created;
  }, { isolationLevel: 'ReadCommitted' });
}
