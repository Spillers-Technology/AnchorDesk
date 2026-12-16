import { z } from 'zod';
import { PRIORITY_LIST_TEXT, STATUS_LIST_TEXT } from '../services/ticketVocab';
import { admin, staff, id, name, flag, text, nullable, limit, record, instant } from './mcpCatalog';

const company = z.strictObject({ name: z.string().min(1), domain: nullable, phone: nullable,
  email: nullable, website: nullable, address: nullable, notes: nullable });
const contact = z.strictObject({ name: z.string().min(1), email: nullable, phone: nullable, title: nullable, isPrimary: flag });
const asset = {
  hostname: nullable, displayName: nullable, ipAddress: nullable, macAddress: nullable,
  vendor: nullable, os: nullable, deviceType: nullable, status: text, companyName: nullable,
  companyId: id.nullable().optional(), source: text, probeId: id.nullable().optional(),
  externalId: nullable, externalProvider: nullable, assetTag: nullable, serialNumber: nullable,
  manufacturer: nullable, model: nullable, location: nullable, notes: nullable,
  purchaseDate: nullable, warrantyExpiresAt: nullable, metadata: record.nullable().optional(),
  openPorts: z.array(id.max(65535)).optional(), firstSeenAt: nullable, lastSeenAt: nullable,
};
const provider = z.string().trim().min(1).optional();
const binary = z.string().min(4).max(11184812).describe('Standard padded base64, no data URL prefix.');
const upload = { ticketId: id, uploadId: z.string().uuid() };
const range = { offset: z.number().int().nonnegative().optional(), length: id.max(262144).optional() };

const ticket = {
  summary: text, description: text, status: z.string().trim().min(1).optional().describe(STATUS_LIST_TEXT),
  priority: z.string().trim().min(1).optional().describe(PRIORITY_LIST_TEXT), companyName: text,
  companyId: id.nullable().optional(), contactId: id.nullable().optional(), assignee: text,
  assigneeId: id.nullable().optional(), teamId: id.nullable().optional(), projectId: id.nullable().optional(),
  customFields: record.optional(), dueAt: instant.nullable().optional().describe('Manual deadline. Null restores SLA timing.'),
};

