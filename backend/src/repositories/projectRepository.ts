import { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma';
import * as audit from './auditRepository';

const contractDetails = {
  id: true,
  name: true,
  expectations: true,
} satisfies Prisma.ContractSelect;

const contractSelect = {
  ...contractDetails,
  slaPolicy: { select: { responseMinutes: true, resolutionMinutes: true, enabled: true } },
} satisfies Prisma.ContractSelect;

const projectSelect = {
  id: true,
  name: true,
  archived: true,
  contract: { select: contractSelect },
  members: {
    orderBy: { userId: 'asc' },
    select: { user: { select: { id: true, username: true, displayName: true } } },
  },
} satisfies Prisma.ProjectSelect;

export interface ProjectInput {
  name: string;
  contractId: number | null;
  archived: boolean;
  memberIds: number[];
}

export interface ContractInput {
  name: string;
  expectations: string | null;
  sla: { responseMinutes: number; resolutionMinutes: number } | null;
}

export class ProjectValidationError extends Error {}

export const listProjects = () =>
  prisma.project.findMany({ select: projectSelect, orderBy: [{ archived: 'asc' }, { name: 'asc' }] });

export const listContracts = () =>
  prisma.contract.findMany({ select: contractSelect, orderBy: { name: 'asc' } });

export function saveProject(id: number | null, input: ProjectInput, actorSub: string) {
  return prisma.$transaction(async (tx) => {
    if (id !== null) {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
    }
    const before = id === null ? null : await tx.project.findUniqueOrThrow({ where: { id }, select: projectSelect });
    const existingMembers = new Set(before?.members.map(({ user }) => user.id));
    const memberIds = [...new Set(input.memberIds)];
    const addedIds = memberIds.filter((userId) => !existingMembers.has(userId));
    if (addedIds.length) {
      const count = await tx.user.count({
        where: { id: { in: addedIds }, isActive: true, role: { in: ['technician', 'admin'] } },
      });
      if (count !== addedIds.length) throw new ProjectValidationError('Choose active technicians or admins as project members.');
    }

    const fields = { name: input.name, contractId: input.contractId, archived: input.archived };
    const members = { create: memberIds.map((userId) => ({ userId })) };
    const project = id === null
      ? await tx.project.create({ data: { ...fields, members }, select: projectSelect })
      : await tx.project.update({
          where: { id },
          data: { ...fields, members: { deleteMany: {}, ...members } },
          select: projectSelect,
        });
    await audit.record({
      entityType: 'project', entityId: project.id, action: id === null ? 'create' : 'update',
      changedBy: actorSub, oldValue: before, newValue: project,
    }, tx);
    return project;
  });
}

export function saveContract(id: number | null, input: ContractInput, actorSub: string) {
  return prisma.$transaction(async (tx) => {
    if (id !== null) {
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${id} FOR UPDATE`;
    }
    const before = id === null ? null : await tx.contract.findUniqueOrThrow({ where: { id }, select: contractSelect });
    const fields = { name: input.name, expectations: input.expectations };
    const contract = id === null
      ? await tx.contract.create({ data: fields })
      : await tx.contract.update({ where: { id }, data: fields });
    if (input.sla) {
      const policy = { name: contract.name, ...input.sla, enabled: true };
      await tx.slaPolicy.upsert({
        where: { contractId: contract.id },
        create: { contractId: contract.id, ...policy },
        update: policy,
      });
    } else {
      await tx.slaPolicy.updateMany({ where: { contractId: contract.id }, data: { enabled: false } });
    }
    const saved = await tx.contract.findUniqueOrThrow({ where: { id: contract.id }, select: contractSelect });
    await audit.record({
      entityType: 'contract', entityId: contract.id, action: id === null ? 'create' : 'update',
      changedBy: actorSub, oldValue: before, newValue: saved,
    }, tx);
    return saved;
  });
}

export async function inheritProjectContract(tx: Prisma.TransactionClient, projectId: number): Promise<number | null> {
  const [project] = await tx.$queryRaw<Array<{ contractId: number | null; archived: boolean }>>`
    SELECT contract_id AS "contractId", archived FROM projects WHERE id = ${projectId} FOR SHARE
  `;
  if (!project) throw new ProjectValidationError('Project does not exist.');
  if (project.archived) throw new ProjectValidationError('Choose an active project.');
  return project.contractId;
}
