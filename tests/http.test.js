import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpError,
  MAX_BODY_BYTES,
  readJson,
} from '../src/http.js';

const encoder = new TextEncoder();
const URL = 'https://planer.test/api/test';

function streamRequest(chunks, headers = {}, cancelProbe = null) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (!cancelProbe) controller.close();
    },
    cancel() {
      if (cancelProbe) cancelProbe.cancelled = true;
    },
  });
  return new Request(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
    duplex: 'half',
  });
}

function jsonRequest(value, headers = {}) {
  return new Request(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof value === 'string' ? value : JSON.stringify(value),
  });
}

test('parses a valid JSON object from a stream', async () => {
  const payload = await readJson(streamRequest([encoder.encode('{"ok":'), encoder.encode('true}')]));
  assert.deepEqual(payload, { ok: true });
});

test('accepts a body exactly at the byte limit', async () => {
  const prefix = '{"value":"';
  const suffix = '"}';
  const padding = MAX_BODY_BYTES - prefix.length - suffix.length;
  const body = `${prefix}${'a'.repeat(padding)}${suffix}`;
  assert.equal(encoder.encode(body).byteLength, MAX_BODY_BYTES);
  const payload = await readJson(jsonRequest(body));
  assert.equal(payload.value.length, padding);
});

test('rejects a streamed body over the byte limit and cancels it', async () => {
  const probe = { cancelled: false };
  const request = streamRequest([new Uint8Array(MAX_BODY_BYTES + 1)], {}, probe);
  await assert.rejects(
    () => readJson(request),
    (error) => error instanceof HttpError && error.status === 413 && /большой/.test(error.message),
  );
  assert.equal(probe.cancelled, true);
});

test('rejects an oversized Content-Length before reading', async () => {
  const request = streamRequest([encoder.encode('{}')], { 'Content-Length': String(MAX_BODY_BYTES + 1) });
  await assert.rejects(
    () => readJson(request),
    (error) => error instanceof HttpError && error.status === 413,
  );
});

test('rejects missing and non-JSON content types', async () => {
  const missing = new Request(URL, { method: 'POST', body: '{}' });
  await assert.rejects(
    () => readJson(missing),
    (error) => error instanceof HttpError && error.status === 415,
  );
  await assert.rejects(
    () => readJson(jsonRequest({}, { 'Content-Type': 'text/plain' })),
    (error) => error instanceof HttpError && error.status === 415,
  );
});

test('rejects empty, invalid JSON, and non-object bodies', async () => {
  await assert.rejects(
    () => readJson(jsonRequest('')),
    (error) => error instanceof HttpError && error.status === 400 && /Пустое/.test(error.message),
  );
  await assert.rejects(
    () => readJson(jsonRequest('{')),
    (error) => error instanceof HttpError && error.status === 400 && /JSON/.test(error.message),
  );
  for (const value of ['null', '[]', '"text"', '42']) {
    await assert.rejects(
      () => readJson(jsonRequest(value)),
      (error) => error instanceof HttpError && error.status === 400 && /объектом/.test(error.message),
    );
  }
});

test('rejects an invalid Content-Length', async () => {
  const request = streamRequest([encoder.encode('{}')], { 'Content-Length': 'oops' });
  await assert.rejects(
    () => readJson(request),
    (error) => error instanceof HttpError && error.status === 400 && /длина/.test(error.message),
  );
});
