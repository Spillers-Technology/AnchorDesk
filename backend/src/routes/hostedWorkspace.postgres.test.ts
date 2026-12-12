import Fastify from 'fastify';
import { config } from '../config/config';
import { prisma } from '../db/prisma';
import { registerAuthHook } from '../middleware/auth';
import { bootstrapHostedWorkspace, HOSTED_STAFF_LIMIT } from '../repositories/hostedWorkspaceRepository';
import * as userRepo from '../repositories/userRepository';
import { generateSessionToken, hashSessionToken, SESSION_COOKIE } from '../services/auth/sessions';
import { adminRoutes } from './admin';
import { authRoutes } from './auth';
import { mailRoutes } from './mail';
import { pingRoutes } from './ping';
import { userRoutes } from './users';

// Hosted local staging never contacts the external OIDC provider.
jest.mock('openid-client', () => ({}));

const suite = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;
const WORKSPACE = '98568efa-2152-4b93-a7cb-b0e198dff36f';
const OTHER_WORKSPACE = '189294a8-026b-4c91-8736-8836aaa24252';
const PREFIX = 'hosted-workspace-test-';

suite('isolated hosted workspace', () => {
  const original = { ...config };
  const app = Fastify();
  let ownerId: number;
  let ownerCookie: Record<string, string>;

  async function session(userId: number) {
    const token = generateSessionToken();
    await prisma.session.create({
      data: { userId, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 60_000) },
    });
    return { [SESSION_COOKIE]: token };
  }

  const add = (suffix: string, role = 'technician') => app.inject({
    method: 'POST', url: '/users', cookies: ownerCookie,
    payload: { username: PREFIX + suffix, email: suffix + '@example.test', password: 'staging test password', role },
  });

  const update = (id: number, payload: object, cookies = ownerCookie) =>
    app.inject({ method: 'PATCH', url: '/users/' + id, cookies, payload });

  beforeAll(async () => {
    Object.assign(config, {
      hostedWorkspaceId: WORKSPACE,
      hostedOwnerIssuer: 'https://identity.example.test/issuer/',
      hostedOwnerSubject: 'VerifiedOwner',
      appBaseUrl: 'https://helpdesk.example.test',
      sessionSecret: 'isolated-test-session-secret-value',
      encryptionKey: 'a'.repeat(64),
      authLocalEnabled: true,
      mfaRequired: true,
    });
    // The PostgreSQL CI runner shares its scratch schema between suites. Seed
    // the persisted binding without clearing fixtures belonging to other suites.
    const owner = await prisma.user.create({
      data: { username: PREFIX + 'owner', email: 'owner@example.test', role: 'workspace_owner' },
    });
    ownerId = owner.id;
    await prisma.hostedWorkspace.create({
      data: { id: WORKSPACE, ownerUserId: owner.id, ownerIssuer: config.hostedOwnerIssuer, ownerSubject: config.hostedOwnerSubject },
    });
    ownerCookie = await session(owner.id);
    // Fastify's cookie plugin loads an ESM dependency dynamically. Provision an
    // opaque cookie for the real session lookup without loading that plugin in Jest.
    app.addHook('onRequest', async (request) => {
      const match = /(?:^|; )mt_session=([a-f0-9]+)(?:;|$)/.exec(request.headers.cookie ?? '');
      request.cookies = match ? { [SESSION_COOKIE]: match[1] } : {};
    });
    await registerAuthHook(app);
    await app.register(userRoutes);
    await app.register(authRoutes);
    await app.register(adminRoutes);
    await app.register(mailRoutes);
    await app.register(pingRoutes);
  });

  afterAll(async () => {
    await app.close();
    Object.assign(config, original);
    await prisma.hostedWorkspace.deleteMany({ where: { id: WORKSPACE } });
    await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
    await prisma.$disconnect();
  });

  it('keeps hosted mode mandatory after binding and checks exact verified owner identity', async () => {
    const previousSecrets = { AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET, ENCRYPTION_KEY: process.env.ENCRYPTION_KEY };
    process.env.AUTH_SESSION_SECRET = config.sessionSecret;
    process.env.ENCRYPTION_KEY = config.encryptionKey;
    try {
      await expect(bootstrapHostedWorkspace()).resolves.toBeUndefined();
      config.hostedOwnerSubject = 'verifiedOwner';
      await expect(bootstrapHostedWorkspace()).rejects.toThrow('Hosted owner identity does not match');
      config.hostedOwnerSubject = 'VerifiedOwner';
      config.hostedWorkspaceId = OTHER_WORKSPACE;
      await expect(bootstrapHostedWorkspace()).rejects.toThrow('Hosted workspace does not match');
      config.hostedWorkspaceId = null;
      await expect(bootstrapHostedWorkspace()).rejects.toThrow('requires its original HOSTED_WORKSPACE_ID');
    } finally {
      config.hostedWorkspaceId = WORKSPACE;
      config.hostedOwnerSubject = 'VerifiedOwner';
      for (const [key, value] of Object.entries(previousSecrets)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('allows the owner to grant an active technician and keeps platform admin, SMTP and JIT outside the workspace', async () => {
    const ping = await app.inject({ url: '/ping/hosted-workspace' });
    expect(ping.statusCode).toBe(200);
    expect(ping.json()).toEqual({ hostedWorkspace: true });
    expect((await app.inject({ method: 'POST', url: '/auth/setup' })).statusCode).toBe(403);
    expect((await app.inject({ url: '/auth/oidc/callback' })).statusCode).toBe(404);
    await expect(userRepo.upsertSso({
      provider: 'oidc', username: PREFIX + 'unexpected', subject: 'unknown',
    })).rejects.toThrow('SSO is disabled');

    expect((await app.inject({ url: '/admin/overview', cookies: ownerCookie })).statusCode).toBe(403);
    expect((await app.inject({ url: '/auth/settings', cookies: ownerCookie })).statusCode).toBe(403);
    expect((await app.inject({ url: '/mail/status', cookies: ownerCookie })).json()).toEqual({ configured: false });
    expect((await app.inject({ method: 'POST', url: '/tickets/42/email', cookies: ownerCookie })).statusCode).toBe(403);
    expect((await add('admin', 'admin')).statusCode).toBe(400);
    expect((await update(ownerId, { isActive: false })).statusCode).toBe(400);
    const ownerMe = () => app.inject({ url: '/auth/me', cookies: ownerCookie });
    expect((await ownerMe()).json().user.attendedScreenView).toBe(false);
    expect((await update(ownerId, { attendedScreenView: true })).json().attendedScreenView).toBe(true);
    expect((await ownerMe()).json().user.attendedScreenView).toBe(true);
    expect((await update(ownerId, { attendedScreenView: false })).json().attendedScreenView).toBe(false);

    const created = await add('technician');
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ role: 'technician', attendedScreenView: false });
    const id = created.json().id as number;
    const cookies = await session(id);
    const me = () => app.inject({ url: '/auth/me', cookies });

    expect((await update(id, { attendedScreenView: true }, cookies)).statusCode).toBe(403);
    expect((await me()).json().user.attendedScreenView).toBe(false);
    expect((await update(id, { attendedScreenView: true })).json().attendedScreenView).toBe(true);
    expect((await me()).json().user.attendedScreenView).toBe(true);
    expect((await update(id, { role: 'readonly' })).json().attendedScreenView).toBe(false);
    expect((await update(id, { role: 'technician' })).json().attendedScreenView).toBe(false);
    expect((await update(id, { attendedScreenView: true })).statusCode).toBe(200);
    expect((await update(id, { isActive: false })).json().attendedScreenView).toBe(false);
    expect((await me()).statusCode).toBe(401);
    expect((await update(id, { isActive: true })).json().attendedScreenView).toBe(false);
  }, 30_000);

  it('serializes parallel creation and activation at the last available seat', async () => {
    const inactive = await prisma.user.create({
      data: { username: PREFIX + 'inactive', isActive: false },
    });
    const occupied = await prisma.user.count({ where: { isActive: true } });
    await prisma.user.createMany({
      data: Array.from({ length: HOSTED_STAFF_LIMIT - occupied - 1 }, (_, index) => ({
        username: PREFIX + 'occupant-' + index,
      })),
    });
    const attempts = await Promise.all([
      add('last-seat'),
      update(inactive.id, { isActive: true }),
    ]);
    expect(attempts.map((result) => result.statusCode).sort()).toEqual(
      attempts[0].statusCode === 201 ? [201, 409] : [200, 409],
    );
    expect(await prisma.user.count({ where: { isActive: true } })).toBe(HOSTED_STAFF_LIMIT);

    const holder = await prisma.user.findUniqueOrThrow({ where: { username: PREFIX + 'occupant-0' } });
    expect((await update(holder.id, { isActive: false })).statusCode).toBe(200);
    expect((await add('replacement')).statusCode).toBe(201);
    expect(await prisma.user.count({ where: { isActive: true } })).toBe(HOSTED_STAFF_LIMIT);
  }, 30_000);
});
