import test from 'node:test';
import assert from 'node:assert/strict';
import { feedUrl, grantBody, parseGrantPage, requireNoContent } from '../src/hostedContracts.ts';

const a = { id: '5389afe0-f334-4456-b846-678acdea5021', ownerIssuer: 'https://id.example/' };
const b = '5389afe0-f334-4456-b846-678acdea5022';
const row = { issuer: a.ownerIssuer, subject: 'staff-1', enabled: false, revision: '9007199254740993' };
const page = { workspace_id: a.id, items: [row], has_more: false, next_cursor: row.revision };

test('workspace UUID chooses the private backend and cursor', () => {
  assert.equal(feedUrl(a.id, '0').href, `http://backend.freelancer-${a.id}.svc.cluster.local:8060/internal/hosted/v1/support-grants?after=0&limit=100`);
  assert.notEqual(feedUrl(a.id, '0').host, feedUrl(b, '0').host);
  for (const id of ['example.com', a.id + '@other', a.id + '/']) assert.throws(() => feedUrl(id, '0'));
  assert.throws(() => feedUrl(a.id, '0&limit=2'));
});
test('a tenant cannot redirect its outbox writes or control delivery state', () => {
  const injected = { ...row, workspaceId: b, state: 'complete', attempts: 99 };
  assert.deepEqual(parseGrantPage({ ...page, items: [injected] }, a, '0').items, [row]);
  assert.throws(() => parseGrantPage({ ...page, workspace_id: b }, a, '0'));
  assert.throws(() => parseGrantPage({ ...page, items: [{ ...row, issuer: 'https://wrong/' }] }, a, '0'));
});
test('only ordered pages with an exact cursor advance', () => {
  for (const delta of [{ items: [row, row] }, { next_cursor: '0' }, { next_cursor: '9007199254740994' },
    { has_more: 'false' }, { items: [], has_more: true, next_cursor: '0' }]) {
    assert.throws(() => parseGrantPage({ ...page, ...delta }, a, '0'));
  }
  assert.throws(() => parseGrantPage(page, a, row.revision));
  assert.deepEqual(parseGrantPage({ ...page, items: [] }, a, row.revision).items, []);
});
test('revocations keep exact i64 revision numbers', () => {
  assert.match(grantBody(row), /"enabled":false,"revision":9007199254740993}/);
  for (const bad of ['0', '-1', '1.5', '9223372036854775808', '1,"enabled":true']) {
    assert.throws(() => grantBody({ ...row, revision: bad }));
  }
});
test('owner, handoff and grant writes return an empty 204', async () => {
  await requireNoContent(new Response(null, { status: 204 }));
  for (const status of [200, 301, 403, 409, 503]) await assert.rejects(requireNoContent(new Response(null, { status })));
});

import { verifiedMailbox, readInvitations } from '../src/admission.ts';
test('private admission requires a verified claim and a matching invitation', () => {
  const email = 'Owner@Example.invalid';
  const key = verifiedMailbox({ email, email_verified: true });
  assert.ok(key);
  assert.equal(verifiedMailbox({ email, email_verified: 'true' }), null);
  assert.equal(verifiedMailbox({ email }), null);
  assert.equal(verifiedMailbox({ email: ' ', email_verified: true }), null);
  assert.equal(readInvitations('').size, 0);
  assert.throws(() => readInvitations('*'));
  assert.ok(readInvitations(key).has(verifiedMailbox({ email: email.toLowerCase(), email_verified: true })));
});

import { workspaceSlots } from '../src/admission.ts';
test('namespaces must be explicitly authorized and unique', () => {
  assert.deepEqual(workspaceSlots(''), []);
  assert.deepEqual(workspaceSlots(a.id + ',' + b), [a.id, b]);
  assert.throws(() => workspaceSlots(a.id + ',' + a.id));
  assert.throws(() => workspaceSlots('kube-system'));
});
