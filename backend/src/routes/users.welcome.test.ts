import Fastify from 'fastify';
import type { User, UserRole } from '@prisma/client';
import { config } from '../config/config';
import * as users from '../repositories/userRepository';
import * as audit from '../repositories/auditRepository';
import { mailTransport } from '../services/mail/SmtpMailTransport';
import { userRoutes } from './users';

jest.mock('openid-client', () => ({}));
jest.mock('../repositories/userRepository', () => ({ findById: jest.fn() }));
jest.mock('../repositories/auditRepository', () => ({ record: jest.fn() }));
jest.mock('../services/mail/SmtpMailTransport', () => ({
  mailTransport: { isConfigured: jest.fn(), send: jest.fn() },
}));

const original = { appBaseUrl: config.appBaseUrl, hostedWorkspaceId: config.hostedWorkspaceId };
const user = {
  id: 42, displayName: 'Jo & <Team>', email: 'jo@example.test', username: 'jo', authProvider: 'local',
  isActive: true, passwordHash: 'private-hash', totpSecret: 'private-secret',
} as User;
const draft = { subject: 'Hello', message: 'Line one\n<img src=x> & two', expectedEmail: user.email, mode: 'send' };

async function post(body: object, role: UserRole = 'admin', id = '42') {
  const app = Fastify();
  app.addHook('onRequest', async req => {
    req.user = { id: 1, username: 'manager', displayName: null, email: null, role,
      authProvider: 'local', themePref: null, kanbanColumns: null };
    req.actorSub = 'manager';
  });
  app.register(userRoutes);
  try {
    return await app.inject({ method: 'POST', url: '/users/' + id + '/welcome-email', payload: body });
  } finally {
    await app.close();
  }
}

beforeEach(() => {
  jest.resetAllMocks();
  config.hostedWorkspaceId = null;
  config.appBaseUrl = 'https://desk.example.test';
  jest.mocked(users.findById).mockResolvedValue(user);
  jest.mocked(mailTransport.isConfigured).mockResolvedValue(true);
  jest.mocked(mailTransport.send).mockResolvedValue({ messageId: 'fixture' });
});
afterEach(() => { Object.assign(config, original); });

it('renders the actual HTML before sending, with escaped text and no account secrets', async () => {
  const preview = await post({ ...draft, mode: 'preview' });
  expect(preview.statusCode).toBe(200);
  expect(preview.headers['cache-control']).toBe('no-store');
  expect(mailTransport.send).not.toHaveBeenCalled();
  expect(audit.record).not.toHaveBeenCalled();
  const { html } = preview.json();
  expect(html).toContain('Jo &amp; &lt;Team&gt;');
  expect(html).toContain('Line one<br>&lt;img src=x&gt; &amp; two');
  expect(html).toContain('href="https://desk.example.test/"');
  expect((await post(draft)).statusCode).toBe(200);
  expect(mailTransport.send).toHaveBeenCalledTimes(1);
  const [mail] = jest.mocked(mailTransport.send).mock.calls[0];
  expect(mail).toEqual({ to: user.email, subject: 'Hello', html, text: expect.stringContaining(draft.message) });
  expect(JSON.stringify(mail)).not.toMatch(/private-hash|private-secret/);
  expect(audit.record).toHaveBeenCalledWith({
    entityType: 'user', entityId: 42, changedBy: 'manager', action: 'update', newValue: { welcomeEmail: 'requested' },
  });
});

it('limits the action to staff managers and gives SSO users the right instructions', async () => {
  expect((await post(draft, 'technician')).statusCode).toBe(403);
  expect((await post(draft, 'readonly')).statusCode).toBe(403);
  config.hostedWorkspaceId = 'fixture';
  expect((await post(draft)).statusCode).toBe(403);
  expect(users.findById).not.toHaveBeenCalled();
  jest.mocked(users.findById).mockResolvedValue({ ...user, authProvider: 'oidc' });
  const res = await post({ ...draft, mode: 'preview' }, 'workspace_owner');
  expect(res.json().html).toContain('single sign-on');
  expect(res.json().html).not.toContain('password');
  expect(mailTransport.send).not.toHaveBeenCalled();
});

it('rejects unsafe input, address changes, invalid ids and inactive accounts before sending', async () => {
  for (const change of [
    { subject: 'Hello\r\nBcc: x@example.org' }, { message: ' ' }, { message: 'x'.repeat(3001) },
    { mode: undefined }, { to: 'other@example.test' }, { expectedEmail: 'a@example.com,b@example.com' },
  ]) expect((await post({ ...draft, ...change })).statusCode).toBe(400);
  expect((await post(draft, 'admin', '42x')).statusCode).toBe(400);
  expect((await post({ ...draft, expectedEmail: 'other@example.test' })).statusCode).toBe(409);
  jest.mocked(users.findById).mockResolvedValueOnce({ ...user, isActive: false }).mockResolvedValueOnce(null);
  expect((await post(draft)).statusCode).toBe(409);
  expect((await post(draft)).statusCode).toBe(404);
  config.appBaseUrl = 'javascript:alert(1)';
  expect((await post(draft)).statusCode).toBe(503);
  expect(mailTransport.send).not.toHaveBeenCalled();
});

it('allows preview without SMTP and keeps relay errors private', async () => {
  jest.mocked(mailTransport.isConfigured).mockResolvedValue(false);
  expect((await post({ ...draft, mode: 'preview' })).json().configured).toBe(false);
  expect((await post(draft)).statusCode).toBe(503);
  expect(mailTransport.send).not.toHaveBeenCalled();
  jest.mocked(mailTransport.isConfigured).mockResolvedValue(true);
  jest.mocked(mailTransport.send).mockRejectedValue(new Error('relay credential error'));
  const res = await post(draft);
  expect(res.statusCode).toBe(502);
  expect(res.body).not.toContain('credential');
});
