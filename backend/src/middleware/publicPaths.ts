/**
 * The allowlist of paths that bypass authentication. Kept in its own
 * dependency-free module so it can be unit-tested without pulling in the
 * (ESM-only) OIDC stack — a route accidentally becoming public is a security
 * bug, so this guard is worth testing in isolation.
 */

// Public auth endpoints: login screen config + the login/callback handshakes.
// The MFA endpoints authorize via a signed pre-session cookie internally.
const PUBLIC_AUTH = [
  '/auth/config',
  // First-run setup: both endpoints refuse to act once any user exists.
  '/auth/setup-status',
  '/auth/setup',
  '/auth/login',
  '/auth/logout',
  '/auth/oidc/login',
  '/auth/oidc/callback',
  '/auth/oidc/invite',
  '/auth/oidc/invite/email-proof',
  '/auth/saml/login',
  '/auth/saml/callback',
  '/auth/saml/metadata',
  '/auth/mfa/verify',
  '/auth/mfa/setup',
  '/auth/mfa/enable',
];

const PUBLIC_PORTAL_AUTH = new Set([
  '/portal/auth/magic-link',
  '/portal/auth/verify',
  '/portal/register',
]);

// This private service route authenticates with its own read-only credential.
export const HOSTED_SUPPORT_GRANT_FEED_PATH = '/internal/hosted/v1/support-grants';

export function isPublic(url: string, method?: string): boolean {
  const path = url.split('?')[0];
  if (path === HOSTED_SUPPORT_GRANT_FEED_PATH) return true;
  if (path === '/ping' || path === '/ping/hosted-workspace' || path === '/ping/hosted-oidc') return true;
  if (path.startsWith('/probe/')) return true;
  if (path === '/.well-known/oauth-protected-resource') return true;
  if (path.startsWith('/.well-known/oauth-protected-resource/')) return true;
  // MCP OAuth authorization-server endpoints. These authenticate via the OAuth
  // handshake itself (register/token) or resolve the session cookie by hand and
  // bounce to login when absent (authorize) — so they bypass the blanket hook.
  if (path === '/.well-known/oauth-authorization-server') return true;
  if (path === '/oauth/register') return true;
  if (path === '/oauth/authorize') return true;
  if (path === '/oauth/token') return true;
  if (PUBLIC_PORTAL_AUTH.has(path)) {
    // Supplying a method is the runtime path; the optional form preserves the
    // dependency-free path checks used by existing unit tests.
    return method === undefined || method.toUpperCase() === 'POST';
  }
  if (method?.toUpperCase() === 'GET' && /^\/portal-profile-avatar\/[1-9]\d*\.[A-Za-z0-9_-]{43}$/.test(path)) {
    return true;
  }
  return PUBLIC_AUTH.includes(path);
}

/**
 * Positive allowlist for an authenticated Contact session.
 *
 * This is deliberately method + exact-path based rather than "/portal starts
 * with": a future staff/admin route cannot become requester-accessible merely
 * by being mounted nearby. Public endpoints remain public independently.
 */
export function isPortalSessionAllowed(method: string, url: string): boolean {
  const verb = method.toUpperCase();
  const parsed = new URL(url, 'http://anchordesk.invalid');
  const path = parsed.pathname;

  if (verb === 'GET' && path === '/portal/attachment-upload-policy') return true;
  const upload = /^\/portal\/tickets\/[1-9]\d*\/uploads(?:\/[0-9a-f-]{36}\/(complete|[1-9]\d*))?$/.exec(path);
  if (upload) return verb === (upload[1] && upload[1] !== 'complete' ? 'PUT' : 'POST');
  if (verb === 'GET' && path === '/portal/auth/me') return true;
  if (verb === 'POST' && path === '/portal/auth/logout') return true;
  if (
    verb === 'POST' &&
    (path === '/portal/auth/magic-link' ||
      path === '/portal/auth/verify' ||
      path === '/portal/register')
  ) {
    return true;
  }

  if (
    (verb === 'GET' || verb === 'POST') &&
    path === '/portal/tickets'
  ) {
    return true;
  }
  if (verb === 'GET' && /^\/portal\/tickets\/[1-9]\d*$/.test(path)) {
    return true;
  }
  if (
    verb === 'POST' &&
    /^\/portal\/tickets\/[1-9]\d*\/(?:comments|attachments|feedback|solve)$/.test(path)
  ) {
    return true;
  }
  if (
    verb === 'GET' &&
    /^\/portal\/attachments\/[1-9]\d*\/download$/.test(path)
  ) {
    return true;
  }
  // Public signed avatar URLs are also admissible with a requester cookie: an
  // <img> request naturally includes it, and the handler re-checks consent.
  if (
    verb === 'GET' &&
    /^\/portal-profile-avatar\/[1-9]\d*\.[A-Za-z0-9_-]{43}$/.test(path)
  ) {
    return true;
  }

  if (verb === 'GET' && path === '/kb/search') {
    // This is the only requester route outside /portal. Admit exactly the
    // published deflection contract so a future staff-only KB flag cannot be
    // smuggled through merely by also supplying visibility=portal.
    const keys = Array.from(parsed.searchParams.keys());
    if (keys.some((key) => !['q', 'visibility', 'limit'].includes(key))) {
      return false;
    }
    const query = parsed.searchParams.getAll('q');
    const visibility = parsed.searchParams.getAll('visibility');
    const limit = parsed.searchParams.getAll('limit');
    return (
      query.length === 1 &&
      query[0].trim().length > 0 &&
      query[0].length <= 500 &&
      visibility.length === 1 &&
      visibility[0] === 'portal' &&
      limit.length === 1 &&
      limit[0] === '5'
    );
  }
  return false;
}
