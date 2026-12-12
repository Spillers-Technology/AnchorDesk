import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareDecimal, grantProjectionJson, isDecimal } from '../dist/grantRevision.js';

test('grant revisions retain arbitrary decimal precision and send JSON integers', () => {
  const revision = '900719925474099312345678901234567890';
  const body = grantProjectionJson('https://id-beta.example.invalid/', 'owner-uuid-subject', false, revision);
  assert.match(body, new RegExp(`"revision":${revision}}$`));
  assert.equal(JSON.parse(body).enabled, false);
  assert.equal(isDecimal(revision), true);
  assert.equal(isDecimal('01'), false);
  assert.equal(isDecimal('1.0'), false);
  assert.equal(compareDecimal(revision, '900719925474099312345678901234567889'), 1);
  assert.equal(compareDecimal('10', '9'), 1);
  assert.throws(() => grantProjectionJson('issuer', 'subject', true, '0'));
});
