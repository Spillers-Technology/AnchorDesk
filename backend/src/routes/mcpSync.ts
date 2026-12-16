import { z } from 'zod';
import { admin, staff, id, name, flag, text, instant } from './mcpCatalog';

const type = z.enum(['jira', 'connectwise']);
const credentials = z.strictObject({ baseUrl: text, email: text, apiToken: text });
const list = z.array(z.string()).optional();
const dimensions = { assignee: list, assigneeId: list, priority: list, status: list, companyName: list };
const scope = {
  connectionId: id.nullable().optional(),
  config: z.strictObject({
    projectKey: text, jql: text, board: text, createCompany: text, createIssueType: text,
    filter: z.strictObject({ ...dimensions, exclude: z.strictObject(dimensions).optional(),
      labels: z.record(z.string(), z.string()).optional() }).nullable().optional(),
  }).optional(),
};
const provider = z.string().trim().min(1).optional();

export const syncOperations = [
  admin('list_connections', 'GET', '/connections', 'List redacted external ticket accounts.', { type: z.literal('jira').optional() }),
  admin('get_connection', 'GET', '/connections/:id', 'Inspect an external account without its credentials.', { id }),
  admin('create_connection', 'POST', '/connections', 'Add a Jira connection with site URL, email and API token.', { name, type: z.literal('jira'), config: credentials, enabled: flag }),
  admin('update_connection', 'PATCH', '/connections/:id', 'Rotate credentials, rename or disable a connection. The site URL is immutable.', { id, name: name.optional(), config: credentials.optional(), enabled: flag }),
  admin('delete_connection', 'DELETE', '/connections/:id', 'Remove an unused connection.', { id }),
  admin('test_connection', 'POST', '/connections/:id/test', 'Test stored credentials and record the result.', { id }),
  admin('list_sync_providers', 'GET', '/sync/providers', 'Read sync jobs and health.'),
  admin('preview_sync', 'POST', '/sync/preview', 'Estimate the first import before saving a sync job.', { type, ...scope }),
  admin('search_sync_people', 'GET', '/sync/people', 'Find remote people for sync filters.', { type, connectionId: id.optional(), q: text }),
  admin('create_sync_provider', 'POST', '/sync/providers', 'Create a scoped ticket import job. Disabled until explicitly enabled. Preview the scope first.', { name, type, enabled: z.boolean().default(false), ...scope }),
  admin('update_sync_provider', 'PATCH', '/sync/providers/:id', 'Edit scope, provider account or activation.', { id, name: name.optional(), enabled: flag, ...scope }),
  admin('delete_sync_provider', 'DELETE', '/sync/providers/:id', 'Remove a ticket sync job.', { id }),
  admin('run_sync', 'POST', '/sync/run', 'Run exactly one named sync job.', { provider: z.string().trim().min(1) }, 'query'),
  admin('run_all_sync_jobs', 'POST', '/sync/run', 'Run every enabled ticket sync job. Confirm scope first.'),
  admin('list_sync_runs', 'GET', '/sync/runs', 'Read sync run history.', { provider, limit: id.max(200).optional() }),
  admin('get_sync_run', 'GET', '/sync/runs/:id', 'Read one sync attempt and record-level activity.', { id }),
  admin('get_sync_log', 'GET', '/sync/log', 'Read recent record activity.', { provider, limit: id.max(500).optional() }),
  admin('list_sync_claims', 'GET', '/sync/account-claims', 'Inspect account claims and recovery instructions.'),
  admin('recover_sync_claim', 'POST', '/sync/account-claims/recover', 'Recover a stale claim only after the operator confirms all workers stopped or restarted.', {
    accountKey: z.string().min(1), observedClaimedAt: instant, confirmation: z.literal('I stopped or restarted every AnchorDesk backend sync worker'),
  }),
  staff('list_sync_destinations', 'GET', '/sync/destinations', 'List eligible PSA destinations.'),
  staff('send_ticket_to_psa', 'POST', '/tickets/:ticketId/sync-out', 'Create a remote ticket through a selected sync job.', { ticketId: id, jobId: id }),
  staff('sync_ticket', 'POST', '/tickets/:ticketId/sync', 'Reconcile a linked ticket with its provider.', { ticketId: id }),
  staff('resolve_ticket_conflict', 'POST', '/tickets/:ticketId/resolve-conflict', 'Choose the local or remote version for a ticket conflict.', { ticketId: id, resolution: z.enum(['local','remote']) }),
  staff('get_ticket_sync_scope', 'GET', '/tickets/:ticketId/sync-scope', 'Read current sync ownership and detach reason.', { ticketId: id }),
  staff('request_sync_bypass', 'POST', '/tickets/:ticketId/sync-bypass', 'Request a scope exception for one ticket.', { ticketId: id, reason: z.string().min(1) }),
  admin('remove_sync_bypass', 'DELETE', '/tickets/:ticketId/sync-bypass', 'Remove a ticket scope exception.', { ticketId: id }),
  admin('list_sync_bypass_requests', 'GET', '/sync/bypass-requests', 'Review scope exceptions.', { status: z.enum(['pending','approved','rejected']).optional() }),
  admin('approve_sync_bypass', 'POST', '/sync/bypass-requests/:id/approve', 'Approve a scope exception.', { id, note: text }),
  admin('reject_sync_bypass', 'POST', '/sync/bypass-requests/:id/reject', 'Reject a scope exception.', { id, note: text }),
  staff('list_cw_tickets', 'GET', '/cw/tickets/open', 'List open ConnectWise tickets for a board.', { board: name }),
  staff('get_cw_ticket', 'GET', '/cw/tickets/:ticketId', 'Read a ConnectWise ticket by remote number.', { ticketId: id }),
  staff('get_cw_notes', 'GET', '/cw/tickets/:ticketId/notes', 'Read remote ConnectWise ticket notes.', { ticketId: id }),
  staff('list_cw_resource_tickets', 'GET', '/cw/tickets/by-resource/:resource', 'Read open ConnectWise tickets for a resource and board.', { board: name, resource: name }),
];
