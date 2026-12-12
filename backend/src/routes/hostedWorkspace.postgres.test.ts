import Fastify, { FastifyReply } from 'fastify';
import { config } from '../config/config';
import { prisma } from '../db/prisma';
import { registerAuthHook } from '../middleware/auth';
import { bootstrapHostedWorkspace, HOSTED_STAFF_LIMIT } from '../repositories/hostedWorkspaceRepository';
import * as userRepo from '../repositories/userRepository';
import * as oidcService from '../services/auth/oidcService';
import { mailTransport } from '../services/mail/SmtpMailTransport';
import { generateSessionToken, hashSessionToken, SESSION_COOKIE } from '../services/auth/sessions';
import { adminRoutes } from './admin';
import { authRoutes } from './auth';
import { HOSTED_SUPPORT_GRANT_FEED_PATH } from '../middleware/publicPaths';
import { hostedStaffInvitationRoutes } from './hostedStaffInvitations';
import { hostedSupportGrantFeedRoutes } from './hostedSupportGrantFeed';
import { mailRoutes } from './mail';
import { pingRoutes } from './ping';
import { userRoutes } from './users';

// Hosted local staging never contacts the external OIDC provider.
jest.mock('openid-client', () => ({}));
jest.mock('../services/auth/oidcService', () => ({
  completeLogin: jest.fn(),
  startLogin: jest.fn(async () => ({
    url: 'https://identity.example.test/authorize', state: 'state', nonce: 'nonce', codeVerifier: 'verifier',
  })),
}));
const oidcClaims = jest.mocked(oidcService.completeLogin);
const SIMULATED_SIGNED_TX = 'test-signed-transaction';

const suite = process.env.ANCHORDESK_POSTGRES_INTEGRATION === '1' ? describe : describe.skip;
const WORKSPACE = '98568efa-2152-4b93-a7cb-b0e198dff36f';
const OTHER_WORKSPACE = '189294a8-026b-4c91-8736-8836aaa24252';
const PREFIX = 'hosted-workspace-test-';
const RELAY_TOKEN = 'adkgr_' + 'A'.repeat(40);

