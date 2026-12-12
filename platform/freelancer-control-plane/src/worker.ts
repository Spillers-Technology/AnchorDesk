import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { workerConfig } from './workerConfig.js';
import { feedUrl, grantBody, parseGrantPage, requireNoContent } from './hostedContracts.js';

type Job = { id: string; workspace_id: string };
type Workspace = {
  id: string; name: string; ownerIssuer: string; ownerSubject: string;
  handoffTokenCiphertext: string | null; grantReadTokenCiphertext: string | null;
};
const prisma = new PrismaClient({ datasources: { db: { url: workerConfig.databaseUrl } } });
const encryptionKey = Buffer.from(workerConfig.credentialEncryptionKey, 'hex');
// Two deployments, an additional credential rollout and three platform writes.
const leaseMs = 25 * 60_000;

function encrypt(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}
function decrypt(encoded: string): string {
  const [ivText, tagText, ciphertext] = encoded.split('.');
  if (!ivText || !tagText || !ciphertext) throw new Error('credential_ciphertext_invalid');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}
function randomWorkspaceCredential(prefix: 'fw8ad_' | 'adkgr_'): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`;
}
async function write(url: string, token: string, method: string, body?: unknown): Promise<Response> {
  const response = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(url.startsWith(workerConfig.deployerUrl + '/') ? 11 * 60_000 : 20_000),
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`upstream_http_${response.status}`);
  return response;
}
async function requestJson<T>(...args: Parameters<typeof write>): Promise<T> {
  return await (await write(...args)).json() as T;
}
async function project(...args: Parameters<typeof write>): Promise<void> {
  await requireNoContent(await write(...args));
}

async function claim(): Promise<Job | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Job[]>`
      SELECT id, workspace_id FROM provisioning_outbox
      WHERE (state IN ('pending','retry') AND available_at <= now())
         OR (state = 'running' AND lease_until < now())
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED LIMIT 1`;
    const job = rows[0];
    if (!job) return null;
    await tx.$executeRaw`UPDATE provisioning_outbox SET state='running', lease_until=${new Date(Date.now() + leaseMs)}, attempts=attempts+1, updated_at=now() WHERE id=${job.id}::uuid`;
    return job;
  });
}

async function ensureCredentials(workspace: Workspace): Promise<{ handoff: string; grantRead: string }> {
  let handoffCiphertext = workspace.handoffTokenCiphertext;
  let grantReadCiphertext = workspace.grantReadTokenCiphertext;
  if (!handoffCiphertext || !grantReadCiphertext) {
    const handoff = randomWorkspaceCredential('fw8ad_');
    const grantRead = randomWorkspaceCredential('adkgr_');
    const updated = await prisma.hostedWorkspace.updateMany({
      where: { id: workspace.id, handoffTokenCiphertext: null, grantReadTokenCiphertext: null },
      data: { handoffTokenCiphertext: encrypt(handoff), grantReadTokenCiphertext: encrypt(grantRead) },
    });
    if (updated.count === 1) {
      handoffCiphertext = encrypt(handoff);
      grantReadCiphertext = encrypt(grantRead);
    } else {
      const latest = await prisma.hostedWorkspace.findUniqueOrThrow({ where: { id: workspace.id } });
      handoffCiphertext = latest.handoffTokenCiphertext;
      grantReadCiphertext = latest.grantReadTokenCiphertext;
    }
  }
  if (!handoffCiphertext || !grantReadCiphertext) throw new Error('workspace_credentials_missing');
  return { handoff: decrypt(handoffCiphertext), grantRead: decrypt(grantReadCiphertext) };
}

async function provision(job: Job): Promise<void> {
  const workspace = await prisma.hostedWorkspace.findUnique({ where: { id: job.workspace_id } }) as Workspace | null;
  if (!workspace) throw new Error('workspace_missing');
  await prisma.hostedWorkspace.update({ where: { id: workspace.id }, data: { status: 'provisioning' } });
  const credentials = await ensureCredentials(workspace);
  const uuid = workspace.id;

  const provisioned = await requestJson<{ workspace_id?: string; origin?: string; ready?: boolean }>(
    `${workerConfig.deployerUrl}/internal/v1/workspaces/${uuid}`,
    workerConfig.deployerToken,
    'PUT',
    { name: workspace.name, owner: { issuer: workspace.ownerIssuer, subject: workspace.ownerSubject } },
  );
  if (provisioned.workspace_id !== uuid || provisioned.ready !== true || !provisioned.origin || new URL(provisioned.origin).protocol !== 'https:') {
    throw new Error('deployer_not_ready');
  }

  const flyWorkspace = await requestJson<{ organization_id?: string; endpoint_limit?: number }>(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { name: workspace.name },
  );
  if (!flyWorkspace.organization_id || flyWorkspace.endpoint_limit !== 5) throw new Error('flyw8t_contract_mismatch');

  await project(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}/owner`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { issuer: workspace.ownerIssuer, subject: workspace.ownerSubject, revision: 1 },
  );
  await project(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}/ticket-handoff-credential`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { token: credentials.handoff, revision: 1 },
  );
  const installed = await requestJson<{ workspace_id?: string; installed?: boolean }>(
    `${workerConfig.deployerUrl}/internal/v1/workspaces/${uuid}/credentials`,
    workerConfig.deployerToken,
    'PUT',
    { flyw8t_handoff_token: credentials.handoff, hosted_support_grant_read_token: credentials.grantRead },
  );
  if (installed.workspace_id !== uuid || installed.installed !== true) throw new Error('workspace_credentials_not_installed');
  await prisma.$transaction([
    prisma.hostedWorkspace.update({ where: { id: uuid }, data: { status: 'ready', anchordeskOrigin: provisioned.origin, flyw8tOrganizationId: flyWorkspace.organization_id } }),
    prisma.provisioningOutbox.update({ where: { id: job.id }, data: { state: 'complete', leaseUntil: null, lastError: null } }),
  ]);
}

async function retry(job: Job, error: unknown): Promise<void> {
  const current = await prisma.provisioningOutbox.findUnique({ where: { id: job.id }, select: { attempts: true } });
  const attempts = current?.attempts ?? 1;
  const delay = Math.min(3_600_000, 5_000 * 2 ** Math.min(attempts - 1, 10));
  // Error messages are fixed codes/status values; response bodies and credentials are never persisted.
  const safeError = error instanceof Error && /^[a-z0-9_:-]{1,80}$/i.test(error.message) ? error.message : 'provisioning_failed';
  await prisma.provisioningOutbox.update({
    where: { id: job.id },
    data: { state: 'retry', leaseUntil: null, availableAt: new Date(Date.now() + delay), lastError: safeError },
  });
}

async function syncGrantFeed(workspace: Workspace): Promise<void> {
  const credentials = await ensureCredentials(workspace);
  const state = await prisma.supportGrantFeed.upsert({
    where: { workspaceId: workspace.id }, create: { workspaceId: workspace.id, cursor: '0' }, update: {},
  });
  let cursor = state.cursor;
  for (let pageCount = 0; pageCount < 20; pageCount += 1) {
    const url = feedUrl(workspace.id, cursor);
    const response = await fetch(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${credentials.grantRead}` },
    });
    if (!response.ok) throw new Error(`grant_feed_http_${response.status}`);
    const payload = parseGrantPage(await response.json(), workspace, cursor);
    if (!payload.items.length) return;
    await prisma.$transaction(async (tx) => {
      for (const item of payload.items) {
        const latest = await tx.supportGrantOutbox.findFirst({
          where: { workspaceId: workspace.id, issuer: item.issuer, subject: item.subject },
          orderBy: { sequence: 'desc' }, select: { revision: true },
        });
        if (latest && BigInt(item.revision) < BigInt(latest.revision)) throw new Error('grant_feed_revision_regressed');
        const existing = await tx.supportGrantOutbox.findUnique({
          where: { workspaceId_issuer_subject_revision: { workspaceId: workspace.id, issuer: item.issuer, subject: item.subject, revision: item.revision } },
          select: { enabled: true },
        });
        if (existing && existing.enabled !== item.enabled) throw new Error('grant_revision_conflict');
        if (!existing) await tx.supportGrantOutbox.create({ data: { workspaceId: workspace.id, ...item } });
      }
      // Advancing the cursor is safe only after every item in the page is durably queued.
      const advanced = await tx.supportGrantFeed.updateMany({
        where: { workspaceId: workspace.id, cursor }, data: { cursor: payload.next_cursor },
      });
      if (advanced.count !== 1) throw new Error('concurrent_feed_update');
    });
    cursor = payload.next_cursor;
    if (!payload.has_more) return;
  }
}

