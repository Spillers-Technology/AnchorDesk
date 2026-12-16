import type { FastifyInstance } from 'fastify';
import { config } from './config/config';
import { hostedSupportRoutes } from './routes/hostedSupport';
import { hostedSupportGrantFeedRoutes } from './routes/hostedSupportGrantFeed';
import { ticketRoutes } from './routes/tickets';
import { attachmentUploadRoutes } from './routes/attachmentUploads';
import { attachmentRoutes } from './routes/attachments';
import { notificationRoutes } from './routes/notifications';
import { slaRoutes } from './routes/sla';
import { labelRoutes } from './routes/labels';
import { checklistRoutes } from './routes/checklists';
import { timeRoutes } from './routes/time';
import { wsRoutes } from './routes/ws';
import { deviceRoutes } from './routes/devices';
import { probeRoutes } from './routes/probes';
import { scriptRoutes } from './routes/scripts';
import { mailRoutes } from './routes/mail';
import { mailConfigRoutes } from './routes/mailConfig';
import { cwRoutes } from './routes/cw';
import { syncRoutes } from './routes/sync';
import { syncScopeRoutes } from './routes/syncScope';
import { connectionRoutes } from './routes/connections';
import { pingRoutes } from './routes/ping';
import { mcpRoutes } from './routes/mcp';
import { oauthRoutes } from './routes/oauth';
import { authRoutes } from './routes/auth';
import { portalAuthRoutes } from './routes/portalAuth';
import { portalRegistrationRoutes } from './routes/portalRegistration';
import { portalRoutes } from './routes/portal';
import { apiTokenRoutes } from './routes/apiTokens';
import { hostedStaffInvitationRoutes } from './routes/hostedStaffInvitations';
import { userRoutes } from './routes/users';
import { integrationRoutes } from './routes/integrations';
import { uiSettingsRoutes } from './routes/uiSettings';
import { portalSettingsRoutes } from './routes/portalSettings';
import { feedbackSettingsRoutes } from './routes/feedbackSettings';
import { adminRoutes } from './routes/admin';
import { companyRoutes } from './routes/companies';
import { teamRoutes } from './routes/teams';
import { projectRoutes } from './routes/projects';
import { customFieldRoutes } from './routes/customFields';
import { automationRoutes } from './routes/automations';
import { savedViewRoutes } from './routes/views';
import { kbRoutes } from './routes/kb';
import { reportRoutes } from './routes/reports';

export function registerRoutes(server: FastifyInstance) {
  // Auth: login flows, session, self-service (public + authed endpoints).
  server.register(authRoutes);
  // Requester magic-link auth + scoped Contact sessions.
  server.register(portalAuthRoutes);
  server.register(portalRegistrationRoutes);
  // Requester-owned ticket activity; this plugin has a separate principal guard
  // and an encapsulated no-store response boundary.
  server.register(portalRoutes);
  // Local user management is available to the hosted workspace owner.
  server.register(userRoutes);
  server.register(hostedStaffInvitationRoutes);
  server.register(hostedSupportGrantFeedRoutes);
  // Interface preferences (read by all authed users; written by admins).
  server.register(uiSettingsRoutes);
  server.register(portalSettingsRoutes);
  server.register(feedbackSettingsRoutes);
  // Admin: console overview + audit-log viewer.
  server.register(adminRoutes);

  // CRM: companies + contacts + company rollups
  server.register(companyRoutes);

  // Core local-DB routes (tickets, notes, history)
  server.register(ticketRoutes);
  server.register(hostedSupportRoutes);
  // Ticket attachments (upload/download/delete; local-disk or S3 storage)
  server.register(attachmentRoutes);
  server.register(attachmentUploadRoutes, { portal: false });
  server.register(attachmentUploadRoutes, { portal: true, prefix: '/portal' });
  // Per-user notifications (bell badge + center)
  server.register(notificationRoutes);
  // SLA policies (admin CRUD) — drives ticket response/resolution deadlines
  server.register(slaRoutes);
  // Labels (managed tags) + ticket tag/untag
  server.register(labelRoutes);
  server.register(checklistRoutes);
  // Teams (queues/groups) — ticket routing + membership
  server.register(teamRoutes);
  server.register(projectRoutes);
  // Custom ticket field definitions (values ride on Ticket.customFields)
  server.register(customFieldRoutes);
  // Automation rules (when/if/then; includes SLA escalations)
  server.register(automationRoutes);
  // Saved ticket views (personal + shared filter sets)
  server.register(savedViewRoutes);
  // Knowledge base: staff browse/authoring + published portal-safe search/read.
  server.register(kbRoutes);
  // Time / "My Day" — the signed-in user's logged time for a day
  server.register(timeRoutes);
  // Manager reporting + TIME day/ticket drill-downs over the 2.7 fact spine.
  server.register(reportRoutes);
  if (!config.hostedWorkspaceId) {
    server.register(oauthRoutes);
    server.register(apiTokenRoutes);
    server.register(integrationRoutes);
    server.register(deviceRoutes);
    server.register(probeRoutes);
    server.register(scriptRoutes);
    server.register(mailConfigRoutes);
    server.register(cwRoutes);
    server.register(syncRoutes);
    server.register(syncScopeRoutes);
    server.register(connectionRoutes);
    server.register(mcpRoutes);
    server.register(wsRoutes);
  }
  // Outbound ticket email is tenant-bounded by the deployment's relay policy.
  server.register(mailRoutes);
  // Health check
  server.register(pingRoutes);
}
