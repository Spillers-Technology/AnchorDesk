import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerRoutes } from '../registerRoutes';
import { isPublic } from '../middleware/publicPaths';
import { buildMcpServer, isReadonlyMcpMessageAllowed } from './mcp';
import { catalog } from './mcpDispatch';
import type { Invoke } from '../services/auth/mcpRequest';

jest.mock('openid-client', () => ({}));

// Existing tools call repositories/services directly. Keep this list explicit
// so any new staff route without a corresponding tool fails the build.
const serviceTools: Record<string, string> = {
  'GET /tickets': 'list_tickets', 'GET /tickets/search': 'search_tickets',
  'GET /tickets/:id': 'get_ticket', 'GET /tickets/:id/history': 'get_ticket_history',
  'GET /tickets/:id/merge-preview': 'preview_ticket_merge', 'POST /tickets/:id/merge': 'merge_tickets',
  'POST /tickets/:id/unmerge': 'unmerge_ticket', 'GET /tickets/:id/children': 'list_ticket_children',
  'GET /tickets/:id/rollup': 'get_project_rollup', 'GET /projects/:id/rollup': 'get_project_rollup',
  'GET /projects': 'list_projects', 'GET /teams': 'list_teams', 'GET /views': 'list_saved_views',
  'GET /labels': 'list_labels', 'POST /tickets/:id/labels': 'set_ticket_label',
  'DELETE /tickets/:id/labels/:labelId': 'set_ticket_label', 'POST /tickets/:id/time': 'log_time',
  'GET /checklist-templates': 'list_checklist_templates', 'POST /checklist-templates': 'create_checklist_template',
  'PATCH /checklist-templates/:id': 'update_checklist_template', 'DELETE /checklist-templates/:id': 'delete_checklist_template',
  'GET /tickets/:id/checklist': 'list_ticket_checklist', 'POST /tickets/:id/checklist': 'add_checklist_item',
  'POST /tickets/:id/checklist/apply-template': 'apply_checklist_template',
  'PATCH /tickets/:id/checklist/:itemId': 'update_checklist_item', 'DELETE /tickets/:id/checklist/:itemId': 'delete_checklist_item',
  'GET /kb/search': 'search_kb_articles', 'GET /kb/articles': 'list_kb_articles', 'GET /kb/articles/:id': 'read_kb_article',
  'POST /kb/articles': 'create_kb_article', 'PATCH /kb/articles/:id': 'update_kb_article', 'DELETE /kb/articles/:id': 'delete_kb_article',
  'GET /portal-registrations': 'list_portal_registrations', 'POST /portal-registrations/:id/approve': 'approve_portal_registration',
  'POST /portal-registrations/:id/reject': 'reject_portal_registration',
  'GET /contacts/:id/portal-grants': 'list_portal_grants', 'POST /contacts/:id/portal-grant': 'grant_portal_access',
  'POST /contacts/:id/portal-grant/revoke': 'revoke_portal_access',
  'GET /reports/volume': 'report_volume', 'GET /reports/durations': 'report_durations',
  'GET /reports/sla-compliance': 'report_sla_compliance', 'GET /reports/backlog-age': 'report_backlog_age',
  'GET /reports/throughput/team': 'report_team_throughput', 'GET /reports/throughput/assignee': 'report_assignee_throughput',
  'GET /reports/feedback': 'report_feedback', 'GET /reports/time-by-company': 'report_time_by_company',
  'GET /time/day-spread': 'get_time_day_spread', 'GET /tickets/:id/sla-timeline': 'get_ticket_sla_timeline',
  // The same storage policy is available via the resumable upload workflow.
  'POST /tickets/:id/attachments': 'start_attachment_upload',
};

const excluded = new Set([
  'GET /ws', 'GET /mcp/sse', 'GET /mcp/http', 'POST /mcp/http', 'DELETE /mcp/http', 'POST /mcp/messages',
  'POST /auth/tokens', 'DELETE /auth/mfa', 'POST /auth/password',
  'GET /users/invitations', 'POST /users/invitations', 'DELETE /users/invitations/:id',
  'GET /tickets/:id/attended-support', 'POST /tickets/:id/attended-support',
  'GET /portal-profile-avatar/:token', 'GET /kb/portal/:slug',
]);
function key(method: string, url: string) {
  return method + ' ' + url.replace(/:\w+/g, ':id').replace(/^\/integrations\/[^/]+$/, '/integrations/:id');
}

