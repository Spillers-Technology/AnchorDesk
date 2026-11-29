import fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import websocket from '@fastify/websocket';
import { voiceIntakeRoutes } from './routes/voiceIntake';
import { ticketRoutes } from './routes/tickets';
import { attachmentUploadRoutes } from './routes/attachmentUploads';
import { pruneExpiredUploads } from './services/attachmentUploads';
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
import { userRoutes } from './routes/users';
import { integrationRoutes } from './routes/integrations';
import { uiSettingsRoutes } from './routes/uiSettings';
import { portalSettingsRoutes } from './routes/portalSettings';
import { feedbackSettingsRoutes } from './routes/feedbackSettings';
import { adminRoutes } from './routes/admin';
import { companyRoutes } from './routes/companies';
import { registerAuthHook } from './middleware/auth';
import { bootstrapAuth } from './services/auth/bootstrap';
import { pruneExpiredSessions } from './services/auth/sessions';
import { pruneExpiredCodes } from './services/auth/oauthProvider';
import { pruneExpiredMagicLinks } from './services/auth/portalMagicLinks';
import { seedSettings } from './services/settingsService';
import { ensurePgExtras } from './db/pgExtras';
import { runDataMigrations } from './db/dataMigrations';
import { startScriptScheduler } from './services/scriptScheduler';
import { startImapScheduler } from './services/imapScheduler';
import { startSlaScheduler } from './services/slaScheduler';
import { startSyncScheduler } from './services/syncScheduler';
import { startNetVizSync } from './services/netvizSync';
import { initWsHub } from './services/realtime/wsHub';
import { initTicketEventSubscriber } from './services/realtime/ticketEventSubscriber';
import { initNotificationService } from './services/notificationService';
import { initAutomationService } from './services/automation/automationService';
import { teamRoutes } from './routes/teams';
import { projectRoutes } from './routes/projects';
import { customFieldRoutes } from './routes/customFields';
import { automationRoutes } from './routes/automations';
import { savedViewRoutes } from './routes/views';
import { kbRoutes } from './routes/kb';
import { reportRoutes } from './routes/reports';
import { config } from './config/config';
import { prisma } from './db/prisma';
import { backfillLegacyExternalRefs } from './repositories/deviceRepository';
import { recoverInterruptedRuns } from './repositories/syncRunRepository';

