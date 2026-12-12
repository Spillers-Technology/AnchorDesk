import { config } from '../config/config';
import { createSupportHandoff, hostedSupportConfig, readSupportHandoff } from './hostedSupport';

const workspace = 'fa339df6-de9f-4c4b-ae1b-d0d328c6e322';
const handoffId = 'af9dde41-ffc6-415c-a7cf-6b988f6507a2';
const path = '/support/handoff/' + handoffId;
const api = 'http://flyw8t.flyw8t-beta.svc.cluster.local:8080';
const origin = 'https://flyw8t.example.test';
const token = 'fw8ad_' + 'x'.repeat(40);
const issuer = 'https://identity.example.test/';
const identity = { issuer, subject: 'VerifiedTech' };
const initial = { ...config };

beforeEach(() => {
  Object.assign(config, { hostedWorkspaceId: workspace, oidcIssuerUrl: issuer, hostedSupport: { apiUrl: api, publicUrl: origin, token } });
});

afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(config, initial);
});

test('uses only the workspace API path and expected secure browser origin', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ handoff_id: handoffId, resume_url: path }));
  await expect(createSupportHandoff(identity, 'opaque-reference')).resolves.toEqual({ id: handoffId, resumeUrl: origin + path });
  const [url, options] = fetch.mock.calls[0];
  expect(String(url)).toBe(api + '/api/hosted/v1/workspaces/' + workspace + '/ticket-handoffs');
  expect(options).toMatchObject({
    method: 'POST',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + token },
    body: JSON.stringify({ ...identity, ticket_ref: 'opaque-reference' }),
  });
});

test('rejects a foreign resume URL and a mismatched handoff response', async () => {
  jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ handoff_id: handoffId, resume_url: 'https://other.example.test' + path }))
    .mockResolvedValueOnce(Response.json({ handoff_id: workspace, state: 'pending', session_id: null }));
  await expect(createSupportHandoff(identity, 'opaque-reference')).rejects.toThrow('Invalid Flyw8t resume URL');
  await expect(readSupportHandoff(handoffId)).rejects.toThrow('Invalid Flyw8t handoff state');
});

test('does not interpret a session reference as proof a screen is connected', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
    handoff_id: handoffId, state: 'waiting', session_id: workspace,
  }));
  await expect(readSupportHandoff(handoffId)).resolves.toEqual({ state: 'waiting', sessionId: workspace });
});

test('requires hosted OIDC and a scoped credential when configured', () => {
  config.hostedWorkspaceId = null;
  expect(() => hostedSupportConfig()).toThrow('Hosted support requires OIDC');
  config.hostedWorkspaceId = workspace;
  config.hostedSupport = { apiUrl: api, publicUrl: origin, token: 'platform-token' };
  expect(() => hostedSupportConfig()).toThrow('workspace handoff credential');
});
