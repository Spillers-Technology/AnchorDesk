import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { workerConfig } from './workerConfig.js';
import { compareDecimal, grantProjectionJson, isDecimal } from './grantRevision.js';

type Job = { id: string; workspace_id: string };
type GrantItem = { issuer: string; subject: string; enabled: boolean; revision: string };
type GrantPage = { workspace_id: string; items: GrantItem[]; next_cursor: string; has_more: boolean };
type Workspace = {
  id: string; name: string; ownerIssuer: string; ownerSubject: string;
  handoffTokenCiphertext: string | null; grantReadTokenCiphertext: string | null;
};
const prisma = new PrismaClient({ datasources: { db: { url: workerConfig.databaseUrl } } });
const encryptionKey = Buffer.from(workerConfig.credentialEncryptionKey, 'hex');
const leaseMs = 900_000;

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
async function requestJson<T>(url: string, token: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error(`upstream_http_${response.status}`);
  const text = await response.text();
  return (text ? JSON.parse(text) : {}) as T;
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

async function process(job: Job): Promise<void> {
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
  const expectedOrigin = `https://${uuid}.${workerConfig.workspaceHostSuffix}`;
  if (provisioned.workspace_id !== uuid || provisioned.ready !== true || provisioned.origin !== expectedOrigin) {
    throw new Error('deployer_not_ready');
  }

  const flyWorkspace = await requestJson<{ organization_id?: string; endpoint_limit?: number }>(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { name: workspace.name },
  );
  if (!flyWorkspace.organization_id || flyWorkspace.endpoint_limit !== 5) throw new Error('flyw8t_contract_mismatch');

  await requestJson<unknown>(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}/owner`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { issuer: workspace.ownerIssuer, subject: workspace.ownerSubject, revision: 1 },
  );
  await requestJson<unknown>(
    `${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${uuid}/ticket-handoff-credential`,
    workerConfig.flyw8tProvisioningToken,
    'PUT',
    { token: credentials.handoff, revision: 1 },
  );
  await requestJson<unknown>(
    `${workerConfig.deployerUrl}/internal/v1/workspaces/${uuid}/credentials`,
    workerConfig.deployerToken,
    'PUT',
    { flyw8t_handoff_token: credentials.handoff, hosted_support_grant_read_token: credentials.grantRead },
  );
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

async function syncGrantFeed(workspace: Workspace & { anchordeskOrigin: string | null }): Promise<void> {
  if (!workspace.anchordeskOrigin) return;
  const credentials = await ensureCredentials(workspace);
  const state = await prisma.supportGrantFeed.upsert({
    where: { workspaceId: workspace.id }, create: { workspaceId: workspace.id, cursor: '0' }, update: {},
  });
  if (state.nextPollAt > new Date()) return;
  let cursor = state.cursor;
  for (let pageCount = 0; pageCount < 20; pageCount += 1) {
    const url = new URL(`http://backend.freelancer-${workspace.id}.svc.cluster.local:8060/internal/hosted/v1/support-grants`);
    url.searchParams.set('after', cursor);
    url.searchParams.set('limit', '100');
    const response = await fetch(url, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${credentials.grantRead}` },
    });
    if (!response.ok) throw new Error(`grant_feed_http_${response.status}`);
    const payload = await response.json() as GrantPage;
    if (payload.workspace_id !== workspace.id || !Array.isArray(payload.items) || payload.items.length > 100 ||
        !isDecimal(payload.next_cursor) || typeof payload.has_more !== 'boolean') {
      throw new Error('grant_feed_contract_invalid');
    }
    if (compareDecimal(payload.next_cursor, cursor) < 0 ||
        ((payload.has_more || payload.items.length > 0) && compareDecimal(payload.next_cursor, cursor) === 0)) throw new Error('grant_feed_cursor_not_advancing');
    const seenRevisions = new Map<string, string>();
    for (const item of payload.items) {
      if (!item || typeof item.issuer !== 'string' || item.issuer !== workspace.ownerIssuer || item.issuer.length < 1 || item.issuer.length > 1000 ||
          typeof item.subject !== 'string' || item.subject.length < 1 || item.subject.length > 255 ||
          typeof item.enabled !== 'boolean' || !isDecimal(item.revision) || BigInt(item.revision) <= 0n) {
        throw new Error('grant_feed_item_invalid');
      }
      const key = `${item.issuer}\u0000${item.subject}`;
      const previous = seenRevisions.get(key);
      if (previous !== undefined && compareDecimal(item.revision, previous) <= 0) throw new Error('grant_feed_revision_not_increasing');
      seenRevisions.set(key, item.revision);
    }
    await prisma.$transaction(async (tx) => {
      for (const item of payload.items) {
        const latest = await tx.supportGrantOutbox.findFirst({
          where: { workspaceId: workspace.id, issuer: item.issuer, subject: item.subject },
          orderBy: { sequence: 'desc' }, select: { revision: true },
        });
        if (latest && compareDecimal(item.revision, latest.revision) < 0) throw new Error('grant_feed_revision_regressed');
        const existing = await tx.supportGrantOutbox.findUnique({
          where: { workspaceId_issuer_subject_revision: { workspaceId: workspace.id, issuer: item.issuer, subject: item.subject, revision: item.revision } },
          select: { enabled: true },
        });
        if (existing && existing.enabled !== item.enabled) throw new Error('grant_revision_conflict');
        if (!existing) await tx.supportGrantOutbox.create({ data: { workspaceId: workspace.id, ...item } });
      }
      // Advancing the cursor is safe only after every item in the page is durably queued.
      await tx.supportGrantFeed.update({
        where: { workspaceId: workspace.id },
        data: { cursor: payload.next_cursor, nextPollAt: new Date(Date.now() + (payload.has_more ? 0 : 30_000)), attempts: 0, lastError: null },
      });
    });
    cursor = payload.next_cursor;
    if (!payload.has_more) return;
  }
}

async function reconcileGrantQueue(): Promise<void> {
  // Global sequential delivery preserves each feed's increasing revisions and makes
  // delayed enable retries unable to overtake a newer revoke in this worker.
  for (;;) {
    const next = await prisma.supportGrantOutbox.findFirst({
      where: { state: { in: ['pending', 'retry'] }, availableAt: { lte: new Date() } },
      orderBy: { sequence: 'asc' },
      include: { workspace: { select: { id: true } } },
    });
    if (!next) return;
    const lowerPending = await prisma.supportGrantOutbox.findFirst({
      where: { workspaceId: next.workspaceId, issuer: next.issuer, subject: next.subject, state: { in: ['pending', 'retry'] } },
      orderBy: { createdAt: 'asc' }, select: { id: true, revision: true },
    });
    if (lowerPending?.id !== next.id) return;
    try {
      const rawBody = grantProjectionJson(next.issuer, next.subject, next.enabled, next.revision);
      const response = await fetch(`${workerConfig.flyw8tApiUrl}/api/hosted/v1/workspaces/${next.workspaceId}/screen-view-grant`, {
        method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { authorization: `Bearer ${workerConfig.flyw8tProvisioningToken}`, 'content-type': 'application/json' },
        body: rawBody,
      });
      if (!response.ok) throw new Error(`grant_projection_http_${response.status}`);
      await prisma.supportGrantOutbox.update({ where: { id: next.id }, data: { state: 'complete', lastError: null } });
    } catch (error) {
      const attempts = next.attempts + 1;
      const delay = Math.min(3_600_000, 5_000 * 2 ** Math.min(attempts - 1, 10));
      const safeError = error instanceof Error && /^[a-z0-9_:-]{1,80}$/i.test(error.message) ? error.message : 'grant_projection_failed';
      await prisma.supportGrantOutbox.update({ where: { id: next.id }, data: { state: 'retry', attempts, availableAt: new Date(Date.now() + delay), lastError: safeError } });
      return;
    }
  }
}

async function recordGrantFeedFailure(workspaceId: string, error: unknown): Promise<void> {
  const state = await prisma.supportGrantFeed.upsert({
    where: { workspaceId }, create: { workspaceId, cursor: '0' }, update: {},
  });
  const attempts = state.attempts + 1;
  const delay = Math.min(3_600_000, 5_000 * 2 ** Math.min(attempts - 1, 10));
  const safeError = error instanceof Error && /^[a-z0-9_:-]{1,80}$/i.test(error.message) ? error.message : 'grant_feed_failed';
  await prisma.supportGrantFeed.update({ where: { workspaceId }, data: { attempts, nextPollAt: new Date(Date.now() + delay), lastError: safeError } });
}

async function syncReadyWorkspaces(): Promise<void> {
  const workspaces = await prisma.hostedWorkspace.findMany({ where: { status: 'ready' } });
  for (const workspace of workspaces) {
    try { await syncGrantFeed(workspace); }
    catch (error) {
      console.error(JSON.stringify({ event: 'grant_feed_retry', workspace_id: workspace.id }));
      await recordGrantFeedFailure(workspace.id, error);
    }
  }
  await reconcileGrantQueue();
}

async function tick(): Promise<void> {
  const job = await claim();
  if (job) {
    try { await process(job); }
    catch (error) {
      console.error(JSON.stringify({ event: 'workspace_provision_retry', workspace_id: job.workspace_id }));
      await retry(job, error);
    }
  }
  await syncReadyWorkspaces();
}

async function main() {
  console.log(JSON.stringify({ event: 'workspace_worker_started', interval_ms: workerConfig.intervalMs }));
  for (;;) {
    await tick();
    await new Promise((resolve) => setTimeout(resolve, workerConfig.intervalMs));
  }
}
main().catch((error) => { console.error(JSON.stringify({ event: 'workspace_worker_failed', type: error?.name ?? 'Error' })); process.exitCode = 1; });
