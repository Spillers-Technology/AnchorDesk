import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { deployerConfig as cfg } from './deployerConfig.js';

type Owner = { issuer: string; subject: string };
type AssetCredentials = { bucket: string; access_key_id: string; secret_access_key: string };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function namespaceFor(id: string): string { return `freelancer-${id}`; }
function appSlug(id: string): string { return `ws-${id}`; }
function workspaceOrigin(id: string): string { return `https://${id}.${cfg.workspaceHostSuffix}`; }
function strictRedirect(id: string): string { return `${workspaceOrigin(id)}/api/auth/oidc/callback`; }
function safeJson(value: unknown): string { return JSON.stringify(value); }

async function run(binary: string, args: string[], cwd?: string, stdin?: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const childEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: '/tmp' };
    const child = spawn(binary, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: childEnv });
    let stdout = ''; let settled = false;
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      if (!settled) { settled = true; reject(new Error('provisioning_command_timeout')); }
    }, 600_000);
    child.stdout.setEncoding('utf8'); child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', () => undefined);
    child.on('error', () => {
      clearTimeout(timeout);
      if (!settled) { settled = true; reject(new Error('provisioning_command_unavailable')); }
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      if (code === 0) resolve(stdout);
      else reject(new Error(`provisioning_command_failed_${code ?? 'unknown'}`));
    });
    child.stdin.end(stdin ?? '');
  });
}

async function authentikRequest<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(`${cfg.authentikUrl}/api/v3${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${cfg.authentikToken}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: safeJson(body) } : {}),
  });
  if (!response.ok) throw new Error(`authentik_http_${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
}

async function findProvider(clientId: string): Promise<{ pk?: number; id?: number } | null> {
  const url = `/providers/oauth2/?search=${encodeURIComponent(clientId)}`;
  const result = await authentikRequest<{ results?: Array<{ pk?: number; id?: number; client_id?: string }> }>(url, 'GET');
  return result.results?.find((item) => item.client_id === clientId) ?? null;
}

async function provisionOidc(workspaceId: string, callback: string, clientSecret: string): Promise<{ clientId: string; clientSecret: string }> {
  const slug = appSlug(workspaceId);
  const clientId = workspaceId;
  const providerPayload = {
    name: `Freelancer workspace ${workspaceId}`,
    authentication_flow: cfg.authentikAuthFlow,
    authorization_flow: cfg.authentikAuthorizationFlow,
    invalidation_flow: cfg.authentikInvalidationFlow,
    property_mappings: cfg.authentikPropertyMappings,
    client_type: 'confidential',
    grant_types: ['authorization_code'],
    client_id: clientId,
    client_secret: clientSecret,
    access_code_validity: 'minutes=2',
    access_token_validity: 'minutes=5',
    include_claims_in_id_token: true,
    signing_key: cfg.authentikSigningKey,
    redirect_uris: [{ matching_mode: 'strict', url: callback, redirect_uri_type: 'authorization' }],
    sub_mode: 'user_uuid',
    issuer_mode: 'global',
  };

  let app: { provider?: number | null } | null = null;
  try { app = await authentikRequest(`/core/applications/${slug}/`, 'GET'); }
  catch (error) { if (!(error instanceof Error) || !error.message.startsWith('authentik_http_404')) throw error; }
  let providerId = app?.provider ?? null;
  if (providerId === null) {
    let existing = await findProvider(clientId);
    if (existing) providerId = existing.pk ?? existing.id ?? null;
    if (providerId === null) {
      const created = await authentikRequest<{ pk?: number; id?: number }>('/providers/oauth2/', 'POST', providerPayload);
      providerId = created.pk ?? created.id ?? null;
    } else {
      await authentikRequest(`/providers/oauth2/${providerId}/`, 'PUT', providerPayload);
    }
    if (providerId === null) throw new Error('authentik_provider_id_missing');
    try {
      await authentikRequest('/core/applications/', 'POST', { name: `Freelancer workspace ${workspaceId}`, slug, provider: providerId, policy_engine_mode: 'all', meta_hide: true });
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('authentik_http_400')) throw error;
      // A concurrent retry may have created the stable application already.
      const recovered = await authentikRequest<{ provider?: number | null }>(`/core/applications/${slug}/`, 'GET');
      if (recovered.provider !== providerId) throw new Error('authentik_application_conflict');
    }
  } else {
    await authentikRequest(`/providers/oauth2/${providerId}/`, 'PUT', providerPayload);
    await authentikRequest(`/core/applications/${slug}/`, 'PUT', { name: `Freelancer workspace ${workspaceId}`, slug, provider: providerId, policy_engine_mode: 'all', meta_hide: true });
  }
  return { clientId, clientSecret };
}

