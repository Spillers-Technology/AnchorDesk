import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createWorkspaceForOwner, RegistrationFullError } from '../dist/registryService.js';

const databaseUrl = process.env.TEST_REGISTRY_DATABASE_URL;

test('PostgreSQL workspace registration is identity scoped, idempotent, and capacity safe', {
  skip: !databaseUrl ? 'requires TEST_REGISTRY_DATABASE_URL and applied registry migrations' : false,
}, async () => {
  const dbUrl = new URL(databaseUrl);
  assert.match(dbUrl.pathname, /test/i, 'test database name must contain test');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomUUID();
  const issuer = 'https://id-beta.example.invalid/';
  const firstOwner = { issuer, subject: `google-sub-${suffix}` };
  const secondOwner = { issuer, subject: `microsoft-sub-${suffix}` };
  const thirdOwner = { issuer: 'https://other-idp.example.invalid/', subject: `google-sub-${suffix}` };
  const createdIds = [];
  try {
    await prisma.$connect();
    const first = await createWorkspaceForOwner(prisma, firstOwner, 'First tenant', { open: true, maximum: 100_000 });
    createdIds.push(first.id);
    const retry = await createWorkspaceForOwner(prisma, firstOwner, 'Changed retry name', { open: true, maximum: 100_000 });
    assert.equal(retry.id, first.id);
    assert.equal(retry.name, 'First tenant');
    assert.equal(await prisma.provisioningOutbox.count({ where: { workspaceId: first.id } }), 1);

    const retryOwner = { issuer, subject: `concurrent-retry-${suffix}` };
    const concurrentRetries = await Promise.all([
      createWorkspaceForOwner(prisma, retryOwner, 'Concurrent retry A', { open: true, maximum: 100_000 }),
      createWorkspaceForOwner(prisma, retryOwner, 'Concurrent retry B', { open: true, maximum: 100_000 }),
    ]);
    createdIds.push(concurrentRetries[0].id);
    assert.equal(concurrentRetries[0].id, concurrentRetries[1].id);
    assert.equal(await prisma.provisioningOutbox.count({ where: { workspaceId: concurrentRetries[0].id } }), 1);

    const second = await createWorkspaceForOwner(prisma, secondOwner, 'Second tenant', { open: true, maximum: 100_000 });
    const third = await createWorkspaceForOwner(prisma, thirdOwner, 'Third tenant', { open: true, maximum: 100_000 });
    createdIds.push(second.id, third.id);
    assert.equal(new Set([first.id, second.id, third.id]).size, 3);
    assert.notEqual(firstOwner.subject, secondOwner.subject);
    assert.notEqual(firstOwner.issuer, thirdOwner.issuer);

    const longRevision = '900719925474099312345678901234567890';
    await prisma.supportGrantFeed.createMany({ data: [first, second].map((workspace) => ({ workspaceId: workspace.id, cursor: '17' })) });
    await prisma.supportGrantOutbox.createMany({ data: [
      { workspaceId: first.id, issuer, subject: `technician-a-${suffix}`, enabled: true, revision: longRevision },
      { workspaceId: first.id, issuer, subject: `technician-a-${suffix}`, enabled: false, revision: '900719925474099312345678901234567891' },
      { workspaceId: second.id, issuer, subject: `technician-b-${suffix}`, enabled: false, revision: longRevision },
    ] });
    const firstGrants = await prisma.supportGrantOutbox.findMany({ where: { workspaceId: first.id }, orderBy: { sequence: 'asc' } });
    const secondGrants = await prisma.supportGrantOutbox.findMany({ where: { workspaceId: second.id } });
    assert.equal(firstGrants.length, 2);
    assert.equal(firstGrants[0].revision, longRevision);
    assert.equal(firstGrants[1].enabled, false, 'revocation tombstones remain durable');
    assert.equal(secondGrants.length, 1);
    assert.notEqual(firstGrants[0].workspaceId, secondGrants[0].workspaceId);

    const baseline = await prisma.hostedWorkspace.count();
    const contenders = [
      { issuer, subject: `cap-a-${suffix}` },
      { issuer, subject: `cap-b-${suffix}` },
    ];
    const outcomes = await Promise.allSettled(contenders.map((owner, index) =>
      createWorkspaceForOwner(prisma, owner, `Capacity ${index}`, { open: true, maximum: baseline + 1 }),
    ));
    const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const denied = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason instanceof RegistrationFullError);
    assert.equal(winners.length, 1, 'only one owner may consume the last slot');
    assert.equal(denied.length, 1, 'the other owner must receive the capacity error');
    createdIds.push(winners[0].value.id);
  } finally {
    if (createdIds.length) await prisma.hostedWorkspace.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.$disconnect();
  }
});
