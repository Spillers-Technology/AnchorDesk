import { FastifyInstance, FastifyReply } from 'fastify';
import { rollupParam, rollupQuery } from './projectRollupInputs';
import { getProjectRollup } from '../repositories/projectRollup';
import { requireRole } from '../middleware/auth';
import { parseId } from '../util/ids';
import { isPlainRecord } from '../util/objects';
import { hasPrismaCode } from '../util/prismaErrors';
import * as projects from '../repositories/projectRepository';

const positiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;

function parseProject(body: Record<string, unknown>, name: string): projects.ProjectInput {
  const { contractId = null, archived = false, memberIds = [] } = body;
  if (contractId !== null && !positiveInt(contractId)) throw new projects.ProjectValidationError('Select a valid contract.');
  if (typeof archived !== 'boolean') throw new projects.ProjectValidationError('archived must be a boolean.');
  if (!Array.isArray(memberIds) || !memberIds.every(positiveInt)) {
    throw new projects.ProjectValidationError('Select valid project members.');
  }
  return { name, contractId, archived, memberIds };
}

function parseContract(body: Record<string, unknown>, name: string): projects.ContractInput {
  const { expectations = null, sla = null } = body;
  if (expectations !== null && (typeof expectations !== 'string' || expectations.length > 10_000)) {
    throw new projects.ProjectValidationError('Expectations must be at most 10,000 characters.');
  }
  const text = expectations?.trim() || null;
  if (sla === null) return { name, expectations: text, sla: null };
  if (!isPlainRecord(sla) || !positiveInt(sla.responseMinutes) || !positiveInt(sla.resolutionMinutes)
      || sla.responseMinutes > sla.resolutionMinutes) {
    throw new projects.ProjectValidationError('Enter positive SLA targets in minutes, with resolution at or after response.');
  }
  return { name, expectations: text, sla: { responseMinutes: sla.responseMinutes, resolutionMinutes: sla.resolutionMinutes } };
}

async function save(kind: 'project' | 'contract', id: number | null, body: unknown, actor: string, reply: FastifyReply) {
  if (!isPlainRecord(body) || typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 120) {
    return reply.status(400).send({ error: 'Name is required and must be at most 120 characters.' });
  }
  const name = body.name.trim();
  try {
    const result = kind === 'project'
      ? await projects.saveProject(id, parseProject(body, name), actor)
      : await projects.saveContract(id, parseContract(body, name), actor);
    return reply.status(id === null ? 201 : 200).send(result);
  } catch (error) {
    if (error instanceof projects.ProjectValidationError) return reply.status(400).send({ error: error.message });
    if (hasPrismaCode(error, 'P2002')) return reply.status(409).send({ error: `A ${kind} with this name already exists.` });
    if (hasPrismaCode(error, 'P2025')) return reply.status(404).send({ error: `The ${kind} could not be found.` });
    if (hasPrismaCode(error, 'P2003')) return reply.status(400).send({ error: 'The selected contract or technician could not be found.' });
    throw error;
  }
}

export async function projectRoutes(server: FastifyInstance) {
  for (const kind of ['projects', 'tickets'] as const) {
    server.get<{ Params: { id: string } }>(`/${kind}/:id/rollup`, async (req, reply) => {
      const id = rollupParam.safeParse(req.params.id);
      const query = rollupQuery.safeParse(req.query);
      if (!id.success || !query.success) return reply.status(400).send({ error: 'Invalid rollup ID, page or filter.' });
      const scope = kind === 'projects' ? { projectId: id.data } : { parentId: id.data };
      const result = await getProjectRollup(scope, query.data.page, query.data.filter);
      if (!result) return reply.status(404).send({ error: 'Project or ticket not found.' });
      return result;
    });
  }

  const adminOnly = { preHandler: requireRole('admin') };
  for (const [kind, list] of [['project', projects.listProjects], ['contract', projects.listContracts]] as const) {
    const path = `/${kind}s`;
    server.get(path, list);
    server.post(path, adminOnly, (req, reply) => save(kind, null, req.body, req.actorSub, reply));
    server.put<{ Params: { id: string } }>(`${path}/:id`, adminOnly, (req, reply) => {
      const id = parseId(req.params.id);
      if (id === null) return reply.status(400).send({ error: `Invalid ${kind} ID.` });
      return save(kind, id, req.body, req.actorSub, reply);
    });
  }
}