async function reconcileGrantQueue(): Promise<void> {
  // Supersede queued changes atomically when a newer decision exists. Never
  // retry an old enable before a known revoke. Flyw8t also fences stale writes.
  await prisma.$executeRaw`
    UPDATE support_grant_outbox AS older SET state = 'superseded', updated_at = now()
    WHERE older.state IN ('pending', 'retry') AND EXISTS (
      SELECT 1 FROM support_grant_outbox AS newer
      WHERE newer.workspace_id = older.workspace_id AND newer.issuer = older.issuer
        AND newer.subject = older.subject AND newer.sequence > older.sequence
    )`;
  const batch = await prisma.supportGrantOutbox.findMany({
    where: { state: { in: ['pending', 'retry'] }, availableAt: { lte: new Date() } },
    orderBy: { sequence: 'asc' }, take: 100,
  });
  for (const next of batch) {
    try {
      const rawBody = grantBody(next);
      const response = await fetch(`${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${next.workspaceId}/screen-view-grant`, {
        method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { authorization: `Bearer ${workerConfig.flyw8tProvisioningToken}`, 'content-type': 'application/json' },
        body: rawBody,
      });
      await requireNoContent(response);
      await prisma.supportGrantOutbox.update({ where: { id: next.id }, data: { state: 'complete', lastError: null } });
    } catch (error) {
      const attempts = next.attempts + 1;
      const delay = Math.min(3_600_000, 5_000 * 2 ** Math.min(attempts - 1, 10));
      const safeError = error instanceof Error && /^[a-z0-9_:-]{1,80}$/i.test(error.message) ? error.message : 'grant_projection_failed';
      await prisma.supportGrantOutbox.update({ where: { id: next.id }, data: { state: 'retry', attempts, availableAt: new Date(Date.now() + delay), lastError: safeError } });
    }
  }
}

