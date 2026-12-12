import { readInvitations, workspaceSlots } from './admission.js';
const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${key}`);
  return value;
};

const issuer = required('OIDC_ISSUER_URL');
const callback = required('FREELANCER_REGISTRY_REDIRECT_URI');
const appOrigin = required('APP_ORIGIN');
if (new URL(issuer).protocol !== 'https:' || new URL(callback).protocol !== 'https:' || new URL(appOrigin).protocol !== 'https:') {
  throw new Error('Registry issuer, callback and app origin must use HTTPS');
}
if (new URL(issuer).pathname !== '/' || new URL(issuer).search || new URL(issuer).hash ||
    new URL(appOrigin).origin !== appOrigin || new URL(appOrigin).pathname !== '/' ||
    new URL(callback).origin !== appOrigin || new URL(callback).pathname !== '/auth/callback' || new URL(callback).search || new URL(callback).hash) {
  throw new Error('Registry callback must be the exact same-origin /auth/callback URI');
}

const limitText = process.env.MAX_HOSTED_WORKSPACES ?? '0';
if (!/^(0|[1-9][0-9]{0,2})$/.test(limitText)) throw new Error('MAX_HOSTED_WORKSPACES must be a nonnegative integer no greater than 999');
const limit = Number(limitText);

const discoveryUrl = required('OIDC_DISCOVERY_URL');
if (new URL(discoveryUrl).origin !== new URL(issuer).origin ||
    new URL(discoveryUrl).pathname !== '/application/o/freelancer-registry/.well-known/openid-configuration' ||
    new URL(discoveryUrl).search || new URL(discoveryUrl).hash) {
  throw new Error('OIDC discovery must use the canonical issuer host and a provider discovery URL');
}
const enabledProviders = [...new Set((process.env.OIDC_ENABLED_SOURCES ?? '').split(',').map((source) => source.trim().toLowerCase()).filter(Boolean))];
if (enabledProviders.some((source) => source !== 'google' && source !== 'microsoft')) throw new Error('OIDC_ENABLED_SOURCES allows only google and microsoft');

const clientId = required('OIDC_CLIENT_ID');
if (clientId !== 'freelancer-registry') throw new Error('OIDC_CLIENT_ID must match the static beta relying party');
const cookieSecret = required('REGISTRY_COOKIE_SECRET');
if (Buffer.byteLength(cookieSecret) < 32) throw new Error('REGISTRY_COOKIE_SECRET must contain at least 32 bytes');

export const config = {
  issuer,
  discoveryUrl,
  enabledProviders,
  clientId,
  clientSecret: required('OIDC_CLIENT_SECRET'),
  requiredAcr: required('OIDC_REQUIRED_ACR'),
  callback,
  appOrigin,
  cookieSecret,
  databaseUrl: required('PUBLIC_REGISTRY_DATABASE_URL'),
  slots: workspaceSlots(process.env.WORKSPACE_IDS ?? ''),
  invitations: readInvitations(process.env.INVITED_MAILBOX_DIGESTS ?? ''),
  maxWorkspaces: limit,
  port: Number.parseInt(process.env.PORT ?? '8080', 10),
};
