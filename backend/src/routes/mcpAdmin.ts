import { z } from 'zod';
import { welcomeInput } from '../services/mail/welcomeEmail';
import { admin, staff, id, name, flag, text, nullable, limit, instant } from './mcpCatalog';

const project = z.strictObject({
  name,
  contractId: id.nullable(),
  archived: z.boolean(),
  memberIds: z.array(id).max(1000),
});
const contract = z.strictObject({
  name,
  expectations: z.string().max(10_000).nullable(),
  sla: z.strictObject({ responseMinutes: id, resolutionMinutes: id }).nullable(),
});
const policy = z.strictObject({
  name,
  priority: z.string().max(100).nullable().optional(),
  companyId: id.nullable().optional(),
  enabled: z.boolean().optional(),
  responseMinutes: id,
  resolutionMinutes: id,
});
const team = z.strictObject({ name: name.max(100), description: z.string().max(300).nullable().optional() });
const label = z.strictObject({ name, color: z.string().regex(/^#[0-9a-f]{6}$/i).optional() });
const view = z.strictObject({
  name: z.string().trim().min(1).max(100),
  filters: z.strictObject({
    status: text, assignee: text, company: text, q: text, regex: text,
    labelId: id.optional(), teamId: id.optional(), projectId: id.optional(), includeClosed: flag,
    customFields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  }),
  shared: z.boolean().optional(),
  sortOrder: z.number().int().min(-1_000_000).max(1_000_000).optional(),
});
const conditions = z.array(z.strictObject({
  field: z.string().describe('status, priority, companyName, assignee, assigneeId, teamId, source, title, labelIds, kind, level, dueAt, effectiveDueAt or custom.<key>'),
  op: z.enum(['eq', 'neq', 'contains', 'in', 'gte', 'lte', 'set', 'unset']),
  value: z.unknown().optional(),
})).max(50);
const rule = z.strictObject({
  name,
  trigger: z.enum(['ticket_created', 'ticket_updated', 'note_added', 'sla_at_risk', 'sla_breached']),
  enabled: z.boolean().optional(),
  conditions: conditions.optional(),
  actions: z.array(z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('set_status'), status: z.string().min(1).max(100) }),
    z.strictObject({ type: z.literal('set_priority'), priority: z.string().min(1).max(50) }),
    z.strictObject({ type: z.literal('assign_user'), userId: id }),
    z.strictObject({ type: z.literal('assign_team'), teamId: id }),
    z.strictObject({ type: z.literal('add_label'), labelId: id }),
    z.strictObject({ type: z.literal('add_note'), content: z.string().min(1).max(20000) }),
    z.strictObject({ type: z.literal('notify_user'), userId: id, message: text }),
    z.strictObject({ type: z.literal('notify_team'), teamId: id, message: text }),
  ])).min(1).max(20),
});

const field = z.strictObject({
  key: z.string().min(1), label: name.max(100), type: z.enum(['text', 'number', 'boolean', 'date', 'select']),
  options: z.array(z.string()).nullable().optional(), required: flag, sortOrder: z.number().int().optional(), archived: flag,
});
const user = {
  role: z.enum(['admin', 'technician', 'readonly']).optional(), displayName: text, email: text,
};
const password = z.string().min(1).describe('Write-only. Supply through a trusted secret input.');
const mailbox = z.strictObject({
  name, host: z.string().min(1), port: id.max(65535).optional(), secure: flag,
  username: z.string().min(1), password: password.optional(), folder: text, enabled: flag,
  companyName: nullable, labelId: id.nullable().optional(), identityId: id.nullable().optional(),
});
const identity = z.strictObject({
  address: z.string().min(1), displayName: nullable, shared: flag, userId: id.nullable().optional(), enabled: flag,
});
const template = z.strictObject({ name, subject: nullable, bodyHtml: z.string() });

