import type { UserRole } from '@prisma/client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export type AdminMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type AdminInvoker = (
  method: AdminMethod,
  url: string,
  payload?: object,
) => Promise<{ statusCode: number; body: string }>;

const id = z.number().int().positive();
const name = z.string().trim().min(1).max(120);
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const project = z.object({
  name,
  contractId: id.nullable(),
  archived: z.boolean(),
  memberIds: z.array(id).max(1000),
});
const contract = z.object({
  name,
  expectations: z.string().max(10_000).nullable(),
  sla: z.object({ responseMinutes: id, resolutionMinutes: id }).nullable(),
});
const policy = z.object({
  name,
  priority: z.string().max(100).nullable().optional(),
  companyId: id.nullable().optional(),
  enabled: z.boolean().optional(),
  responseMinutes: id,
  resolutionMinutes: id,
});
const team = z.object({ name, description: z.string().max(500).nullable().optional() });
const label = z.object({ name, color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() });
const view = z.object({
  name: z.string().trim().min(1).max(100),
  filters: z.record(z.string(), z.unknown()),
  shared: z.boolean().optional(),
  sortOrder: z.number().int().min(-1_000_000).max(1_000_000).optional(),
});
const conditions = z.array(z.object({
  field: z.string(),
  op: z.enum(['eq', 'neq', 'contains', 'in', 'gte', 'lte', 'set', 'unset']),
  value: z.unknown().optional(),
})).max(50);
const rule = z.object({
  name,
  trigger: z.enum(['ticket_created', 'ticket_updated', 'note_added', 'sla_at_risk', 'sla_breached']),
  enabled: z.boolean().optional(),
  conditions: conditions.optional(),
  actions: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
});

function result(text: string, isError = false) {
  return {
    content: [{ type: 'text' as const, text }],
    ...(isError ? { isError: true as const } : {}),
  };
}

/** Typed tools invoke only these fixed, authenticated Fastify routes. The web
 * console and MCP share authorization, validation and mutation logic. */
export function registerAdminTools(server: McpServer, role: UserRole, invoke: AdminInvoker) {
  async function call(method: AdminMethod, url: string, payload?: object) {
    if (role !== 'admin') return result('Requires role: admin', true);
    const response = await invoke(method, url, payload);
    if (response.statusCode >= 500) return result('AnchorDesk admin request failed', true);
    if (response.statusCode >= 400) return result(response.body || 'AnchorDesk admin request was rejected', true);
    return result(response.body || JSON.stringify({ ok: true }));
  }

  server.tool('create_project', 'Create a native ticket project with optional contract and membership.', project.partial().required({ name: true }).shape,
    (data) => call('POST', '/projects', data));
  server.tool('update_project', 'Replace a project’s settings. Read list_projects first and include the complete membership and contract settings.', { id, ...project.shape },
    ({ id: projectId, ...data }) => call('PUT', `/projects/${projectId}`, data));

  server.tool('list_contracts', 'List contract expectations and SLA targets.', {}, readOnly,
    () => call('GET', '/contracts'));
  server.tool('create_contract', 'Create a contract with optional expectations and elapsed-time SLA targets.', contract.partial().required({ name: true }).shape,
    (data) => call('POST', '/contracts', data));
  server.tool('update_contract', 'Replace a contract’s expectations and SLA targets. Use null to disable its SLA.', { id, ...contract.shape },
    ({ id: contractId, ...data }) => call('PUT', `/contracts/${contractId}`, data));

  server.tool('list_sla_policies', 'List standalone SLA policies and their company or priority scope. Use list_contracts for contract targets.', {}, readOnly,
    () => call('GET', '/sla/policies'));
  server.tool('create_sla_policy', 'Create a standalone SLA policy scoped by company and/or priority.', policy.shape,
    (data) => call('POST', '/sla/policies', data));
  server.tool('update_sla_policy', 'Update a standalone SLA policy. Use update_contract for contract targets.', { id, ...policy.partial().shape },
    ({ id: policyId, ...data }) => call('PATCH', `/sla/policies/${policyId}`, data));
  server.tool('delete_sla_policy', 'Remove a standalone SLA policy.', { id },
    ({ id: policyId }) => call('DELETE', `/sla/policies/${policyId}`));

  server.tool('create_team', 'Create a ticket routing team.', team.shape,
    (data) => call('POST', '/teams', data));
  server.tool('update_team', 'Update a team name or description.', { id, ...team.partial().shape },
    ({ id: teamId, ...data }) => call('PATCH', `/teams/${teamId}`, data));
  server.tool('delete_team', 'Delete a ticket routing team.', { id },
    ({ id: teamId }) => call('DELETE', `/teams/${teamId}`));
  server.tool('add_team_member', 'Add a user to a team.', { teamId: id, userId: id },
    ({ teamId, userId }) => call('POST', `/teams/${teamId}/members`, { userId }));
  server.tool('remove_team_member', 'Remove a user from a team.', { teamId: id, userId: id },
    ({ teamId, userId }) => call('DELETE', `/teams/${teamId}/members/${userId}`));

  server.tool('create_label', 'Create a ticket label.', label.shape,
    (data) => call('POST', '/labels', data));
  server.tool('update_label', 'Update a ticket label name or color.', { id, ...label.partial().shape },
    ({ id: labelId, ...data }) => call('PATCH', `/labels/${labelId}`, data));
  server.tool('delete_label', 'Delete a label and its ticket associations.', { id },
    ({ id: labelId }) => call('DELETE', `/labels/${labelId}`));

  server.tool('create_saved_view', 'Create a personal or admin-shared ticket filter.', view.shape,
    (data) => call('POST', '/views', data));
  server.tool('update_saved_view', 'Update a saved view’s name, filters or order.', { id, ...view.omit({ shared: true }).partial().shape },
    ({ id: viewId, ...data }) => call('PATCH', `/views/${viewId}`, data));
  server.tool('delete_saved_view', 'Delete an owned or shared saved view.', { id },
    ({ id: viewId }) => call('DELETE', `/views/${viewId}`));

  server.tool('list_automations', 'List configured ticket automation rules.', {}, readOnly,
    () => call('GET', '/automations'));
  server.tool('preview_automation', 'Preview matching recent tickets without saving a rule or running actions.', { conditions }, readOnly,
    (data) => call('POST', '/automations/preview', data));
  server.tool('create_automation', 'Create an automation rule. Preview its conditions before enabling it.', rule.shape,
    (data) => call('POST', '/automations', data));
  server.tool('update_automation', 'Update an automation rule, including its enabled state.', { id, ...rule.partial().shape },
    ({ id: ruleId, ...data }) => call('PATCH', `/automations/${ruleId}`, data));
  server.tool('delete_automation', 'Delete an automation rule.', { id },
    ({ id: ruleId }) => call('DELETE', `/automations/${ruleId}`));

  server.tool('get_netviz_sync_status', 'Read managed NetViz inventory configuration and the last import result.', {}, readOnly,
    () => call('GET', '/netviz/status'));
  server.tool('sync_netviz_inventory', 'Run the configured managed NetViz inventory import.', {},
    () => call('POST', '/netviz/sync', {}));
}
