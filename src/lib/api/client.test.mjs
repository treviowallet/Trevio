import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ApiError, createApiClient } from './client.ts';

test('returns a typed configuration error without using demo data', async () => {
  const api = createApiClient({ baseUrl: '' });

  await assert.rejects(api.request('/dashboard'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'API_NOT_CONFIGURED');
    assert.equal(error.status, 0);
    return true;
  });
});

test('sends bearer token and idempotency key, preserving the decimal string', async () => {
  let received;
  const api = createApiClient({
    baseUrl: 'https://api.example.test/',
    fetchImpl: async (url, init) => {
      received = { url, init };
      return Response.json({ amount: '0.000001' });
    },
  });

  const result = await api.request('/expenses', {
    method: 'POST',
    accessToken: 'test-access-token',
    idempotencyKey: 'expense-attempt-1',
    body: { amount: '0.000001' },
  });

  assert.equal(received.url, 'https://api.example.test/expenses');
  assert.equal(new Headers(received.init.headers).get('authorization'), 'Bearer test-access-token');
  assert.equal(new Headers(received.init.headers).get('idempotency-key'), 'expense-attempt-1');
  assert.deepEqual(JSON.parse(received.init.body), { amount: '0.000001' });
  assert.deepEqual(result, { amount: '0.000001' });
});

test('returns the declined expense body when the caller accepts 422', async () => {
  const api = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => Response.json({ id: 'exp-1', status: 'DECLINED', code: 'POLICY_MISSING' }, { status: 422 }),
  });

  const result = await api.request('/expenses', {
    method: 'POST',
    idempotencyKey: 'expense-422',
    acceptStatuses: [202, 422],
    body: { amount: '1.000000' },
  });

  assert.equal(result.status, 'DECLINED');
  assert.equal(result.code, 'POLICY_MISSING');
});

test('still rejects 422 when the caller did not accept it', async () => {
  const api = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => Response.json({ error: { code: 'UNPROCESSABLE' } }, { status: 422 }),
  });

  await assert.rejects(api.request('/expenses'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 422);
    assert.equal(error.code, 'UNPROCESSABLE');
    return true;
  });
});

test('preserves the API error code and request id', async () => {
  const api = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () =>
      Response.json(
        { error: { code: 'INVALID_ACCESS_TOKEN', message: 'Invalid session', requestId: 'req-1' } },
        { status: 401 },
      ),
  });

  await assert.rejects(api.request('/dashboard'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 401);
    assert.equal(error.code, 'INVALID_ACCESS_TOKEN');
    assert.equal(error.requestId, 'req-1');
    return true;
  });
});

test('maps transport failures without leaking native error details', async () => {
  const api = createApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async () => {
      throw new Error('secret transport detail');
    },
  });

  await assert.rejects(api.request('/dashboard'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'NETWORK_ERROR');
    assert.equal(error.message.includes('secret'), false);
    return true;
  });
});
