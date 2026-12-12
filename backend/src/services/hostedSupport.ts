import { config, hostedOidcEnabled } from '../config/config';
import { isPlainRecord } from '../util/objects';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STATES = new Set(['pending', 'waiting', 'authorizing', 'connecting', 'connected',
  'disconnecting', 'closed', 'expired', 'rejected', 'connection_failed', 'revoked']);

export const TERMINAL_SUPPORT_STATES = ['closed', 'expired', 'rejected', 'connection_failed', 'revoked'];

function baseUrl(raw: string) {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  return url && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash ? url : null;
}

export function hostedSupportConfig() {
  const { apiUrl, publicUrl, token } = config.hostedSupport;
  if (!apiUrl && !publicUrl && !token) return null;
  const api = baseUrl(apiUrl);
  const browser = baseUrl(publicUrl);
  if (!hostedOidcEnabled() || !api || !browser || browser.protocol !== 'https:' ||
      !(api.protocol === 'https:' || (api.protocol === 'http:' && api.hostname.endsWith('.svc.cluster.local'))) ||
      !/^fw8ad_[A-Za-z0-9_-]{32,}$/.test(token)) {
    throw new Error('Hosted support requires OIDC, a trusted Flyw8t API and browser origin, and a workspace handoff credential');
  }
  return { api, browser, token };
}

async function exchange(path: string, options: RequestInit): Promise<Record<string, unknown> & { handoffId: string }> {
  const settings = hostedSupportConfig();
  if (!settings) throw new Error('Hosted support is unavailable');
  const result = await fetch(new URL('/api/hosted/v1/workspaces/' + config.hostedWorkspaceId + '/ticket-handoffs' + path, settings.api), {
    ...options,
    headers: { authorization: 'Bearer ' + settings.token, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw new Error('Flyw8t handoff request failed');
  const data: unknown = await result.json();
  if (!isPlainRecord(data) || typeof data.handoff_id !== 'string' || !UUID.test(data.handoff_id)) {
    throw new Error('Invalid Flyw8t handoff response');
  }
  return { ...data, handoffId: data.handoff_id };
}

export async function createSupportHandoff(identity: { issuer: string; subject: string }, ticketRef: string) {
  const settings = hostedSupportConfig();
  if (!settings) throw new Error('Hosted support is unavailable');
  const data = await exchange('', { method: 'POST', body: JSON.stringify({ ...identity, ticket_ref: ticketRef }) });
  const path = '/support/handoff/' + data.handoffId;
  const expected = new URL(path, settings.browser).href;
  if (data.resume_url !== path && data.resume_url !== expected) throw new Error('Invalid Flyw8t resume URL');
  return { id: data.handoffId, resumeUrl: expected };
}

export async function readSupportHandoff(id: string) {
  if (!UUID.test(id)) throw new Error('Invalid handoff identifier');
  const data = await exchange('/' + id, { method: 'GET' });
  const { state, session_id: sessionId } = data;
  if (data.handoffId !== id || typeof state !== 'string' || !STATES.has(state) ||
      (sessionId !== null && (typeof sessionId !== 'string' || !UUID.test(sessionId)))) {
    throw new Error('Invalid Flyw8t handoff state');
  }
  return { state, sessionId };
}