suite('isolated hosted workspace', () => {
  const original = { ...config };
  const app = Fastify();
  let ownerId: number;
  let ownerCookie: Record<string, string>;
  const issuedTransactions = new Set<string>();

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
      hostedSupportGrantReadToken: RELAY_TOKEN,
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
    // Keep provider and cookie verification boundaries stubbed while the
    // route, session lookup, RBAC and seat mutations use real PostgreSQL.
    app.addHook('onRequest', async (request) => {
      const match = /(?:^|; )mt_session=([a-f0-9]+)(?:;|$)/.exec(request.headers.cookie ?? '');
      request.cookies = match ? { [SESSION_COOKIE]: match[1] } : {};
    });
    app.addHook('onRequest', async (request) => {
      const transaction = request.headers['x-test-oidc-tx'];
      if (typeof transaction === 'string') request.cookies.mt_oidc_tx = transaction;
      const emailProof = request.headers['x-test-staff-email-tx'];
      if (typeof emailProof === 'string') request.cookies.mt_staff_email_tx = emailProof;
    });
    app.decorateRequest('unsignCookie', (value: string) =>
      value === SIMULATED_SIGNED_TX
        ? { valid: true, renew: false, value: JSON.stringify({ state: 'state', nonce: 'nonce', codeVerifier: 'verifier' }) }
        : issuedTransactions.has(value)
          ? { valid: true, renew: false, value: decodeURIComponent(value) }
          : { valid: false, renew: false, value: null });
    app.decorateReply('clearCookie', function (this: FastifyReply) { return this; });
    app.decorateReply('setCookie', function (this: FastifyReply, name: string, value: string) {
      const encoded = encodeURIComponent(value);
      if (name === 'mt_oidc_tx' || name === 'mt_staff_email_tx') issuedTransactions.add(encoded);
      return this.header('set-cookie', name + '=' + encoded);
    });
    await registerAuthHook(app);
    await app.register(userRoutes);
    await app.register(authRoutes);
    await app.register(adminRoutes);
    await app.register(mailRoutes);
    await app.register(pingRoutes);
    await app.register(hostedSupportGrantFeedRoutes);
    await app.register(hostedStaffInvitationRoutes);
  });

  afterAll(async () => {
    await app.close();
    await prisma.hostedStaffInvitation.deleteMany({ where: { username: { startsWith: PREFIX } } });
    await prisma.hostedSupportGrant.deleteMany({ where: { issuer: config.hostedOwnerIssuer } });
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
  it('issues OIDC sessions only for exact approved identities with the required assurance', async () => {
    const issuer = config.hostedOwnerIssuer;
    const acr = 'mfa';
    const correct = { issuer, acr, amr: ['pwd', 'mfa'], subject: config.hostedOwnerSubject, username: 'new-username', email: 'owner@example.test' };
    Object.assign(config, {
      oidcIssuerUrl: issuer,
      oidcClientId: 'test-hosted-client',
      oidcClientSecret: 'test-hosted-secret',
      hostedOidcRequiredAcr: acr,
    });
    // CI shares one scratch schema. Touch only this fixture rather than
    // converting the other suites' local staff rows.
    await prisma.user.update({ where: { id: ownerId }, data: { authProvider: 'oidc', subject: correct.subject } });
    await prisma.session.deleteMany({ where: { userId: ownerId } });
    const callback = (claims: oidcService.OidcResult) => {
      oidcClaims.mockResolvedValueOnce(claims);
      return app.inject({
        url: '/auth/oidc/callback?code=simulated&state=state',
        headers: { 'x-test-oidc-tx': SIMULATED_SIGNED_TX },
      });
    };
    const userCount = await prisma.user.count();
    for (const claims of [
      { ...correct, subject: 'UnapprovedSubject' },
      { ...correct, issuer: issuer.slice(0, -1) },
      { ...correct, acr: undefined },
      { ...correct, amr: undefined },
      { ...correct, amr: ['pwd'] },
    ]) {
      const response = await callback(claims);
      expect(response.statusCode).toBe(403);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(await prisma.user.count()).toBe(userCount);
    expect(await prisma.session.count({ where: { userId: ownerId } })).toBe(0);
    expect((await app.inject({ url: '/auth/config' })).json()).toEqual({ local: false, oidc: true, saml: false });

    config.hostedOidcSocialProviders = ['google', 'unknown', 'microsoft'];
    expect((await app.inject({ url: '/auth/config' })).json().socialProviders).toEqual(['google', 'microsoft']);
    const cancelled = await app.inject({
      url: '/auth/oidc/callback?error=access_denied&state=state',
      headers: { 'x-test-oidc-tx': SIMULATED_SIGNED_TX },
    });
    expect(cancelled.headers.location).toBe(config.appBaseUrl + '/?authError=cancelled');
    expect(cancelled.headers['set-cookie']).toBeUndefined();
    expect(await prisma.session.count({ where: { userId: ownerId } })).toBe(0);

    const owner = await callback(correct);
    expect(owner.statusCode).toBe(302);
    expect(await prisma.session.count({ where: { userId: ownerId } })).toBe(1);
    ownerCookie = { [SESSION_COOKIE]: String(owner.headers['set-cookie']).split('=')[1] };

    const holder = await prisma.user.findUniqueOrThrow({ where: { username: PREFIX + 'occupant-1' } });
    expect((await update(holder.id, { isActive: false })).statusCode).toBe(200);
    const invited = await app.inject({
      method: 'POST', url: '/users', cookies: ownerCookie,
      payload: { username: PREFIX + 'guest', email: 'guest@example.test', oidcSubject: 'InvitedStaff' },
    });
    expect(invited.statusCode).toBe(201);
    expect(invited.json()).toMatchObject({ role: 'technician', authProvider: 'oidc', attendedScreenView: false });
    const id = invited.json().id as number;
    expect((await callback({ ...correct, subject: 'invitedStaff' })).statusCode).toBe(403);
    expect((await callback({ ...correct, subject: 'InvitedStaff' })).statusCode).toBe(302);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
    expect((await update(id, { isActive: false })).statusCode).toBe(200);
    expect((await callback({ ...correct, subject: 'InvitedStaff' })).statusCode).toBe(403);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
  }, 30_000);

  it('exposes credential-scoped, ordered desired grants and retains revocations for every staff change', async () => {
    const auth = { authorization: 'Bearer ' + RELAY_TOKEN };
    const changed = (subject: string) => prisma.hostedSupportGrant.findUniqueOrThrow({
      where: { issuer_subject: { issuer: config.hostedOwnerIssuer, subject } },
    });
    const view = (query = '') => app.inject({ url: HOSTED_SUPPORT_GRANT_FEED_PATH + query, headers: auth });
    expect((await app.inject({ url: HOSTED_SUPPORT_GRANT_FEED_PATH, cookies: ownerCookie })).statusCode).toBe(401);
    expect((await app.inject({ url: HOSTED_SUPPORT_GRANT_FEED_PATH, headers: { authorization: 'Bearer wrong' } })).statusCode).toBe(401);
    expect((await view('?after=9223372036854775808')).statusCode).toBe(400);

    expect((await update(ownerId, { attendedScreenView: true })).statusCode).toBe(200);
    const ownerEnabled = await changed('VerifiedOwner');
    expect(ownerEnabled.enabled).toBe(true);
    expect((await update(ownerId, { attendedScreenView: false })).statusCode).toBe(200);
    const ownerDisabled = await changed('VerifiedOwner');
    expect(ownerDisabled.enabled).toBe(false);
    expect(ownerDisabled.revision).toBeGreaterThan(ownerEnabled.revision);

    const staff = await prisma.user.findUniqueOrThrow({ where: { username: PREFIX + 'guest' } });
    expect((await update(staff.id, { isActive: true, attendedScreenView: true })).statusCode).toBe(200);
    const granted = await changed('InvitedStaff');
    expect(granted.enabled).toBe(true);
    expect((await update(staff.id, { role: 'readonly' })).statusCode).toBe(200);
    const downgraded = await changed('InvitedStaff');
    expect(downgraded.enabled).toBe(false);
    expect(downgraded.revision).toBeGreaterThan(granted.revision);

    expect((await update(staff.id, { role: 'technician', attendedScreenView: true })).statusCode).toBe(200);
    const reassigned = await changed('InvitedStaff');
    expect(reassigned.enabled).toBe(true);
    expect((await update(staff.id, { isActive: false })).statusCode).toBe(200);
    const deactivated = await changed('InvitedStaff');
    expect(deactivated.enabled).toBe(false);
    expect(deactivated.revision).toBeGreaterThan(reassigned.revision);

    expect((await update(staff.id, { isActive: true, attendedScreenView: true })).statusCode).toBe(200);
    const active = await changed('InvitedStaff');
    expect((await app.inject({ method: 'DELETE', url: '/users/' + staff.id, cookies: ownerCookie })).statusCode).toBe(204);
    const deleted = await changed('InvitedStaff');
    expect(deleted.enabled).toBe(false);
    expect(deleted.revision).toBeGreaterThan(active.revision);

    const first = (await view('?limit=1')).json();
    expect(first.workspace_id).toBe(WORKSPACE);
    expect(first.has_more).toBe(true);
    expect(first.items[0]).toEqual({
      issuer: config.hostedOwnerIssuer, subject: 'VerifiedOwner', enabled: false, revision: ownerDisabled.revision.toString(),
    });
    expect(first.next_cursor).toBe(ownerDisabled.revision.toString());
    const next = await view('?limit=1&after=' + first.next_cursor);
    expect(next.headers['cache-control']).toBe('no-store');
    expect(next.json()).toMatchObject({
      items: [{ subject: 'InvitedStaff', enabled: false, revision: deleted.revision.toString() }],
      next_cursor: deleted.revision.toString(),
      has_more: false,
    });
  }, 30_000);

  it('claims one staff seat for the verified invitation recipient and prevents duplicate, cross-recipient and cancelled claims', async () => {
    const issue = (suffix: string, email: string) => app.inject({
      method: 'POST', url: '/users/invitations', cookies: ownerCookie,
      payload: { username: PREFIX + suffix, displayName: suffix, email, role: 'technician' },
    });
    const start = (url: string) => app.inject({
      method: 'POST', url: '/auth/oidc/invite',
      payload: { token: new URLSearchParams(new URL(url).hash.slice(1)).get('staff-invite') },
    });
    const first = await issue('invited-one', 'owner@example.test');
    const second = await issue('invited-two', 'two@example.test');
    const revoked = await issue('cancelled', 'cancelled@example.test');
    expect(first.statusCode).toBe(201);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(second.statusCode).toBe(201);
    expect((await app.inject({
      method: 'DELETE', url: '/users/invitations/' + revoked.json().id, cookies: ownerCookie,
    })).statusCode).toBe(204);
    expect((await start(revoked.json().url)).statusCode).toBe(403);
    const activeBefore = await prisma.user.count({ where: { isActive: true } });
    expect(activeBefore).toBe(HOSTED_STAFF_LIMIT - 1);
    const starts = await Promise.all([start(first.json().url), start(second.json().url)]);
    expect(starts.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(starts[0].json().url).toBe('https://identity.example.test/authorize');
    const transactions = starts.map((response) => String(response.headers['set-cookie']).split('=')[1]);

    const identity = {
      issuer: config.hostedOwnerIssuer, acr: config.hostedOidcRequiredAcr, amr: ['mfa'],
      subject: 'VerifiedInviteOne', username: 'different-from-label', email: 'owner@example.test', emailVerified: true,
    };
    const contender = { ...identity, subject: 'VerifiedInviteTwo', email: 'two@example.test' };
    const claims = new Map<string, oidcService.OidcResult>([
      ['unverified', { ...identity, emailVerified: false }],
      ['wrong-recipient', { ...identity, email: 'other@example.test' }],
      ['first', identity],
      ['second', contender],
    ]);
    oidcClaims.mockImplementation(async (url) => claims.get(new URL(url).searchParams.get('code')!)!);
    const finish = (code: string, index: number) => app.inject({
      url: '/auth/oidc/callback?code=' + code + '&state=state',
      headers: { 'x-test-oidc-tx': transactions[index] },
    });
    expect((await finish('unverified', 0)).statusCode).toBe(403);
    expect((await finish('wrong-recipient', 0)).statusCode).toBe(403);
    expect(await prisma.user.count({ where: { isActive: true } })).toBe(activeBefore);

    const codes = ['first', 'second'];
    const results = await Promise.all(codes.map(finish));
    expect(results.map((response) => response.statusCode).sort()).toEqual([302, 409]);
    const accepted = results.findIndex((response) => response.statusCode === 302);
    expect((await finish(codes[accepted], accepted)).statusCode).toBe(403);
    expect(await prisma.user.count({ where: { isActive: true } })).toBe(HOSTED_STAFF_LIMIT);
    const winner = await prisma.user.findUniqueOrThrow({
      where: { authProvider_subject: { authProvider: 'oidc', subject: claims.get(codes[accepted])!.subject } },
    });
    expect(winner.id).not.toBe(ownerId);
    expect(winner.attendedScreenView).toBe(false);
    expect((await update(winner.id, { isActive: false })).statusCode).toBe(200);
    expect((await finish(codes[1 - accepted], 1 - accepted)).statusCode).toBe(302);
    expect((await prisma.user.findUniqueOrThrow({
      where: { authProvider_subject: { authProvider: 'oidc', subject: identity.subject } },
    })).email).toBe('owner@example.test');
  }, 30_000);

  it('sends a one-use challenge only to the stored recipient and requires the original signed-in browser', async () => {
    config.hostedStaffInviteEmailEnabled = true;
    const active = await prisma.user.findFirstOrThrow({
      where: { username: { startsWith: PREFIX + 'invited-' }, isActive: true },
    });
    expect((await update(active.id, { isActive: false })).statusCode).toBe(200);
    const rooms = await prisma.user.count({ where: { isActive: true } });
    const issue = await app.inject({
      method: 'POST', url: '/users/invitations', cookies: ownerCookie,
      payload: { username: PREFIX + 'email-proof', email: 'invited@example.test', role: 'technician' },
    });
    expect(issue.statusCode).toBe(201);
    const start = await app.inject({
      method: 'POST', url: '/auth/oidc/invite',
      payload: { token: new URLSearchParams(new URL(issue.json().url).hash.slice(1)).get('staff-invite') },
    });
    expect(start.statusCode).toBe(200);
    const txCookie = String(start.headers['set-cookie']).split('=')[1];
    oidcClaims.mockResolvedValue({
      issuer: config.hostedOwnerIssuer, acr: config.hostedOidcRequiredAcr, amr: ['mfa'],
      subject: 'MailVerifiedStaff', username: 'mail-verified',
      email: 'unverified-provider@example.test', emailVerified: false,
    });
    const callback = () => app.inject({
      url: '/auth/oidc/callback?code=mail-provider&state=state', headers: { 'x-test-oidc-tx': txCookie },
    });
    const configured = jest.spyOn(mailTransport, 'isConfigured').mockResolvedValue(false);
    const send = jest.spyOn(mailTransport, 'send').mockResolvedValue({ messageId: '<staff-invite@example.test>' });
    try {
      expect((await callback()).statusCode).toBe(403);
      expect(send).not.toHaveBeenCalled();
      configured.mockResolvedValue(true);
      const sent = await callback();
      expect(sent.statusCode).toBe(302);
      expect(sent.headers.location).toBe(config.appBaseUrl + '/?authError=invite-email-required');
      expect(await prisma.user.count({ where: { isActive: true } })).toBe(rooms);
      expect(send).toHaveBeenCalledTimes(1);
      const message = send.mock.calls[0][0];
      expect(message.to).toBe('invited@example.test');
      const token = /staff-proof=(adv_[a-f0-9]{64})/.exec(message.text ?? '')?.[1];
      expect(token).toBeDefined();
      const cookie = String(sent.headers['set-cookie']).split('=')[1];
      expect((await callback()).statusCode).toBe(403);
      expect(send).toHaveBeenCalledTimes(1);

      const redeem = (value: string | undefined, tx: string | undefined) => app.inject({
        method: 'POST', url: '/auth/oidc/invite/email-proof',
        ...(tx ? { headers: { 'x-test-staff-email-tx': tx } } : {}),
        payload: { token: value },
      });
      expect((await redeem(token, undefined)).statusCode).toBe(401);
      expect((await redeem('adv_' + '0'.repeat(64), cookie)).statusCode).toBe(403);
      const proof = await redeem(token, cookie);
      expect(proof.statusCode).toBe(200);
      expect(proof.json().user).toMatchObject({ email: 'invited@example.test', subject: 'MailVerifiedStaff', attendedScreenView: false });
      expect((await redeem(token, cookie)).statusCode).toBe(403);
    } finally {
      configured.mockRestore();
      send.mockRestore();
    }
  }, 30_000);

});
