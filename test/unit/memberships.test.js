import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { createMembershipChecker, MembershipCheckUnavailableError } from '../../src/middleware/memberships.js';
import { newSigner } from './helpers.js';

const checkerWith = async (respond, ttlMs = 60_000) => {
  const signer = await newSigner();
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return respond(url); };
  return { checker: createMembershipChecker({ identityUrl: 'http://identity.test', signer, ttlMs, fetchImpl }), calls, signer };
};

test('asks identity with a gateway service context', async () => {
  const { checker, calls, signer } = await checkerWith(() => Response.json({ active: true }));
  assert.equal(await checker.isMember('u1', 't1', 'r1'), true);
  assert.equal(calls[0].url, 'http://identity.test/v1/internal/memberships/check?userId=u1&tenantId=t1');
  const context = calls[0].init.headers.authorization.replace('Bearer ', '');
  const { payload } = await jwtVerify(context, createLocalJWKSet(signer.jwks), { audience: 'service-identity' });
  assert.equal(payload.svc, 'gateway');
});

test('a deactivated membership is not a member', async () => {
  assert.equal(await (await checkerWith(() => Response.json({ active: false }))).checker.isMember('u1', 't1', 'r'), false);
});

test('caches both answers per user and company until the TTL', async () => {
  const { checker, calls } = await checkerWith((url) => Response.json({ active: url.includes('t1') }));
  await checker.isMember('u1', 't1', 'r');
  await checker.isMember('u1', 't1', 'r');
  await checker.isMember('u1', 't2', 'r');
  await checker.isMember('u1', 't2', 'r');
  assert.equal(calls.length, 2);
  const expiring = await checkerWith(() => Response.json({ active: true }), 1);
  await expiring.checker.isMember('u1', 't1', 'r');
  await new Promise((resolve) => setTimeout(resolve, 5));
  await expiring.checker.isMember('u1', 't1', 'r');
  assert.equal(expiring.calls.length, 2);
});

test('errors, bad bodies and network failures are unavailable (fail closed) and not cached', async () => {
  for (const respond of [
    () => new Response(null, { status: 500 }),
    // A missing endpoint (identity not deployed yet, wrong URL) is an outage, not "no member"
    () => new Response(null, { status: 404 }),
    () => new Response('not json', { status: 200 }),
    () => Response.json({ active: 'yes' }),
    () => { throw new TypeError('fetch failed'); },
  ]) {
    const { checker } = await checkerWith(respond);
    await assert.rejects(checker.isMember('u1', 't1', 'r'), MembershipCheckUnavailableError);
  }
});
