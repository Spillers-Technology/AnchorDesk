import { ProbeStatus } from '@prisma/client';
import { prisma } from '../db/prisma';

/** Public-safe projection — never leak apiKey in list responses. */
const safeSelect = {
  id: true,
  netvizId: true,
  site: true,
  name: true,
  kind: true,
  companyName: true,
  companyId: true,
  cidr: true,
  version: true,
  status: true,
  lastSeenAt: true,
  createdAt: true,
} as const;

export async function list() {
  return prisma.probe.findMany({ orderBy: { name: 'asc' }, select: safeSelect });
}

export async function getById(id: number) {
  return prisma.probe.findUnique({ where: { id }, select: safeSelect });
}

export async function findByApiKey(apiKey: string) {
  return prisma.probe.findUnique({ where: { apiKey } });
}

/** Heartbeat from a probe — updates status/version/lastSeenAt. No audit (high-volume). */
export async function heartbeat(id: number, data: { status?: ProbeStatus; version?: string; cidr?: string }) {
  return prisma.probe.update({
    where: { id },
    data: {
      status: data.status ?? 'online',
      version: data.version,
      cidr: data.cidr,
      lastSeenAt: new Date(),
    },
    select: safeSelect,
  });
}