async function syncReadyWorkspaces(): Promise<void> {
  const workspaces = await prisma.hostedWorkspace.findMany({ where: { status: 'ready' } });
  for (const workspace of workspaces) {
    try { await syncGrantFeed(workspace); }
    catch { console.error(JSON.stringify({ event: 'grant_feed_retry', workspace_id: workspace.id })); }
  }
  await reconcileGrantQueue();
}

async function provisionNext(): Promise<void> {
  const job = await claim();
  if (job) {
    try { await provision(job); }
    catch (error) {
      console.error(JSON.stringify({ event: 'workspace_provision_retry', workspace_id: job.workspace_id }));
      await retry(job, error);
    }
  }
}

// A slow Kubernetes rollout must not pause revocations for existing tenants.
async function loop(task: () => Promise<void>) {
  for (;;) {
    try { await task(); }
    catch { console.error(JSON.stringify({ event: 'worker_iteration_failed', task: task.name })); }
    await new Promise((resolve) => setTimeout(resolve, workerConfig.intervalMs));
  }
}

async function main() {
  console.log(JSON.stringify({ event: 'workspace_worker_started', interval_ms: workerConfig.intervalMs }));
  await Promise.all([loop(provisionNext), loop(syncReadyWorkspaces)]);
}
main().catch((error) => { console.error(JSON.stringify({ event: 'workspace_worker_failed', type: error?.name ?? 'Error' })); process.exitCode = 1; });
