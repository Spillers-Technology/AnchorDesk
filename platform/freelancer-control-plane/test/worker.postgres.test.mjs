import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createWorkspaceForOwner } from '../dist/registryService.js';

const url = process.env.TEST_REGISTRY_DATABASE_URL;

test('two tenants provision independently and a revoke supersedes an undelivered grant', { skip: !url }, async t => {
  assert.equal(new URL(url).pathname, '/registry_test', 'requires the isolated CI database');
  const db = new PrismaClient({ datasources: { db: { url } } });
  assert.equal(await db.hostedWorkspace.count(), 0);
  Object.assign(process.env, {
    WORKER_REGISTRY_DATABASE_URL: url, REGISTRY_CREDENTIAL_ENCRYPTION_KEY: 'ab'.repeat(32),
    WORKSPACE_HOST_SUFFIX: 'workspaces.invalid', DEPLOYER_URL: 'https://deploy.invalid', DEPLOYER_API_TOKEN: 'd'.repeat(40),
    FLYW8T_HOSTED_API_URL: 'https://fly.invalid', FLYW8T_HOSTED_PROVISIONING_TOKEN: 'fly-test',
  });
  const worker = await import('../dist/worker.js');
  const ids = [];
  t.after(async () => {
    await db.hostedWorkspace.deleteMany({ where: { id: { in: ids } } });
    await worker.disconnectWorker();
    await db.$disconnect();
  });
  const slots = Array.from({ length: 4 }, () => randomUUID());
  const issuer = 'https://id.invalid/';
  for (const subject of ['first', 'second']) {
    const workspace = await createWorkspaceForOwner(db, { issuer, subject }, subject, { slots, invitation: (subject === 'first' ? 'a' : 'b').repeat(64), open: true, maximum: 2 });
    ids.push(workspace.id);
  }
  let failOnce = true;
  const organizations = new Map();
  const credentials = new Map();
  const installed = new Map();
  const projected = [];
  let rev = 1;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const dest = new URL(input);
    const id = ids.find(value => dest.href.includes(value));
    assert.ok(id);
    const body = init.body && JSON.parse(init.body);
    if (dest.host === 'deploy.invalid') {
      assert.equal(init.headers.authorization, 'Bearer ' + 'd'.repeat(40));
      if (dest.pathname.endsWith('/credentials')) {
        assert.equal(body.flyw8t_handoff_token, credentials.get(id));
        if (failOnce) {
          failOnce = false;
          return new Response(null, { status: 503 });
        }
        installed.set(id, body.hosted_support_grant_read_token);
        return Response.json({ workspace_id: id, installed: true });
      }
      return Response.json({ workspace_id: id, ready: true, origin: `https://${id}.workspaces.invalid` });
    }
    if (dest.host === 'fly.invalid') {
      assert.equal(init.headers.authorization, 'Bearer fly-test');
      if (dest.pathname.endsWith('/' + id)) {
        if (!organizations.has(id)) organizations.set(id, randomUUID());
        return Response.json({ organization_id: organizations.get(id), endpoint_limit: 5 });
      }
      if (dest.pathname.endsWith('/ticket-handoff-credential')) credentials.set(id, body.token);
      if (dest.pathname.endsWith('/screen-view-grant')) {
        projected.push([id, body.enabled, body.revision]);
        if (id === ids[0] && rev === 1) return new Response(null, { status: 503 });
      }
      return new Response(null, { status: 204 });
    }
    assert.equal(dest.host, `backend.freelancer-${id}.svc.cluster.local:8060`);
    assert.equal(init.headers.authorization, 'Bearer ' + installed.get(id));
    const after = dest.searchParams.get('after');
    const revision = id === ids[0] ? String(rev) : '1';
    const items = after === revision ? [] : [{ issuer, subject: 'staff', enabled: revision === '1', revision }];
    return Response.json({ workspace_id: id, items, next_cursor: revision, has_more: false });
  });
  await worker.provisionNext();
  const firstAttempt = [...credentials.entries()][0];
  assert.equal(await db.provisioningOutbox.count({ where: { state: 'retry' } }), 1);
  assert.equal(await db.hostedWorkspace.count({ where: { status: 'ready' } }), 0);
  await worker.disconnectWorker();
  await db.provisioningOutbox.updateMany({ where: { state: 'retry' }, data: { availableAt: new Date(0) } });
  await worker.provisionNext();
  await worker.provisionNext();
  assert.equal(credentials.get(firstAttempt[0]), firstAttempt[1]);
  assert.equal(await db.provisioningOutbox.count({ where: { state: 'complete' } }), 2);
  assert.equal(organizations.size, 2);
  assert.equal(await db.hostedWorkspace.count({ where: { status: 'ready' } }), 2);
  assert.equal(new Set(credentials.values()).size, 2);
  assert.equal(new Set(installed.values()).size, 2);
  await worker.syncReadyWorkspaces();
  assert.equal(projected.length, 2);
  rev = 2;
  await worker.syncReadyWorkspaces();
  assert.deepEqual(projected.slice(2), [[ids[0], false, 2]]);
  assert.equal(await db.supportGrantOutbox.count({ where: { state: 'superseded' } }), 1);
  assert.equal(await db.supportGrantOutbox.count({ where: { state: 'complete' } }), 2);
});
