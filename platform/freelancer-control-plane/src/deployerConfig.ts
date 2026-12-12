const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${key}`);
  return value;
};
const issuer = required('OIDC_ISSUER_URL');
if (!issuer.startsWith('https://') || new URL(issuer).pathname !== '/' || new URL(issuer).search || new URL(issuer).hash) throw new Error('OIDC_ISSUER_URL must be a canonical HTTPS issuer root');
const secretDerivationKey = required('DEPLOYER_SECRET_DERIVATION_KEY');
if (!/^[a-f0-9]{64}$/i.test(secretDerivationKey)) throw new Error('DEPLOYER_SECRET_DERIVATION_KEY must be 32 bytes in hex');
const backendImage = required('ANCHORDESK_BACKEND_IMAGE');
const webImage = required('ANCHORDESK_WEB_IMAGE');
for (const image of [backendImage, webImage]) if (!/^[a-zA-Z0-9.:_/-]+@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('Hosted AnchorDesk images must be digest pinned');
const suffix = required('WORKSPACE_HOST_SUFFIX').replace(/^\.|\.$/g, '').toLowerCase();
if (!/^[a-z0-9.-]+$/.test(suffix)) throw new Error('WORKSPACE_HOST_SUFFIX is invalid');

export const deployerConfig = {
  bind: process.env.DEPLOYER_BIND ?? '0.0.0.0',
  port: Number.parseInt(process.env.DEPLOYER_PORT ?? '8080', 10),
  apiToken: required('DEPLOYER_API_TOKEN'),
  issuer,
  discoveryBase: required('HOSTED_OIDC_DISCOVERY_BASE').replace(/\/$/, ''),
  requiredAcr: required('OIDC_REQUIRED_ACR'),
  workspaceHostSuffix: suffix,
  flyw8tApiUrl: required('FLYW8T_HOSTED_API_URL'),
  flyw8tPublicUrl: required('FLYW8T_HOSTED_PUBLIC_URL'),
  backendImage,
  webImage,
  templateDir: required('WORKSPACE_TEMPLATE_DIR'),
  ingressClass: process.env.WORKSPACE_INGRESS_CLASS ?? 'nginx',
  clusterIssuer: required('WORKSPACE_CLUSTER_ISSUER'),
  kubeCtl: process.env.KUBECTL_BIN ?? 'kubectl',
  kustomize: process.env.KUSTOMIZE_BIN ?? 'kubectl',
  authentikUrl: required('AUTHENTIK_API_URL').replace(/\/$/, ''),
  authentikToken: required('AUTHENTIK_API_TOKEN'),
  authentikAuthFlow: required('AUTHENTIK_AUTHENTICATION_FLOW'),
  authentikAuthorizationFlow: required('AUTHENTIK_AUTHORIZATION_FLOW'),
  authentikInvalidationFlow: required('AUTHENTIK_INVALIDATION_FLOW'),
  authentikSigningKey: required('AUTHENTIK_SIGNING_KEY'),
  authentikPropertyMappings: required('AUTHENTIK_OIDC_PROPERTY_MAPPING_IDS').split(',').map((v) => v.trim()).filter(Boolean),
  secretDerivationKey,
  assetProvisionerUrl: required('ASSET_PROVISIONER_URL').replace(/\/$/, ''),
  assetProvisionerToken: required('ASSET_PROVISIONER_TOKEN'),
};
if (new URL(deployerConfig.flyw8tPublicUrl).protocol !== 'https:') throw new Error('FLYW8T_HOSTED_PUBLIC_URL must use HTTPS');
if (new URL(deployerConfig.discoveryBase).origin !== new URL(issuer).origin || new URL(deployerConfig.discoveryBase).pathname !== '/application/o') throw new Error('Hosted OIDC discovery must use the canonical issuer provider path');
if (new URL(deployerConfig.authentikUrl).origin !== new URL(issuer).origin || new URL(deployerConfig.authentikUrl).pathname !== '/') throw new Error('Authentik API must use the isolated beta issuer host');
if (new URL(deployerConfig.assetProvisionerUrl).protocol !== 'https:' && !new URL(deployerConfig.assetProvisionerUrl).hostname.endsWith('.svc.cluster.local')) throw new Error('Attachment provisioner must use HTTPS or private cluster DNS');
if (new URL(deployerConfig.flyw8tApiUrl).protocol !== 'https:' && new URL(deployerConfig.flyw8tApiUrl).hostname !== 'flyw8t.flyw8t-beta.svc.cluster.local') throw new Error('Flyw8t API must use HTTPS or the private beta service');
if (deployerConfig.authentikPropertyMappings.length < 3 || deployerConfig.authentikPropertyMappings.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) throw new Error('OIDC provider requires openid, profile and email property mapping UUIDs');
for (const flow of [deployerConfig.authentikAuthFlow, deployerConfig.authentikAuthorizationFlow, deployerConfig.authentikInvalidationFlow, deployerConfig.authentikSigningKey]) if (!/^[0-9a-f-]{36}$/i.test(flow)) throw new Error('Authentik flow and signing key values must be UUIDs');
