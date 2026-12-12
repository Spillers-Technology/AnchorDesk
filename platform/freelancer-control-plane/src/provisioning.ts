import { createHmac, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { deployerConfig as cfg } from './deployerConfig.js';

type Owner = { issuer: string; subject: string };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function derive(workspaceId: string, purpose: string): string {
  return createHmac('sha256', Buffer.from(cfg.secretDerivationKey, 'hex')).update(`${workspaceId}:${purpose}`).digest('base64url');
}
function deriveHex(workspaceId: string, purpose: string): string {
  return createHmac('sha256', Buffer.from(cfg.secretDerivationKey, 'hex')).update(`${workspaceId}:${purpose}`).digest('hex');
}
function namespaceFor(id: string): string { return `freelancer-${id}`; }
function appSlug(id: string): string { return `ws-${id}`; }
function workspaceOrigin(id: string): string { return `https://${id}.${cfg.workspaceHostSuffix}`; }
function strictRedirect(id: string): string { return `${workspaceOrigin(id)}/api/auth/oidc/callback`; }
function safeJson(value: unknown): string { return JSON.stringify(value); }

async function run(binary: string, args: string[], cwd?: string, stdin?: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const childEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: '/tmp', KUBERNETES_SERVICE_HOST: process.env.KUBERNETES_SERVICE_HOST, KUBERNETES_SERVICE_PORT: process.env.KUBERNETES_SERVICE_PORT };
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
    child.stdin.on('error', () => child.kill());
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

async function provisionOidc(workspaceId: string, callback: string): Promise<{ clientId: string; clientSecret: string }> {
  const slug = appSlug(workspaceId);
  const clientId = workspaceId;
  const clientSecret = derive(workspaceId, 'oidc-client');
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
    const bound = await authentikRequest<{ client_id: string }>(`/providers/oauth2/${providerId}/`, 'GET');
    if (bound.client_id !== clientId) throw new Error('authentik_provider_conflict');
    await authentikRequest(`/providers/oauth2/${providerId}/`, 'PUT', providerPayload);
    await authentikRequest(`/core/applications/${slug}/`, 'PUT', { name: `Freelancer workspace ${workspaceId}`, slug, provider: providerId, policy_engine_mode: 'all', meta_hide: true });
  }
  return { clientId, clientSecret };
}

async function workspaceManifests(directory: string, id: string, owner: Owner, client: { clientId: string; clientSecret: string }): Promise<{ directory: string; origin: string }> {
  const origin = workspaceOrigin(id);
  const discovery = `${cfg.discoveryBase}/${appSlug(id)}/.well-known/openid-configuration`;
  await cp(cfg.templateDir, directory, { recursive: true });
  let kustomization = await readFile(join(directory, 'kustomization.yaml'), 'utf8');
  if (!kustomization.includes('  - attachments-pvc.yaml') ||
      !(await readFile(join(directory, 'backend.yaml'), 'utf8')).includes('claimName: attachments')) {
    throw new Error('private_attachment_volume_required');
  }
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
      OIDC_ISSUER_URL: cfg.issuer,
      HOSTED_OIDC_DISCOVERY_URL: discovery,
      HOSTED_OIDC_REQUIRED_ACR: cfg.requiredAcr,
    },
  };
  await writeFile(join(directory, 'workspace-identity.yaml'), safeJson(identity));
  const password = derive(id, 'database-password');
  const databaseUrl = `postgresql://anchordesk:${encodeURIComponent(password)}@anchordesk-pg-rw:5432/anchordesk?schema=public`;
  const secrets = [
    { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'anchordesk-pg-app' }, type: 'kubernetes.io/basic-auth', stringData: { username: 'anchordesk', password } },
    { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'anchordesk-secrets' }, type: 'Opaque', stringData: {
      DATABASE_URL: databaseUrl,
      APP_BASE_URL: origin,
      AUTH_SESSION_SECRET: derive(id, 'session-secret'),
      ENCRYPTION_KEY: deriveHex(id, 'encryption-key'),
      OIDC_CLIENT_ID: client.clientId,
      OIDC_CLIENT_SECRET: client.clientSecret,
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
      // The backend rejects a partially configured handoff. Populate all four
      // optional keys together in the credential install step, after startup.
      const env = ['FLYW8T_HOSTED_API_URL', 'FLYW8T_HOSTED_PUBLIC_URL',
        'FLYW8T_HOSTED_HANDOFF_TOKEN', 'HOSTED_SUPPORT_GRANT_READ_TOKEN'].map(name => ({
        name, valueFrom: { secretKeyRef: { name: 'anchordesk-secrets', key: name, optional: true } },
      }));
      const patch = {
        apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'backend' },
        spec: { template: { spec: { containers: [{ name: 'backend', env }] } } },
      };
      await writeFile(join(directory, 'support-patch.yaml'), safeJson(patch));
      await writeFile(join(directory, 'kustomization.yaml'), kustomization + 'patches:\n  - path: support-patch.yaml\n');
    }
    await writeFile(path, text);
  }
  return { directory, origin };
}

