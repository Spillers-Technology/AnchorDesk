import { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { NetVizProvider } from '../providers/NetVizProvider';
import { upsertExternal } from '../repositories/deviceRepository';

const id = z.string().min(1).max(64);
const inventorySchema = z.object({
  companies: z.array(z.object({ id, name: z.string().trim().min(1).max(150) })),
  probes: z.array(z.object({
    id,
    name: z.string().min(1).max(150),
    site: z.string().min(1).max(120),
    companyId: id.nullable(),
    cidr: z.string().max(100),
    version: z.string().max(50),
    status: z.string(),
    lastSeenAt: z.iso.datetime({ offset: true }).nullable(),
  })),
  devices: z.array(z.object({
    id: z.string().min(1).max(255),
    probeId: id,
    companyId: id.nullable(),
    companyOverride: z.boolean(),
    observation: z.record(z.string(), z.unknown()),
  })),
});

type NetvizCompany = z.infer<typeof inventorySchema>['companies'][number];
type SyncResult = { completedAt: string; probes: number; devices: number; errors: string[] };
let running: Promise<SyncResult> | null = null;
let lastRun: SyncResult | null = null;

const deviceSignatures = new Map<string, string>();
const staleAfterMs = 5 * 60_000;

function settings() {
  const key = process.env.NETVIZ_INVENTORY_KEY?.trim();
  const rawUrl = process.env.NETVIZ_URL?.trim();
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? { origin: url.origin, key } : null;
  } catch {
    return null;
  }
}

export function netvizStatus() {
  const connection = settings();
  return { configured: !!connection?.key, consoleUrl: connection?.origin ?? null, lastRun };
}

async function mirrorCompany(remote: NetvizCompany) {
  return prisma.$transaction(async (tx) => {
    const matches = await tx.company.findMany({
      where: { OR: [{ netvizId: remote.id }, { name: { equals: remote.name, mode: 'insensitive' } }] },
      select: { id: true, name: true, netvizId: true },
    });
    const linked = matches.find((match) => match.netvizId === remote.id);
    if (linked) return linked;
    if (matches.length > 1 || matches.some((match) => match.netvizId !== null)) {
      throw new Error('Company name matches conflicting AnchorDesk records.');
    }
    if (matches[0]) {
      const { count } = await tx.company.updateMany({
        where: { id: matches[0].id, netvizId: null },
        data: { netvizId: remote.id },
      });
      if (count !== 1) throw new Error('Company mapping changed during sync.');
      return matches[0];
    }
    return tx.company.create({ data: { name: remote.name, netvizId: remote.id }, select: { id: true, name: true } });
  });
}

async function pull(actorSub: string): Promise<SyncResult> {
  const result: SyncResult = { completedAt: '', probes: 0, devices: 0, errors: [] };
  const report = (message: string) => { if (result.errors.length < 30) result.errors.push(message); };
  try {
    const connection = settings();
    if (!connection?.key) throw new Error('NetViz inventory sync is not configured.');
    const response = await fetch(new URL('/api/v1/inventory', connection.origin), {
      headers: { Authorization: `Bearer ${connection.key}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`NetViz inventory returned HTTP ${response.status}.`);
    const parsed = inventorySchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('NetViz returned an invalid inventory snapshot.');
    const inventory = parsed.data;
    const companies = new Map<string, { id: number; name: string }>();
    for (const company of inventory.companies) {
      try {
        companies.set(company.id, await mirrorCompany(company));
      } catch (error) {
        report(`Company ${company.name}: ${(error as Error).message}`);
      }
    }
    const resolveCompany = (remoteId: string | null) => {
      if (remoteId === null) return null;
      const company = companies.get(remoteId);
      if (!company) throw new Error('NetViz company was not mapped.');
      return company;
    };

    const probes = new Map<string, number>();
    for (const remote of inventory.probes) {
      try {
        const company = resolveCompany(remote.companyId);
        const lastSeenAt = remote.lastSeenAt ? new Date(remote.lastSeenAt) : null;
        const online = lastSeenAt && Date.now() - lastSeenAt.getTime() <= staleAfterMs && remote.status === 'online';
        const data = {
          name: remote.name,
          site: remote.site,
          companyId: company?.id ?? null,
          companyName: company?.name.slice(0, 150) ?? null,
          cidr: remote.cidr || null,
          version: remote.version || null,
          status: online ? 'online' as const : 'offline' as const,
          lastSeenAt,
        };
        const row = await prisma.probe.upsert({
          where: { netvizId: remote.id },
          create: { ...data, netvizId: remote.id },
          update: data,
          select: { id: true },
        });
        probes.set(remote.id, row.id);
        result.probes++;
      } catch (error) {
        report(`Probe ${remote.name}: ${(error as Error).message}`);
      }
    }

    const provider = new NetVizProvider();
    const seen = new Set<string>();
    for (const remote of inventory.devices) {
      try {
        const company = resolveCompany(remote.companyId);
        const probeId = probes.get(remote.probeId);
        if (!probeId) throw new Error('NetViz probe was not mapped.');
        seen.add(remote.id);
        const signature = JSON.stringify([probeId, company, remote]);
        if (deviceSignatures.get(remote.id) !== signature) {
          const observation = provider.normalize(remote.observation);
          await upsertExternal(remote.id, provider.name, {
            ...observation,
            source: 'netviz',
            probeId,
            companyId: company?.id,
            companyName: company?.name.slice(0, 150),
          }, actorSub, { netvizCompanyOverride: remote.companyOverride });
          deviceSignatures.set(remote.id, signature);
        }
        result.devices++;
      } catch (error) {
        report(`Device ${remote.id}: ${(error as Error).message}`);
      }
    }
    for (const key of deviceSignatures.keys()) {
      if (!seen.has(key)) deviceSignatures.delete(key);
    }
  } catch (error) {
    report((error as Error).message);
  }
  result.completedAt = new Date().toISOString();
  lastRun = result;
  return result;
}

export function syncNetViz(actorSub: string): Promise<SyncResult> {
  running ??= pull(actorSub).finally(() => { running = null; });
  return running;
}

export function startNetVizSync(log: FastifyBaseLogger) {
  if (!netvizStatus().configured) return;
  const tick = () => {
    void syncNetViz('system:netviz').then((result) => {
      if (result.errors.length) log.warn({ errors: result.errors }, 'NetViz inventory sync had issues');
    });
  };
  tick();
  setInterval(tick, 60_000).unref();
}