const invoke = jest.fn<ReturnType<Invoke>, Parameters<Invoke>>();
const ok = { statusCode: 200, body: '{"ok":true}', rawPayload: Buffer.from('example') };
async function connect(role: 'admin' | 'technician' | 'readonly') {
  const server = buildMcpServer('a (mcp)', 7, role, invoke);
  const client = new Client({ name: 'parity', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  const { tools } = await client.listTools();
  return { client, tools, close: async () => { await client.close(); await server.close(); } };
}

beforeEach(() => invoke.mockReset().mockResolvedValue(ok));

it('covers every mounted self-hosted staff route with a discoverable tool', async () => {
  const routes = new Set<string>();
  const app = Fastify();
  app.addHook('onRoute', ({ method, url }) => {
    if (typeof method !== 'string' || method === 'HEAD' || isPublic(url, method) ||
        url.startsWith('/portal/') || excluded.has(method + ' ' + url)) return;
    routes.add(key(method, url));
  });
  await app.register(rateLimit, { global: false });
  await app.register(websocket);
  registerRoutes(app);
  const { tools, close } = await connect('admin');
  try {
    await app.ready();
    const names = new Set(tools.map(t => t.name));
    for (const name of Object.values(serviceTools)) expect(names.has(name)).toBe(true);
    const menus: Record<string, string[]> = {
      overview: ['get_admin_overview'], users: ['list_users','update_user','send_welcome_email'], auth: ['get_auth_settings','update_auth_settings'],
      teams: ['add_team_member'], projects: ['create_project','update_contract'], sla: ['create_sla_policy'],
      labels: ['create_label'], 'custom-fields': ['create_custom_field'], checklists: ['create_checklist_template'],
      'knowledge-base': ['create_kb_article'], automations: ['preview_automation','create_automation'],
      interface: ['update_ui_settings'], mailboxes: ['create_mailbox','poll_mailbox'], mail: ['create_mail_identity','create_mail_template'],
      'customer-portal': ['update_portal_settings','update_feedback_settings'], 'portal-registrations': ['approve_portal_registration'],
      'ticket-sync': ['create_connection','preview_sync','create_sync_provider','approve_sync_bypass'],
      integrations: ['get_integrations','update_storage_settings'], probes: ['list_probes','sync_netviz_inventory'],
      devices: ['list_devices','update_device'], audit: ['list_audit_events'],
    };
    const nav = readFileSync(resolve(__dirname, '../../../web-client/src/components/admin/nav.tsx'), 'utf8');
    const sections = Array.from(nav.matchAll(/\bid:\s*["']([a-z-]+)["']/g), match => match[1]);
    expect(sections.sort()).toEqual(Object.keys(menus).sort());
    for (const name of Object.values(menus).flat()) expect(names.has(name)).toBe(true);
    const covered = new Set(Object.keys(serviceTools).map(k => {
      const [method, url] = k.split(' ');
      return key(method, url);
    }));
    for (const op of catalog) {
      expect(names.has(op.name)).toBe(true);
      expect(isPublic(op.path, op.method)).toBe(false);
      covered.add(key(op.method, op.path));
    }
    expect([...routes].filter(k => !covered.has(k))).toEqual([]);
    expect([...covered].filter(k => !routes.has(k))).toEqual([]);
  } finally {
    await close();
    await app.close();
  }
});

it.each(['readonly', 'technician'] as const)('limits discovery and calls for %s', async role => {
  const { client, tools, close } = await connect(role);
  try {
    const names = new Set(tools.map(t => t.name));
    for (const op of catalog) {
      const allowedRead = !op.admin && op.method === 'GET';
      expect(names.has(op.name)).toBe(allowedRead || (!op.admin && role === 'technician'));
      expect(isReadonlyMcpMessageAllowed({ method: 'tools/call', params: { name: op.name } })).toBe(allowedRead);
    }
    expect((await client.callTool({ name: 'create_user', arguments: {} })).isError).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
    expect((await client.callTool({ name: 'list_assignees', arguments: {} })).isError).toBeFalsy();
  } finally { await close(); }
});

it('separates path, query, body and binary and rejects unsupported inputs', async () => {
  const { client, close } = await connect('admin');
  const call = (name: string, args: object) => client.callTool({ name, arguments: { ...args } });
  try {
    await call('update_project', { id: 4, name: 'OPS', archived: false, contractId: null, memberIds: [5] });
    expect(invoke).toHaveBeenLastCalledWith('PUT', '/projects/4', { name: 'OPS', archived: false, contractId: null, memberIds: [5] }, undefined);
    await call('run_sync', { provider: 'A & B' });
    expect(invoke).toHaveBeenLastCalledWith('POST', '/sync/run?provider=A+%26+B', undefined, undefined);
    await call('remove_team_member', { teamId: 5, userId: 7 });
    expect(invoke).toHaveBeenLastCalledWith('DELETE', '/teams/5/members/7', undefined, undefined);
    const uploadId = '50f7b6aa-47e1-4ba0-af63-11a902bc0336';
    await call('upload_attachment_part', { ticketId: 5, uploadId, part: 1, base64: 'aGk=' });
    expect(invoke).toHaveBeenLastCalledWith('PUT', '/tickets/5/uploads/' + uploadId + '/1', Buffer.from('hi'), 'application/octet-stream');
    invoke.mockClear();
    const welcome = { expectedEmail: 'jess@example.org', subject: 'Welcome', message: 'First steps' };
    expect((await call('send_welcome_email', { id: 5, ...welcome })).isError).toBe(true);
    expect((await call('send_welcome_email', { id: 5, ...welcome, mode: 'send', to: 'other@example.org' })).isError).toBe(true);
    expect((await call('delete_user', { id: -1 })).isError).toBe(true);
    expect((await call('update_project', { id: 4, name: 'OPS' })).isError).toBe(true);
    expect((await call('list_users', { url: '/auth/tokens' })).isError).toBe(true);
    expect((await call('list_cw_resource_tickets', { resource: '..', board: 'A' })).isError).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockResolvedValueOnce({ ...ok, statusCode: 500, body: 'private debug details' });
    const failed = await call('get_integrations', {});
    expect(failed.isError).toBe(true);
    expect(JSON.stringify(failed)).not.toContain('private debug details');
    await call('send_welcome_email', { id: 5, ...welcome, mode: 'preview' });
    expect(invoke).toHaveBeenLastCalledWith('POST', '/users/5/welcome-email', { ...welcome, mode: 'preview' }, undefined);
  } finally { await close(); }
});