export const adminOperations = [
  admin('export_time_by_company', 'GET', '/reports/time-by-company.csv', 'Export billable minutes by company as audited CSV.', {
    from: instant, to: instant, teamId: id.optional(), companyId: id.optional(), assigneeId: id.optional(),
  }),
  admin('get_admin_overview', 'GET', '/admin/overview', 'Read ticket, device, probe, mailbox and user counts and recent audit activity.'),
  admin('list_audit_events', 'GET', '/admin/audit', 'Filter the admin audit log.', { entityType: text, action: text, limit }),
  staff('list_assignees', 'GET', '/assignees', 'List staff who can be assigned tickets.'),
  admin('list_users', 'GET', '/users', 'Read user roles, activation and MFA status.'),
  admin('create_user', 'POST', '/users', 'Create a local staff account.', { username: z.string().min(1), password, ...user }),
  admin('update_user', 'PATCH', '/users/:id', 'Change staff profile, role or activation.', { id, ...user, isActive: flag }),
  admin('reset_user_password', 'POST', '/users/:id/password', 'Reset a local staff password.', { id, password }),
  admin('send_welcome_email', 'POST', '/users/:id/welcome-email',
    'Preview a staff welcome email or send it to the saved address with explicit approval. Use plain text and omit credentials.',
    { id, ...welcomeInput.shape }),
  admin('delete_user', 'DELETE', '/users/:id', 'Remove a staff account.', { id }),
  admin('get_auth_settings', 'GET', '/auth/settings', 'Read local, OIDC, SAML and MFA configuration without secrets.'),
  admin('update_auth_settings', 'PATCH', '/auth/settings', 'Update sign-in policies. Verify another admin sign-in path before disabling a method.', {
    localEnabled: flag, oidcEnabled: flag, oidcIssuerUrl: nullable, oidcClientId: nullable,
    oidcClientSecret: nullable, oidcRedirectUri: nullable, samlEnabled: flag, samlEntryPoint: nullable,
    samlIssuer: nullable, samlIdpCert: nullable, mfaRequired: flag, mfaIssuer: nullable,
  }),
  admin('create_project', 'POST', '/projects', 'Create a project with optional contract and membership.', project.partial().required({ name: true }).shape),
  admin('update_project', 'PUT', '/projects/:id', 'Replace project settings. Include all member IDs, contract and archive state from list_projects.', { id, ...project.shape }),
  staff('list_contracts', 'GET', '/contracts', 'Read contract expectations and elapsed-time SLA targets.'),
  admin('create_contract', 'POST', '/contracts', 'Create a service contract with optional expectations and SLA.', contract.partial().required({ name: true }).shape),
  admin('update_contract', 'PUT', '/contracts/:id', 'Replace contract terms and both SLA targets. Null SLA disables the targets.', { id, ...contract.shape }),
  staff('list_sla_policies', 'GET', '/sla/policies', 'Read company and priority SLA overrides. See list_contracts for contract targets.'),
  admin('create_sla_policy', 'POST', '/sla/policies', 'Set standalone SLA targets in minutes.', policy.shape),
  admin('update_sla_policy', 'PATCH', '/sla/policies/:id', 'Edit a standalone policy. Use update_contract for contract SLA.', { id, ...policy.partial().shape }),
  admin('delete_sla_policy', 'DELETE', '/sla/policies/:id', 'Remove a standalone SLA policy.', { id }),
  staff('get_team', 'GET', '/teams/:id', 'Read queue membership.', { id }),
  admin('create_team', 'POST', '/teams', 'Create a routing queue.', team.shape),
  admin('update_team', 'PATCH', '/teams/:id', 'Edit queue details.', { id, ...team.partial().shape }),
  admin('delete_team', 'DELETE', '/teams/:id', 'Remove a routing queue.', { id }),
  admin('add_team_member', 'POST', '/teams/:teamId/members', 'Add a staff member to a team.', { teamId: id, userId: id }),
  admin('remove_team_member', 'DELETE', '/teams/:teamId/members/:userId', 'Remove a staff member from a team.', { teamId: id, userId: id }),
  admin('create_label', 'POST', '/labels', 'Create a ticket tag.', label.shape),
  admin('update_label', 'PATCH', '/labels/:id', 'Change a tag name or color.', { id, ...label.partial().shape }),
  admin('delete_label', 'DELETE', '/labels/:id', 'Remove a label and its associations.', { id }),
  admin('list_all_custom_fields', 'GET', '/custom-fields', 'List ticket fields with optional archived definitions.', { includeArchived: flag }),
  admin('create_custom_field', 'POST', '/custom-fields', 'Define a ticket field.', field.shape),
  admin('update_custom_field', 'PATCH', '/custom-fields/:id', 'Edit or restore a field definition.', { id, ...field.omit({ key: true, type: true }).partial().shape }),
  admin('archive_custom_field', 'DELETE', '/custom-fields/:id', 'Archive a field, preserving ticket values.', { id }),
  staff('create_saved_view', 'POST', '/views', 'Save a personal ticket filter. Only admins may publish shared filters.', view.shape),
  staff('update_saved_view', 'PATCH', '/views/:id', 'Edit an owned filter or, for admins, a shared filter.', { id, ...view.omit({ shared: true }).partial().shape }),
  staff('delete_saved_view', 'DELETE', '/views/:id', 'Delete an owned or admin-managed shared filter.', { id }),
  admin('list_automations', 'GET', '/automations', 'Read automation rules and triggers.'),
  admin('preview_automation', 'POST', '/automations/preview', 'Test conditions against recent tickets without executing actions.', { conditions }),
  admin('create_automation', 'POST', '/automations', 'Create a rule. Defaults to disabled. Preview the conditions before enabling.', { ...rule.shape, enabled: z.boolean().default(false) }),
  admin('update_automation', 'PATCH', '/automations/:id', 'Edit, enable or disable a rule.', { id, ...rule.partial().shape }),
  admin('delete_automation', 'DELETE', '/automations/:id', 'Remove an automation rule.', { id }),
  staff('get_ui_settings', 'GET', '/ui-settings', 'Read global interface preferences.'),
  admin('update_ui_settings', 'PATCH', '/ui-settings', 'Control legacy table availability.', { legacyTableView: z.boolean() }),
  admin('get_portal_settings', 'GET', '/portal-settings', 'Read requester access and identity settings.'),
  admin('update_portal_settings', 'PATCH', '/portal-settings', 'Configure portal access, staff identity and self-service.', {
    enabled: flag, ticketScope: z.enum(['own', 'company']).optional(), technicianIdentity: z.enum(['anonymous', 'named']).optional(),
    allowAttachments: flag, allowSelfSolve: flag,
  }),
  admin('get_feedback_settings', 'GET', '/feedback-settings', 'Read CSAT settings.'),
  admin('update_feedback_settings', 'PATCH', '/feedback-settings', 'Configure CSAT collection and prompts.', { enabled: flag, promptOnSolve: flag }),
  admin('list_mailboxes', 'GET', '/mailboxes', 'Read IMAP mailbox settings and poll health.'),
  admin('create_mailbox', 'POST', '/mailboxes', 'Configure inbound mail ingestion.', mailbox.shape),
  admin('update_mailbox', 'PATCH', '/mailboxes/:id', 'Edit an inbound mailbox and its label or identity.', { id, ...mailbox.partial().shape }),
  admin('delete_mailbox', 'DELETE', '/mailboxes/:id', 'Remove an inbound mailbox.', { id }),
  admin('poll_mailbox', 'POST', '/mailboxes/:id/poll', 'Import new messages now.', { id }),
  staff('get_mail_status', 'GET', '/mail/status', 'Read outbound mail readiness.'),
  staff('list_mail_identities', 'GET', '/mail/identities', 'List sender identities available to this user.'),
  admin('list_all_mail_identities', 'GET', '/mail/identities/all', 'Read all sender identities.'),
  admin('create_mail_identity', 'POST', '/mail/identities', 'Create a shared or personal sender.', identity.shape),
  admin('update_mail_identity', 'PATCH', '/mail/identities/:id', 'Edit a sending identity.', { id, ...identity.partial().shape }),
  admin('delete_mail_identity', 'DELETE', '/mail/identities/:id', 'Remove a sending identity.', { id }),
  staff('list_mail_templates', 'GET', '/mail/templates', 'Read reusable email templates.'),
  admin('create_mail_template', 'POST', '/mail/templates', 'Create a reusable email template.', template.shape),
  admin('update_mail_template', 'PATCH', '/mail/templates/:id', 'Edit a reusable email template.', { id, ...template.partial().shape }),
  admin('delete_mail_template', 'DELETE', '/mail/templates/:id', 'Remove a reusable email template.', { id }),
  admin('get_integrations', 'GET', '/integrations', 'Read redacted integration and ticket numbering settings.'),
  ...Object.entries<z.ZodRawShape>({
    smtp: { host: text, port: id.max(65535).optional(), secure: flag, user: text, pass: text, from: text, tlsRejectUnauthorized: flag },
    connectwise: { server: text, company: text, publicKey: text, privateKey: text, clientId: text },
    jira: { baseUrl: text, email: text, apiToken: text },
    tactical: { apiUrl: text, apiKey: text },
    ninjaone: { apiUrl: text, clientId: text, clientSecret: text, scope: text },
    datto: { apiUrl: text, apiKey: text, apiSecretKey: text },
    storage: { backend: z.enum(['local', 's3']).optional(), localDir: text, s3Endpoint: text, s3Region: text,
      s3Bucket: text, s3AccessKeyId: text, s3SecretAccessKey: text, s3ForcePathStyle: flag, maxAttachmentMiB: id.optional() },
    tickets: { numberDigits: z.number().int().min(4).max(6) },
  }).map(([key, shape]) => admin('update_' + key + '_settings', 'PATCH', '/integrations/' + key,
    'Edit ' + key + ' settings. Omit secrets to preserve them.', shape)),
];