export const operations = [
  staff('create_ticket', 'POST', '/tickets', 'Create a ticket. Supply local IDs for staff, company, contact, queue and project.', {
    title: z.string().trim().min(1), ...ticket, status: ticket.status.default('New'), priority: ticket.priority.default('Medium'),
  }),
  staff('update_ticket', 'PATCH', '/tickets/:id', 'Edit ticket fields. Linked provider edits can trigger reconciliation.', {
    id, title: z.string().trim().min(1).optional(), ...ticket,
  }),
  staff('get_my_account', 'GET', '/auth/me', 'Read the signed-in staff profile and preferences.'),
  staff('get_signature', 'GET', '/auth/signature', 'Read your saved mail signature.'),
  staff('update_signature', 'PUT', '/auth/signature', 'Set your HTML email signature.', { signatureHtml: z.string() }),
  staff('update_theme', 'PUT', '/auth/theme', 'Choose a palette or reset to default.', { themePref: z.enum(['default-light', 'default-dark', 'solarized-light', 'solarized-dark', 'nord', 'gruvbox', 'dracula']).nullable() }),
  staff('update_kanban_columns', 'PUT', '/auth/kanban-columns', 'Save ordered board columns. Null restores the default.', { kanbanColumns: z.array(z.string().trim().min(1).max(100)).max(20).nullable() }),
  staff('get_portal_profile', 'GET', '/auth/portal-profile', 'Read your public technician profile.'),
  staff('update_portal_profile', 'PUT', '/auth/portal-profile', 'Replace your portal display details and opt-in.', {
    optedIn: z.boolean(), displayName: nullable, publicEmail: nullable, publicPhone: nullable,
  }),
  staff('upload_portal_avatar', 'POST', '/auth/portal-profile/avatar', 'Set your portal avatar (maximum 2 MiB).', {
    contentType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']), base64: binary,
  }, 'avatar'),
  staff('list_api_tokens', 'GET', '/auth/tokens', 'List your token metadata. Minting requires an interactive login.'),
  staff('revoke_api_token', 'DELETE', '/auth/tokens/:id', 'Revoke a token. Revoking the current token disconnects MCP.', { id }),
  staff('list_notifications', 'GET', '/notifications', 'List your notifications and unread count.', { unreadOnly: flag, limit }),
  staff('count_unread_notifications', 'GET', '/notifications/unread-count', 'Read unread notification count.'),
  staff('mark_notification_read', 'POST', '/notifications/:id/read', 'Mark one notification read.', { id }),
  staff('mark_all_notifications_read', 'POST', '/notifications/read-all', 'Mark all your notifications read.'),
  staff('list_my_time_entries', 'GET', '/me/time-entries', 'Read My Day entries for a date or a pair of timestamp bounds.', { date: text, from: instant.optional(), to: instant.optional() }),
  staff('get_ticket_time', 'GET', '/tickets/:ticketId/time', 'Read total time for a ticket.', { ticketId: id }),
  staff('delete_ticket', 'DELETE', '/tickets/:id', 'Soft-delete a local ticket.', { id }),
  staff('export_ticket', 'GET', '/tickets/:id/export', 'Read a printable HTML export as base64 pages. Continue at nextOffset until null.', { id, ...range }, 'export'),
  staff('list_ticket_notes', 'GET', '/tickets/:ticketId/notes', 'Read ticket conversation notes.', { ticketId: id }),
  staff('add_note', 'POST', '/tickets/:ticketId/notes', 'Add a note. Internal by default. Public notes are customer-visible and can sync externally.', {
    ticketId: id, content: text, htmlContent: text, noteType: z.enum(['note','internal']).optional(),
    visibility: z.enum(['internal','public']).default('internal'),
  }),
  staff('update_note', 'PATCH', '/tickets/:ticketId/notes/:noteId', 'Edit note content or a logged time entry.', {
    ticketId: id, noteId: id, content: text, htmlContent: nullable, minutes: id.nullable().optional(),
    timeStart: instant.nullable().optional(), timeStop: instant.nullable().optional(), workedAt: instant.nullable().optional(),
  }),
  staff('delete_note', 'DELETE', '/tickets/:ticketId/notes/:noteId', 'Remove a note from a ticket.', { ticketId: id, noteId: id }),
  staff('send_ticket_email', 'POST', '/tickets/:ticketId/email', 'Send threaded mail as the authenticated user. Use list_mail_identities and list_ticket_attachments first.', {
    ticketId: id, to: z.union([z.string(), z.array(z.string()).min(1)]), subject: z.string().min(1),
    cc: z.array(z.string()).optional(), bcc: z.array(z.string()).optional(), text, html: text,
    fromIdentityId: id.optional(), includeSignature: flag, attachmentIds: z.array(id).optional(),
    author: text.describe('Legacy field. Sender attribution comes from the authenticated account.'),
  }),
  staff('list_ticket_attachments', 'GET', '/tickets/:ticketId/attachments', 'List attachment metadata.', { ticketId: id }),
  staff('get_attachment_upload_policy', 'GET', '/attachment-upload-policy', 'Read current size and part limits.'),
  staff('start_attachment_upload', 'POST', '/tickets/:ticketId/uploads', 'Begin a resumable upload. Use the returned id as uploadId.', { ticketId: id, filename: z.string().min(1), contentType: text, size: z.number().int().positive() }),
  staff('upload_attachment_part', 'PUT', '/tickets/:ticketId/uploads/:uploadId/:part', 'Upload parts in order starting at 1. Each part except the last is exactly 8 MiB.', { ...upload, part: id, base64: binary }, 'part'),
  staff('complete_attachment_upload', 'POST', '/tickets/:ticketId/uploads/:uploadId/complete', 'Finalize the ticket attachment after all parts.', upload),
  staff('download_attachment', 'GET', '/attachments/:id/download', 'Read a base64 page of an attachment. Continue at nextOffset until null.', { id, ...range }, 'download'),
  staff('delete_attachment', 'DELETE', '/attachments/:id', 'Remove the stored file and its metadata.', { id }),
  staff('list_companies', 'GET', '/companies', 'List companies.'),
  staff('get_company', 'GET', '/companies/:id', 'Read company and contact details.', { id }),
  staff('create_company', 'POST', '/companies', 'Create a company.', company.shape),
  staff('update_company', 'PATCH', '/companies/:id', 'Update company details.', { id, ...company.partial().shape }),
  admin('delete_company', 'DELETE', '/companies/:id', 'Remove a company.', { id }),
  admin('backfill_companies', 'POST', '/companies/backfill', 'Backfill company associations.'),
  staff('list_company_tickets', 'GET', '/companies/:id/tickets', 'Read company ticket history.', { id }),
  staff('list_company_devices', 'GET', '/companies/:id/devices', 'Read company assets.', { id }),
  staff('get_company_time', 'GET', '/companies/:id/time', 'Read company time totals.', { id }),
  staff('create_contact', 'POST', '/companies/:companyId/contacts', 'Add a company contact.', { companyId: id, ...contact.shape }),
  staff('update_contact', 'PATCH', '/contacts/:id', 'Edit a contact or designate the primary contact.', { id, ...contact.partial().shape }),
  staff('delete_contact', 'DELETE', '/contacts/:id', 'Remove a contact.', { id }),
  staff('list_probes', 'GET', '/probes', 'Read inventory probes without API keys.'),
  admin('get_netviz_sync_status', 'GET', '/netviz/status', 'Read managed NetViz inventory configuration and last import.'),
  admin('sync_netviz_inventory', 'POST', '/netviz/sync', 'Import managed inventory from NetViz.'),
  staff('list_devices', 'GET', '/devices', 'List inventory by company, source, status or probe.', { company: text, source: text, status: text, probeId: id.optional(), page: id.optional(), pageSize: limit }),
  staff('get_device', 'GET', '/devices/:id', 'Read an asset and ticket links.', { id }),
  staff('get_live_device', 'GET', '/devices/:id/live', 'Fetch current provider state.', { id, provider }),
  staff('get_device_history', 'GET', '/devices/:id/history', 'Read asset audit history.', { id }),
  staff('create_device', 'POST', '/devices', 'Create an asset. Provider identity changes require admin.', asset),
  staff('update_device', 'PATCH', '/devices/:id', 'Edit asset inventory and lifecycle fields.', { id, ...asset }),
  staff('delete_device', 'DELETE', '/devices/:id', 'Remove a device.', { id }),
  staff('list_device_refs', 'GET', '/devices/:id/external-refs', 'List external identities for an asset.', { id }),
  admin('add_device_ref', 'POST', '/devices/:id/external-refs', 'Link an external provider identity.', { id, provider: name, externalId: z.string().min(1), metadata: record.optional() }),
  admin('delete_device_ref', 'DELETE', '/devices/:id/external-refs/:refId', 'Remove an external identity.', { id, refId: id }),
  staff('list_ticket_devices', 'GET', '/tickets/:ticketId/devices', 'Read devices linked to a ticket.', { ticketId: id }),
  staff('link_ticket_device', 'POST', '/tickets/:ticketId/devices', 'Link a device to a ticket.', { ticketId: id, deviceId: id }),
  staff('unlink_ticket_device', 'DELETE', '/tickets/:ticketId/devices/:deviceId', 'Remove a ticket device link.', { ticketId: id, deviceId: id }),
  staff('get_rmm_status', 'GET', '/rmm/status', 'List configured device management providers.'),
  staff('list_scripts', 'GET', '/scripts', 'List existing scripts available from a provider.', { provider }),
  staff('run_device_script', 'POST', '/devices/:id/run-script', 'Run or schedule an existing provider script on one device. Verify target and approval before use.', {
    id, provider, script: z.union([id, z.string().min(1).max(150)]), scriptName: text,
    args: z.array(z.string()).optional(), timeout: id.optional(), ticketId: id.optional(), scheduledFor: instant.optional(),
  }),
  staff('list_device_script_jobs', 'GET', '/devices/:id/script-jobs', 'Read jobs for an asset.', { id }),
  staff('list_ticket_script_jobs', 'GET', '/tickets/:ticketId/script-jobs', 'Read jobs for a ticket.', { ticketId: id }),
  staff('get_script_job', 'GET', '/script-jobs/:id', 'Read one job result.', { id }),
  admin('sync_devices', 'POST', '/devices/sync', 'Refresh inventory from a configured provider.', { provider }, 'query'),
];
