import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, config, fakeFetch } from './helpers.js';
import { publicContract } from '../../src/routes/docs.js';

const withUi = { ...config, apiDocs: { uiEnabled: true, clientId: 'api-docs' } };
const contract = {
  openapi: '3.1.0',
  servers: [{ url: 'http://localhost:3003' }],
  paths: {
    '/v1/work-orders': { get: {} },
    '/v1/internal/work-orders': { get: {} },
    '/v1/internal': { get: {} },
    '/v1/internals': { get: {} },
    '/health/live': { get: {} },
    '/api-docs': { get: {} },
  },
};

test('service paths are rewritten to /api/<service>/v1/..., internal and operational paths removed', () => {
  const doc = publicContract('workflow', contract);
  assert.deepEqual(Object.keys(doc.paths), ['/api/workflow/v1/work-orders', '/api/workflow/v1/internals']);
  assert.deepEqual(doc.servers, [{ url: '/' }]);
});

test('the docs serve each service contract through the gateway', async () => {
  const upstream = fakeFetch(() => Response.json(contract));
  const res = await (await app({ config: withUi, fetchImpl: upstream.impl })).inject('/api/docs/services/workflow');
  assert.equal(res.statusCode, 200);
  assert.equal(upstream.calls[0].url, 'http://workflow.test/api-docs');
  assert.ok(res.json().paths['/api/workflow/v1/work-orders']);
});

test('an unavailable service is a 503 for its own document only', async () => {
  const down = fakeFetch(() => { throw new TypeError('fetch failed'); });
  const gw = await app({ config: withUi, fetchImpl: down.impl });
  const res = await gw.inject('/api/docs/services/inventory');
  assert.equal(res.statusCode, 503);
  assert.match(res.headers['content-type'], /application\/problem\+json/);
  assert.equal((await gw.inject('/api/docs/json')).statusCode, 200);
});

test('unknown services are 404, and the UI lists the gateway and every service', async () => {
  const gw = await app({ config: withUi });
  assert.equal((await gw.inject('/api/docs/services/nope')).statusCode, 404);
  const init = (await gw.inject('/api/docs/static/swagger-initializer.js')).body;
  for (const name of ['gateway', 'identity', 'access', 'workflow', 'inventory', 'production']) assert.match(init, new RegExp(`"name":"${name}"`));
});