export async function deployWorkspace(id: string, name: string, owner: Owner): Promise<{ workspace_id: string; origin: string; ready: true }> {
  if (!uuidPattern.test(id)) throw new Error('workspace_id_invalid');
  if (owner.issuer !== cfg.issuer || !owner.subject || owner.subject.length > 255) throw new Error('owner_identity_invalid');
  if (!name.trim() || name.trim().length > 80) throw new Error('workspace_name_invalid');
  // Never change a workspace's owner or regenerate its secrets after key rotation.
  const existing = await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'get', 'configmap', 'tenant-workspace', '--ignore-not-found', '-o', 'json']);
  if (existing.trim()) {
    const prior = JSON.parse(existing).data;
    if (prior?.WORKSPACE_ID !== id || prior.OWNER_ISSUER !== owner.issuer || prior.OWNER_SUBJECT !== owner.subject) {
      throw new Error('workspace_owner_conflict');
    }
  }
  const secret = await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'get', 'secret', 'anchordesk-secrets', '--ignore-not-found', '-o', 'json']);
  if (secret.trim() && JSON.parse(secret).data?.ENCRYPTION_KEY !== Buffer.from(deriveHex(id, 'encryption-key')).toString('base64')) {
    throw new Error('workspace_derivation_key_conflict');
  }
  const callback = strictRedirect(id);
  const client = await provisionOidc(id, callback);

  const directory = await mkdtemp(join(tmpdir(), 'freelancer-workspace-'));
  try {
    const rendered = await workspaceManifests(directory, id, owner, client);
    const manifest = cfg.kustomize === cfg.kubeCtl
      ? await run(cfg.kustomize, ['kustomize', rendered.directory], rendered.directory)
      : await run(cfg.kustomize, ['build', rendered.directory], rendered.directory);
    await run(cfg.kubeCtl, ['apply', '--server-side', '--field-manager=freelancer-deployer', '-f', '-'], undefined, manifest);
    await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'status', 'deployment/backend', '--timeout=300s']);
    await run(cfg.kubeCtl, ['-n', namespaceFor(id), 'rollout', 'status', 'deployment/web-client', '--timeout=300s']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  return { workspace_id: id, origin: workspaceOrigin(id), ready: true };
}

export async function installWorkspaceCredentials(id: string, handoffToken: string, grantToken: string): Promise<void> {
  if (!uuidPattern.test(id) || !handoffToken.startsWith('fw8ad_') || !grantToken.startsWith('adkgr_')) throw new Error('workspace_credentials_invalid');
  const patch = safeJson({ data: {
    FLYW8T_HOSTED_API_URL: Buffer.from(cfg.flyw8tApiUrl).toString('base64'),
    FLYW8T_HOSTED_PUBLIC_URL: Buffer.from(cfg.flyw8tPublicUrl).toString('base64'),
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
