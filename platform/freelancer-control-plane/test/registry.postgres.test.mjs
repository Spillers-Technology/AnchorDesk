import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createWorkspaceForOwner, RegistrationFullError, RegistrationClosedError } from '../dist/registryService.js';

const databaseUrl = process.env.TEST_REGISTRY_DATABASE_URL;

test('PostgreSQL workspace registration is identity scoped, idempotent, and capacity safe', {
  skip: !databaseUrl ? 'requires TEST_REGISTRY_DATABASE_URL and applied registry migrations' : false,
}, async () => {
  const dbUrl = new URL(databaseUrl);
  assert.match(dbUrl.pathname, /test/i, 'test database name must contain test');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const signup = process.env.TEST_PUBLIC_REGISTRY_DATABASE_URL
    ? new PrismaClient({ datasources: { db: { url: process.env.TEST_PUBLIC_REGISTRY_DATABASE_URL } } })
    : prisma;
  const suffix = randomUUID();
  const slots = Array.from({ length: 4 }, () => randomUUID());
  const issuer = 'https://id-beta.example.invalid/';
  const digest = key => createHash('sha256').update(key).digest('hex');
  const firstOwner = { issuer, subject: `google-sub-${suffix}` };
  const secondOwner = { issuer, subject: `microsoft-sub-${suffix}` };
  const thirdOwner = { issuer: 'https://other-idp.example.invalid/', subject: `google-sub-${suffix}` };
  const createdIds = [];
  try {
    await prisma.$connect();
    await assert.rejects(createWorkspaceForOwner(signup, firstOwner, 'Closed', { slots, invitation: digest("first"), open: false, maximum: 0 }), RegistrationClosedError);
    const first = await createWorkspaceForOwner(signup, firstOwner, 'First tenant', { slots, invitation: digest("first"), open: true, maximum: 100_000 });
    createdIds.push(first.id);
    assert.equal(first.id, slots[0]);
    await assert.rejects(createWorkspaceForOwner(signup, secondOwner, 'No remaining namespaces',
      { slots: [first.id], invitation: digest('second'), open: true, maximum: 10 }), RegistrationFullError);
    if (signup !== prisma) {
      const where = { id: first.id };
      await assert.rejects(signup.hostedWorkspace.findUnique({ where, select: { handoffTokenCiphertext: true } }), /permission denied/i);
      await assert.rejects(signup.hostedWorkspace.update({ where, data: { status: 'ready' }, select: { id: true } }), /permission denied/i);
      await assert.rejects(signup.supportGrantOutbox.count(), /permission denied/i);
      const tokenHash = randomUUID();
      await signup.registrySession.create({
        data: { ...firstOwner, tokenHash, expiresAt: new Date(Date.now() + 60000) }, select: { id: true },
      });
      await signup.registrySession.deleteMany({ where: { tokenHash } });
    }
    const retry = await createWorkspaceForOwner(signup, firstOwner, 'Changed retry name', { slots, invitation: digest("first"), open: true, maximum: 100_000 });
    assert.equal(retry.id, first.id);
    assert.equal(retry.name, 'First tenant');
    assert.equal(await prisma.provisioningOutbox.count({ where: { workspaceId: first.id } }), 1);

    await assert.rejects(createWorkspaceForOwner(signup, secondOwner, 'Replayed invitation',
      { slots, invitation: digest("first"), open: true, maximum: 100_000 }), RegistrationClosedError);
    const second = await createWorkspaceForOwner(signup, secondOwner, 'Second tenant', { slots, invitation: digest("second"), open: true, maximum: 100_000 });
    const third = await createWorkspaceForOwner(signup, thirdOwner, 'Third tenant', { slots, invitation: digest("third"), open: true, maximum: 100_000 });
    createdIds.push(second.id, third.id);
    assert.equal(new Set([first.id, second.id, third.id]).size, 3);
    assert.notEqual(firstOwner.subject, secondOwner.subject);
    assert.notEqual(firstOwner.issuer, thirdOwner.issuer);

    const baseline = await prisma.hostedWorkspace.count();
    const contenders = [
      { issuer, subject: `cap-a-${suffix}` },
      { issuer, subject: `cap-b-${suffix}` },
    ];
    const outcomes = await Promise.allSettled(contenders.map((owner, index) =>
      createWorkspaceForOwner(signup, owner, `Capacity ${index}`, { slots, invitation: digest(owner.subject), open: true, maximum: baseline + 1 }),
    ));
    const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const denied = outcomes.filter((outcome) => outcome.status === 'rejected' && outcome.reason instanceof RegistrationFullError);
    assert.equal(winners.length, 1, 'only one owner may consume the last slot');
    assert.equal(denied.length, 1, 'the other owner must receive the capacity error');
    createdIds.push(winners[0].value.id);
  } finally {
    if (createdIds.length) await prisma.hostedWorkspace.deleteMany({ where: { id: { in: createdIds } } });
    if (signup !== prisma) await signup.$disconnect();
    await prisma.$disconnect();
  }
});