async function provisionAssets(workspaceId: string): Promise<AssetCredentials> {
  const response = await fetch(`${cfg.assetProvisionerUrl}/internal/v1/workspaces/${workspaceId}`, {
    method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${cfg.assetProvisionerToken}`, 'content-type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`asset_provisioner_http_${response.status}`);
  const data = await response.json() as Partial<AssetCredentials>;
  if (data.bucket !== `anchordesk-${workspaceId}` || !data.access_key_id || !data.secret_access_key) throw new Error('asset_provisioner_contract_invalid');
  return data as AssetCredentials;
}

type PersistedTenantSecrets = {
  databasePassword: string;
  databaseUrl: string;
  appBaseUrl: string;
  authSessionSecret: string;
  encryptionKey: string;
  oidcClientId: string;
  oidcClientSecret: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
};

async function readSecretData(id: string, name: string): Promise<Record<string, string>> {
  const output = await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'get', 'secret', name, '--ignore-not-found=true', '-o', 'json']);
  if (!output.trim()) return {};
  const parsed = JSON.parse(output) as { data?: Record<string, string> };
  return Object.fromEntries(Object.entries(parsed.data ?? {}).map(([key, value]) => [key, Buffer.from(value, 'base64').toString('utf8')]));
}

async function ensureTenantSecrets(id: string, assets: AssetCredentials): Promise<PersistedTenantSecrets> {
  const [currentApp, currentDatabase] = await Promise.all([
    readSecretData(id, 'anchordesk-secrets'),
    readSecretData(id, 'anchordesk-pg-app'),
  ]);
  const databasePassword = currentApp.DATABASE_PASSWORD ?? currentDatabase.password ?? randomBytes(32).toString('base64url');
  if (currentDatabase.password && currentDatabase.password !== databasePassword) throw new Error('tenant_database_secret_conflict');
  const result: PersistedTenantSecrets = {
    databasePassword,
    databaseUrl: currentApp.DATABASE_URL ?? `postgresql://anchordesk:${encodeURIComponent(databasePassword)}@anchordesk-pg-rw:5432/anchordesk?schema=public`,
    appBaseUrl: currentApp.APP_BASE_URL ?? workspaceOrigin(id),
    authSessionSecret: currentApp.AUTH_SESSION_SECRET ?? randomBytes(32).toString('base64url'),
    encryptionKey: currentApp.ENCRYPTION_KEY ?? randomBytes(32).toString('hex'),
    oidcClientId: currentApp.OIDC_CLIENT_ID ?? id,
    oidcClientSecret: currentApp.OIDC_CLIENT_SECRET ?? randomBytes(32).toString('base64url'),
    s3AccessKeyId: assets.access_key_id,
    s3SecretAccessKey: assets.secret_access_key,
  };
  if (result.authSessionSecret.length < 32 || !/^[a-f0-9]{64}$/i.test(result.encryptionKey) ||
      result.oidcClientSecret.length < 32 || result.appBaseUrl !== workspaceOrigin(id) || result.oidcClientId !== id ||
      result.databaseUrl !== `postgresql://anchordesk:${encodeURIComponent(databasePassword)}@anchordesk-pg-rw:5432/anchordesk?schema=public`) {
    throw new Error('tenant_secret_identity_conflict');
  }
  return result;
}

async function workspaceManifests(id: string, name: string, owner: Owner, client: { clientId: string; clientSecret: string }, assets: AssetCredentials, secrets: PersistedTenantSecrets): Promise<{ directory: string; origin: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'freelancer-workspace-'));
  const origin = workspaceOrigin(id);
  const discovery = `${cfg.discoveryBase}/${appSlug(id)}/.well-known/openid-configuration`;
  await cp(cfg.templateDir, directory, { recursive: true });
  let kustomization = await readFile(join(directory, 'kustomization.yaml'), 'utf8');
  kustomization = kustomization.replace(/^namespace:.*$/m, `namespace: ${namespaceFor(id)}`);
  kustomization = `${kustomization.trimEnd()}\n  - secrets.yaml\n  - ingress.yaml\n`;
  await writeFile(join(directory, 'kustomization.yaml'), kustomization);
  await writeFile(join(directory, 'namespace.yaml'), safeJson({ apiVersion: 'v1', kind: 'Namespace', metadata: { name: namespaceFor(id), labels: { 'app.kubernetes.io/part-of': 'freelancer-beta', 'tenancy.spillerstech.us/class': 'disposable' } } }));
  const identity = {
    apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'tenant-workspace' },
    data: {
      WORKSPACE_ID: id,
      OWNER_ISSUER: owner.issuer,
      OWNER_SUBJECT: owner.subject,
      ATTACHMENT_BUCKET: assets.bucket,
      OIDC_ISSUER_URL: cfg.issuer,
      HOSTED_OIDC_DISCOVERY_URL: discovery,
      HOSTED_OIDC_REQUIRED_ACR: cfg.requiredAcr,
      FLYW8T_HOSTED_API_URL: cfg.flyw8tApiUrl,
      FLYW8T_HOSTED_PUBLIC_URL: cfg.flyw8tPublicUrl,
    },
  };
  await writeFile(join(directory, 'workspace-identity.yaml'), safeJson(identity));
  const secrets = [
    { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'anchordesk-pg-app' }, type: 'kubernetes.io/basic-auth', stringData: { username: 'anchordesk', password: secrets.databasePassword } },
    { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'anchordesk-secrets' }, type: 'Opaque', stringData: {
      DATABASE_URL: secrets.databaseUrl,
      DATABASE_PASSWORD: secrets.databasePassword,
      APP_BASE_URL: secrets.appBaseUrl,
      AUTH_SESSION_SECRET: secrets.authSessionSecret,
      ENCRYPTION_KEY: secrets.encryptionKey,
      OIDC_CLIENT_ID: client.clientId,
      OIDC_CLIENT_SECRET: client.clientSecret,
      S3_ACCESS_KEY_ID: secrets.s3AccessKeyId,
      S3_SECRET_ACCESS_KEY: secrets.s3SecretAccessKey,
    } },
  ];
  await writeFile(join(directory, 'secrets.yaml'), secrets.map(safeJson).join('\n---\n'));
  const ingress = {
    apiVersion: 'networking.k8s.io/v1', kind: 'Ingress', metadata: {
      name: 'anchordesk', annotations: { 'cert-manager.io/cluster-issuer': cfg.clusterIssuer },
    }, spec: {
      ingressClassName: cfg.ingressClass,
      tls: [{ hosts: [new URL(origin).hostname], secretName: 'anchordesk-tls' }],
      rules: [{ host: new URL(origin).hostname, http: { paths: [{ path: '/', pathType: 'Prefix', backend: { service: { name: 'web-client', port: { number: 80 } } } }] } }],
    },
  };
  await writeFile(join(directory, 'ingress.yaml'), safeJson(ingress));
  for (const filename of ['backend.yaml', 'web.yaml']) {
    const path = join(directory, filename);
    let text = await readFile(path, 'utf8');
    text = text.replace(/ghcr\.io\/spillers-technology\/anchordesk-backend:[^\s]+/g, cfg.backendImage);
    text = text.replace(/ghcr\.io\/spillers-technology\/anchordesk-web-client:[^\s]+/g, cfg.webImage);
    if (filename === 'backend.yaml') {
      const anchor = '            - name: DATABASE_URL\n';
      const optionalEnv = '            - name: FLYW8T_HOSTED_API_URL\n              valueFrom:\n                configMapKeyRef:\n                  name: tenant-workspace\n                  key: FLYW8T_HOSTED_API_URL\n            - name: FLYW8T_HOSTED_PUBLIC_URL\n              valueFrom:\n                configMapKeyRef:\n                  name: tenant-workspace\n                  key: FLYW8T_HOSTED_PUBLIC_URL\n            - name: FLYW8T_HOSTED_HANDOFF_TOKEN\n              valueFrom:\n                secretKeyRef:\n                  name: anchordesk-secrets\n                  key: FLYW8T_HOSTED_HANDOFF_TOKEN\n                  optional: true\n            - name: HOSTED_SUPPORT_GRANT_READ_TOKEN\n              valueFrom:\n                secretKeyRef:\n                  name: anchordesk-secrets\n                  key: HOSTED_SUPPORT_GRANT_READ_TOKEN\n                  optional: true\n';
      if (!text.includes(anchor)) throw new Error('tenant_backend_template_unexpected');
      text = text.replace(anchor, `${optionalEnv}${anchor}`);
    }
    await writeFile(path, text);
  }
  const originInNamespace = namespaceFor(id);
  if (originInNamespace !== `freelancer-${id}`) throw new Error('tenant_namespace_invalid');
  return { directory, origin };
}

