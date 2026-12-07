import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {
  createSessionToken,
  hashPassword,
} from '../src/auth.js';

const BASE = 'https://planer.test';
const PASSWORD = 'test-password-123';
const SESSION_SECRET = 's'.repeat(64);
const PASSWORD_HASH = await hashPassword(PASSWORD);
const encoder = new TextEncoder();

function makeEnv() {
  return {
    PASSWORD_HASH,
    SESSION_SECRET,
  };
}

async function makeCookie() {
  const token = await createSessionToken(SESSION_SECRET);
  return `planer_session=${token}`;
}

function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const init = {
    method: options.method || 'GET',
    headers,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    init.body = options.body;
  }
  if (init.method !== 'GET') {
    headers.Origin = headers.Origin || BASE;
  }
  return new Request(`${BASE}${path}`, init);
}

function createFakeDb({ firstRows = [], allRows = [] } = {}) {
  const firstQueue = [...firstRows];
  const allQueue = [...allRows];
  return {
    prepare() {
      return {
        bind() {
          return {
            async first() {
              return firstQueue.length > 0 ? firstQueue.shift() : null;
            },
            async all() {
              return { results: allQueue.length > 0 ? allQueue.shift() : [] };
            },
            async run() {
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

test('returns 401 JSON for protected routes without a session', async () => {
  for (const [path, method, body] of [
    ['/api/bookings', 'GET', undefined],
    ['/api/quote', 'POST', JSON.stringify({ start_date: '2026-12-07', end_date: '2026-12-10' })],
  ]) {
    const response = await worker.fetch(apiRequest(path, { method, body }), {});
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Требуется вход.' });
  }
});

test('logs in with the configured password and sets the session cookie', async () => {
  const response = await worker.fetch(
    apiRequest('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: PASSWORD }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 200);
  const setCookie = response.headers.get('Set-Cookie');
  assert.match(setCookie, /^planer_session=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=2592000; Secure$/);
  assert.deepEqual(await response.json(), { ok: true });
});

test('rejects a wrong password', async () => {
  const response = await worker.fetch(
    apiRequest('/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: 'wrong-password' }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Неверный пароль.' });
});

test('rejects cross-origin writes before processing the body', async () => {
  const response = await worker.fetch(
    apiRequest('/api/login', {
      method: 'POST',
      headers: {
        Origin: 'https://evil.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: PASSWORD }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'Запрос с недопустимого источника.' });
});

test('rejects a non-JSON content type', async () => {
  const response = await worker.fetch(
    apiRequest('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ password: PASSWORD }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: 'Требуется Content-Type: application/json.' });
});

test('rejects an oversized streamed request with 413', async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"password":"'));
      controller.enqueue(new Uint8Array(11 * 1024).fill(97));
      controller.enqueue(encoder.encode('"}'));
      controller.close();
    },
  });
  const request = new Request(`${BASE}/api/login`, {
    method: 'POST',
    headers: {
      Origin: BASE,
      'Content-Type': 'application/json',
    },
    body,
    duplex: 'half',
  });
  const response = await worker.fetch(request, makeEnv());
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'Слишком большой запрос.' });
});

test('quotes a valid authenticated range', async () => {
  const response = await worker.fetch(
    apiRequest('/api/quote', {
      method: 'POST',
      headers: { Cookie: await makeCookie() },
      body: JSON.stringify({ start_date: '2026-12-07', end_date: '2026-12-10' }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.total, 3560);
  assert.equal(data.breakdown.length, 4);
});

test('returns 400 for a pricing-rule violation', async () => {
  const response = await worker.fetch(
    apiRequest('/api/quote', {
      method: 'POST',
      headers: { Cookie: await makeCookie() },
      body: JSON.stringify({ start_date: '2026-12-05', end_date: '2026-12-05' }),
    }),
    makeEnv(),
  );
  assert.equal(response.status, 400);
  const data = await response.json();
  assert.match(data.error, /Суббота/);
});

test('PUT a missing booking with a conflicting range returns 404', async () => {
  const conflict = {
    id: 2,
    name: 'Занято',
    start_date: '2026-12-08',
    end_date: '2026-12-10',
  };
  const db = createFakeDb({ firstRows: [null], allRows: [[conflict]] });
  const response = await worker.fetch(
    apiRequest('/api/bookings/999', {
      method: 'PUT',
      headers: { Cookie: await makeCookie() },
      body: JSON.stringify({
        name: 'Новая',
        start_date: '2026-12-07',
        end_date: '2026-12-09',
      }),
    }),
    { ...makeEnv(), DB: db },
  );
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Бронирование не найдено.' });
});

test('PUT an existing booking with a conflicting range returns 409', async () => {
  const existing = {
    id: 1,
    name: 'Текущая',
    start_date: '2026-12-01',
    end_date: '2026-12-03',
  };
  const conflict = {
    id: 2,
    name: 'Занято',
    start_date: '2026-12-08',
    end_date: '2026-12-10',
  };
  const db = createFakeDb({ firstRows: [existing], allRows: [[conflict]] });
  const response = await worker.fetch(
    apiRequest('/api/bookings/1', {
      method: 'PUT',
      headers: { Cookie: await makeCookie() },
      body: JSON.stringify({
        name: 'Обновлённая',
        start_date: '2026-12-07',
        end_date: '2026-12-09',
      }),
    }),
    { ...makeEnv(), DB: db },
  );
  assert.equal(response.status, 409);
  const data = await response.json();
  assert.match(data.error, /пересекаются/);
  assert.deepEqual(data.conflicts, [conflict]);
});

test('returns 404 for an unknown API route', async () => {
  const response = await worker.fetch(apiRequest('/api/unknown'), makeEnv());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'Не найдено.' });
});