async function start() {
  const server = fastify({ logger: true });

  // Cookie parsing (session + signed OIDC transaction cookies) and urlencoded
  // body parsing (SAML ACS posts form-encoded). Registered BEFORE the auth hook
  // so request.cookies is populated when authentication runs.
  await server.register(cookie, { secret: config.sessionSecret });
  await server.register(formbody);

  // Rate limiting is opt-in (global:false) — only routes that set config.rateLimit
  // are throttled. Used to slow brute-force on the auth endpoints. Single-instance
  // in-memory store; swap to a shared store (e.g. Redis) if you scale to replicas.
  await server.register(rateLimit, { global: false });

  // Multipart uploads (ticket attachments). 25 MB per file; files are streamed
  // into the configured storage backend, not buffered to a temp dir by the plugin.
  await server.register(multipart, { limits: { fileSize: 25 * 1024 * 1024, files: 10 } });

  // WebSocket transport for live updates (notifications, ticket/SLA changes).
  // Routes opt in with { websocket: true }; the normal auth hook still runs on
  // the upgrade request so only authenticated users get a socket.
  await server.register(websocket);

  // Parse JSON request bodies. Body-less POSTs (e.g. /devices/sync, logout) often
  // still send `Content-Type: application/json` with an empty body — treat that as
  // no body instead of JSON.parse('') throwing "Unexpected end of JSON input".
  server.addContentTypeParser('application/json', { parseAs: 'string' }, function (_req, body, done) {
    const str = (body as string).trim();
    if (str === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(str));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  // Authentication + RBAC — runs on every request except public/exempt paths.
  await registerAuthHook(server);

  // Auth: login flows, session, self-service (public + authed endpoints).
  server.register(authRoutes);
  // Requester magic-link auth + scoped Contact sessions.
  server.register(portalAuthRoutes);
  server.register(portalRegistrationRoutes);
  // Requester-owned ticket activity; this plugin has a separate principal guard
  // and an encapsulated no-store response boundary.
  server.register(portalRoutes);
  // OAuth 2.0 authorization server for MCP clients (DCR + authorize + token).
  server.register(oauthRoutes);
  // Personal access tokens (self-service) — used by MCP / programmatic clients.
  server.register(apiTokenRoutes);
  // Admin: user management + auth settings (admin role required).
  server.register(userRoutes);
  // Admin: integrations (SMTP/CW/Tactical settings + IMAP mailboxes).
  server.register(integrationRoutes);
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
  server.register(voiceIntakeRoutes);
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
  // Devices (local-first asset records + ticket linking)
  server.register(deviceRoutes);
  // Probes (netviz scanner registration + inbound device ingest)
  server.register(probeRoutes);
  // Scripts / RMM (Tactical device sync + run/schedule scripts on devices)
  server.register(scriptRoutes);
  // Outbound mail (SMTP relay) — send from a ticket, mail status for admin
  server.register(mailRoutes);
  // Mail config: send-from identities + boilerplate templates
  server.register(mailConfigRoutes);
  // ConnectWise passthrough routes (auto-disabled when CWM_* env vars are absent)
  server.register(cwRoutes);
  // Sync management (trigger runs, view providers, view log)
  server.register(syncRoutes);
  server.register(syncScopeRoutes);
  server.register(connectionRoutes);
  // Health check
  server.register(pingRoutes);
  // MCP server — SSE transport at /mcp/sse, messages at /mcp/messages
  server.register(mcpRoutes);
  // WebSocket live-update channel at /ws
  server.register(wsRoutes);

  // Graceful shutdown — close HTTP server then disconnect Prisma
  const shutdown = async () => {
    await server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Upgrade legacy single-provider device identities before serving requests.
  const backfilledRefs = await backfillLegacyExternalRefs();
  if (backfilledRefs > 0) {
    server.log.info({ count: backfilledRefs }, 'Backfilled legacy device external references');
  }

  // Seed integration settings from env + hydrate runtime config. This runs
  // BEFORE data migrations: the 2.5 migration adopts settings-row credentials
  // into a Connection, and on a fresh env-only install that row does not exist
  // until seeding has happened — otherwise adoption would silently wait for the
  // next restart.
  // Sync-account adoption depends on the seeded row, and an incomplete
  // identity migration is unsafe to run against. Both are therefore startup
  // gates rather than warnings.
  await seedSettings();
  await runDataMigrations(server.log);

  // Correctness indexes run after data migrations so legacy rows are first
  // normalized/adopted. The external-ticket identity index is validated and
  // deliberately fails startup if unavailable; optional search indexes remain
  // best-effort inside ensurePgExtras.
  await ensurePgExtras(server.log);
  // This also proves the SyncRun schema is queryable before either manual or
  // scheduled sync can start. A failed recovery check is a startup failure, not
  // permission to run without trustworthy health records.
  const interruptedSyncRuns = await recoverInterruptedRuns();
  if (interruptedSyncRuns > 0) {
    server.log.warn({ count: interruptedSyncRuns }, 'Closed sync runs interrupted by a previous shutdown');
  }

  // First-boot auth bootstrap (create admin if users table empty).
  await bootstrapAuth(server.log).catch((err) => server.log.error({ err }, 'Auth bootstrap failed'));

  // Wire the WebSocket hub + notification service to the in-process event bus.
  initWsHub();
  initTicketEventSubscriber(server.log);
  initNotificationService();
  initAutomationService();

  // Do not accept manual sync/API traffic until schema extras, migrations,
  // interrupted-run recovery, and auth bootstrap have completed.
  await server.listen({ port: Number(config.serverPort), host: '0.0.0.0' });
  server.log.info(`anchordesk backend listening on :${config.serverPort}`);

  // Poll for due scheduled script jobs + inbound email-to-ticket.
  startScriptScheduler(server.log);
  startImapScheduler(server.log);
  // Evaluate SLA timers; emit at-risk / breach events to the live layer.
  startSlaScheduler(server.log);
  // Reconcile enabled external ticket providers (ConnectWise / Jira).
  startSyncScheduler(server.log);
  startNetVizSync(server.log);

  // Sweep expired sessions + spent OAuth auth codes hourly.
  setInterval(() => {
    pruneExpiredUploads().catch((err) => server.log.warn({ err }, 'Attachment upload cleanup failed'));
    pruneExpiredSessions().catch((err) => server.log.warn({ err }, 'Session prune failed'));
    pruneExpiredCodes().catch((err) => server.log.warn({ err }, 'OAuth code prune failed'));
    pruneExpiredMagicLinks().catch((err) =>
      server.log.warn({ err }, 'Portal magic-link prune failed')
    );
  }, 60 * 60 * 1000).unref();
}

start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
