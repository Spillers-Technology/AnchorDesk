import { verifiedMailbox } from './admission.js';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import fastify, { FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import rateLimit from '@fastify/rate-limit';
import { landingPage, createWorkspacePage, workspacePage, capacityPage } from './pages.js';
import * as oidc from 'openid-client';
import { PrismaClient } from '@prisma/client';
import { config } from './config.js';
import { createWorkspaceForOwner, RegistrationClosedError, RegistrationFullError } from './registryService.js';

const prisma = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
const app = fastify({ logger: false, disableRequestLogging: true });
const sessionCookie = '__Host-freelancer_session';
const transactionCookie = '__Host-freelancer_oidc';
const SESSION_MS = 8 * 60 * 60 * 1000;
const OIDC_MS = 10 * 60 * 1000;

function sha256(value: string): string { return createHash('sha256').update(value).digest('hex'); }
function secureEqual(a: string, b: string): boolean {
  const left = Buffer.from(a); const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

let provider: oidc.Configuration;
async function getProvider(): Promise<oidc.Configuration> {
  if (!provider) {
    const discovered = await oidc.discovery(new URL(config.discoveryUrl), config.clientId, config.clientSecret, oidc.ClientSecretPost(config.clientSecret));
    const metadata = discovered.serverMetadata();
    if (metadata.issuer !== config.issuer) throw new Error('oidc_issuer_mismatch');
    for (const endpoint of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) {
      if (!endpoint || new URL(endpoint).origin !== new URL(config.issuer).origin) throw new Error('oidc_endpoint_mismatch');
    }
    oidc.enableNonRepudiationChecks(discovered);
    provider = discovered;
  }
  return provider;
}

app.addHook('onSend', async (_request, reply, payload) => {
  reply.header('Cache-Control', 'no-store');
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  return payload;
});
app.register(cookie, { secret: config.cookieSecret });
app.register(formbody);
app.register(rateLimit, { global: false });
app.get('/healthz', async () => ({ ok: true }));
const registrationOpen = config.slots.length > 0 && config.invitations.size > 0 && config.maxWorkspaces > 0 && config.enabledProviders.length > 0;
app.get('/', async (_request, reply) => reply.type('text/html').send(landingPage(registrationOpen, config.enabledProviders)));

app.get('/auth/start', { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (_request, reply) => {
  if (config.enabledProviders.length === 0) return reply.code(503).send({ error: 'identity_sources_unavailable' });
  const client = await getProvider();
  const verifier = oidc.randomPKCECodeVerifier();
  const challenge = await oidc.calculatePKCECodeChallenge(verifier);
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const authorization = oidc.buildAuthorizationUrl(client, {
    redirect_uri: config.callback,
    scope: 'openid profile email',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    nonce,
  });
  reply.setCookie(transactionCookie, JSON.stringify({ state, nonce, verifier, expires: Date.now() + OIDC_MS }), {
    signed: true, secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: OIDC_MS / 1000,
  });
  return reply.redirect(authorization.href);
});

app.get('/auth/callback', async (request, reply) => {
  const signed = request.unsignCookie(request.cookies[transactionCookie] ?? '');
  reply.clearCookie(transactionCookie, { path: '/' });
  if (!signed.valid || !signed.value) return reply.code(400).send({ error: 'invalid_login_transaction' });
  let transaction: { state: string; nonce: string; verifier: string; expires: number };
  try { transaction = JSON.parse(signed.value); } catch { return reply.code(400).send({ error: 'invalid_login_transaction' }); }
  if (!Number.isSafeInteger(transaction.expires) || transaction.expires <= Date.now()) return reply.code(400).send({ error: 'expired_login_transaction' });
  const queryState = (request.query as Record<string, unknown>).state;
  if (typeof queryState !== 'string' || !secureEqual(queryState, transaction.state)) return reply.code(400).send({ error: 'invalid_login_state' });

  try {
    const client = await getProvider();
    const currentUrl = new URL(request.raw.url ?? '/auth/callback', config.appOrigin);
    const tokens = await oidc.authorizationCodeGrant(client, currentUrl, {
      pkceCodeVerifier: transaction.verifier,
      expectedState: transaction.state,
      expectedNonce: transaction.nonce,
    });
    const claims = tokens.claims();
    if (!claims?.sub || claims.iss !== config.issuer) return reply.code(401).send({ error: 'invalid_identity' });
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.includes(config.clientId)) return reply.code(401).send({ error: 'invalid_audience' });
    const acr = typeof claims.acr === 'string' ? claims.acr : '';
    const amr = Array.isArray(claims.amr) ? claims.amr : [];
    if (!acr || acr !== config.requiredAcr || !amr.includes('mfa')) return reply.code(403).send({ error: 'mfa_required' });

    const mailbox = verifiedMailbox({ email: claims.email, email_verified: claims.email_verified });
    if (!mailbox) return reply.code(403).send({ error: 'verified_email_required' });
    const bearer = randomBytes(32).toString('base64url');
    await prisma.registrySession.create({ data: {
      tokenHash: sha256(bearer), verifiedMailbox: mailbox, issuer: claims.iss, subject: claims.sub,
      expiresAt: new Date(Date.now() + SESSION_MS),
    }, select: { id: true } });
    reply.setCookie(sessionCookie, bearer, { secure: true, httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_MS / 1000 });
    return reply.redirect('/workspace');
  } catch (error) {
    console.error(JSON.stringify({ event: 'oidc_callback_failed', type: error instanceof Error ? error.name : 'Error' }));
    return reply.code(401).send({ error: 'invalid_login_response' });
  }
});

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 80 && !/[\u0000-\u001f\u007f]/.test(value);
}

async function identityFromSession(request: FastifyRequest) {
  const bearer = request.cookies[sessionCookie];
  if (!bearer || bearer.length < 40) return null;
  const row = await prisma.registrySession.findUnique({
    where: { tokenHash: sha256(bearer) }, select: { id: true, issuer: true, subject: true, verifiedMailbox: true, expiresAt: true },
  });
  if (!row?.verifiedMailbox || row.expiresAt <= new Date()) return null;
  return { issuer: row.issuer, subject: row.subject, mailbox: row.verifiedMailbox };
}

app.get('/workspace', async (request, reply) => {
  const owner = await identityFromSession(request);
  if (!owner) return reply.code(401).send({ error: 'sign_in_required' });
  const workspace = await prisma.hostedWorkspace.findUnique({
    where: { ownerIssuer_ownerSubject: { ownerIssuer: owner.issuer, ownerSubject: owner.subject } }, select: { id: true, name: true, status: true, anchordeskOrigin: true },
  });
  if (!workspace) return reply.type('text/html').send(createWorkspacePage(registrationOpen && config.invitations.has(owner.mailbox)));
  return reply.type('text/html').send(workspacePage(workspace.name, workspace.status, workspace.status === 'ready' ? workspace.anchordeskOrigin ?? undefined : undefined));
});

app.post('/workspaces', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, bodyLimit: 2048 }, async (request, reply) => {
  const origin = request.headers.origin;
  if (origin !== config.appOrigin) return reply.code(403).send({ error: 'invalid_origin' });
  const owner = await identityFromSession(request);
  if (!owner) return reply.code(401).send({ error: 'sign_in_required' });
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body as object).some((key) => key !== 'name')) return reply.code(400).send({ error: 'invalid_request' });
  const { name } = body as { name?: unknown };
  if (!validName(name)) return reply.code(400).send({ error: 'invalid_name' });

  try {
    const workspace = await createWorkspaceForOwner(prisma, owner, name.trim(), {
      open: registrationOpen && config.invitations.has(owner.mailbox),
      invitation: owner.mailbox,
      maximum: config.maxWorkspaces, slots: config.slots,
    });
    if ((request.headers.accept ?? '').includes('application/json')) return reply.code(202).send({ id: workspace.id, name: workspace.name, status: workspace.status });
    return reply.code(303).redirect('/workspace');
  } catch (error) {
    if (error instanceof RegistrationClosedError) {
      if ((request.headers.accept ?? '').includes('text/html')) return reply.type('text/html').send(createWorkspacePage(false));
      return reply.code(503).send({ error: 'registration_closed' });
    }
    if (error instanceof RegistrationFullError) {
      if ((request.headers.accept ?? '').includes('text/html')) return reply.code(409).type('text/html').send(capacityPage());
      return reply.code(409).send({ error: 'beta_capacity_reached' });
    }
    console.error(JSON.stringify({ event: 'workspace_request_failed', type: error instanceof Error ? error.name : 'Error' }));
    return reply.code(500).send({ error: 'workspace_request_failed' });
  }
});


app.post('/auth/logout', async (request, reply) => {
  const origin = request.headers.origin;
  if (origin !== config.appOrigin) return reply.code(403).send({ error: 'invalid_origin' });
  const bearer = request.cookies[sessionCookie];
  if (bearer) await prisma.registrySession.deleteMany({ where: { tokenHash: sha256(bearer) } });
  reply.clearCookie(sessionCookie, { path: '/' });
  return reply.code(204).send();
});

async function main() {
  await app.listen({ host: '0.0.0.0', port: config.port });
}
main().catch((error) => { console.error(JSON.stringify({ event: 'registry_start_failed', type: error instanceof Error ? error.name : 'Error' })); process.exitCode = 1; });