export async function deployWorkspace(id: string, name: string, owner: Owner): Promise<{ workspace_id: string; origin: string; ready: true }> {
  if (!uuidPattern.test(id)) throw new Error('workspace_id_invalid');
  if (owner.issuer !== cfg.issuer || !owner.subject || owner.subject.length > 255) throw new Error('owner_identity_invalid');
  if (!name.trim() || name.trim().length > 80) throw new Error('workspace_name_invalid');
  const callback = strictRedirect(id);
  const namespace = safeJson({ apiVersion: 'v1', kind: 'Namespace', metadata: { name: namespaceFor(id), labels: { 'app.kubernetes.io/part-of': 'freelancer-beta', 'tenancy.spillerstech.us/class': 'disposable' } } });
  await run(cfg.kubeCtl, ['apply', '-f', '-'], undefined, namespace);
  const assets = await provisionAssets(id);
  const secrets = await ensureTenantSecrets(id, assets);
  const client = await provisionOidc(id, callback, secrets.oidcClientSecret);
  const rendered = await workspaceManifests(id, name.trim(), owner, client, assets, secrets);
  try {
    const manifest = cfg.kustomize === cfg.kubeCtl
      ? await run(cfg.kustomize, ['kustomize', rendered.directory], rendered.directory)
      : await run(cfg.kustomize, ['build', rendered.directory], rendered.directory);
    await run(cfg.kubeCtl, ['apply', '-f', '-'], undefined, manifest);
    await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'status', 'deployment/backend', '--timeout=300s']);
    await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'status', 'deployment/web-client', '--timeout=300s']);
  } finally {
    await rm(rendered.directory, { recursive: true, force: true });
  }
  return { workspace_id: id, origin: rendered.origin, ready: true };
}

export async function installWorkspaceCredentials(id: string, handoffToken: string, grantToken: string): Promise<void> {
  if (!uuidPattern.test(id) || !handoffToken.startsWith('fw8ad_') || !grantToken.startsWith('adkgr_')) throw new Error('workspace_credentials_invalid');
  const patch = safeJson({ data: {
    FLYW8T_HOSTED_HANDOFF_TOKEN: Buffer.from(handoffToken).toString('base64'),
    HOSTED_SUPPORT_GRANT_READ_TOKEN: Buffer.from(grantToken).toString('base64'),
  } });
  const patchFile = join(tmpdir(), `freelancer-secret-patch-${randomBytes(12).toString('hex')}.json`);
  const { writeFile: writeSecretPatch, chmod, unlink } = await import('node:fs/promises');
  try {
    await writeSecretPatch(patchFile, patch, { mode: 0o600, flag: 'wx' });
    await chmod(patchFile, 0o600);
    await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'patch', 'secret', 'anchordesk-secrets', '--type=merge', `--patch-file=${patchFile}`]);
  } finally {
    await unlink(patchFile).catch(() => undefined);
  }
  await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'restart', 'deployment/backend']);
  await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'status', 'deployment/backend', '--timeout=300s']);
}
