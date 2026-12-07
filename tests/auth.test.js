import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  SESSION_MAX_AGE_SECONDS,
  buildExpiredSessionCookie,
  buildSessionCookie,
  createSessionToken,
  getSessionToken,
  hashPassword,
  isSecureRequest,
  timingSafeEqual,
  verifySessionToken,
} from '../src/auth.js';

if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}

const SECRET = 'a'.repeat(64);
const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);

test('hashes passwords with SHA-256 hex', async () => {
  const digest = await hashPassword('password');
  assert.equal(digest, '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8');
  assert.equal(digest.length, 64);
  assert.notEqual(await hashPassword('Password'), digest);
  assert.equal(await hashPassword(42), '');
});

test('compares strings without early mismatch', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'ab'), false);
  assert.equal(timingSafeEqual('', ''), true);
  assert.equal(timingSafeEqual(null, 'abc'), false);
});

test('round-trips a signed session token', async () => {
  const token = await createSessionToken(SECRET, NOW);
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(await verifySessionToken(token, SECRET, NOW), true);
  assert.equal(await verifySessionToken(token, SECRET, NOW + 1000), true);
  assert.equal(await verifySessionToken(token, SECRET, NOW + SESSION_MAX_AGE_SECONDS * 1000 - 1000), true);
  assert.equal(await verifySessionToken(token, SECRET, NOW + SESSION_MAX_AGE_SECONDS * 1000), false);
});

test('rejects tampered payloads and signatures', async () => {
  const token = await createSessionToken(SECRET, NOW);
  const [payload, signature] = token.split('.');
  const changed = payload[0] === 'A' ? 'B' : 'A';
  const tamperedPayload = `${changed}${payload.slice(1)}.${signature}`;
  const tamperedSignature = `${payload}.${changed}${signature.slice(1)}`;
  assert.equal(await verifySessionToken(tamperedPayload, SECRET, NOW), false);
  assert.equal(await verifySessionToken(tamperedSignature, SECRET, NOW), false);
  assert.equal(await verifySessionToken(token, 'b'.repeat(64), NOW), false);
});

test('rejects malformed tokens and missing secrets', async () => {
  for (const token of ['', 'abc', 'a.b.c', '.', '..', 'payload.']) {
    assert.equal(await verifySessionToken(token, SECRET, NOW), false);
  }
  const token = await createSessionToken(SECRET, NOW);
  assert.equal(await verifySessionToken(token, '', NOW), false);
  await assert.rejects(() => createSessionToken('', NOW));
});

test('builds secure and non-secure session cookies', () => {
  const cookie = buildSessionCookie('token.value', false);
  assert.match(cookie, /^planer_session=token\.value;/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, new RegExp(`Max-Age=${SESSION_MAX_AGE_SECONDS}`));
  assert.doesNotMatch(cookie, /Secure/);

  const secureCookie = buildSessionCookie('token.value', true);
  assert.match(secureCookie, /; Secure$/);

  const expired = buildExpiredSessionCookie(true);
  assert.match(expired, /^planer_session=;/);
  assert.match(expired, /Max-Age=0/);
  assert.match(expired, /; Secure$/);
});

test('reads the session cookie from a request', () => {
  const request = new Request('https://example.com/api/bookings', {
    headers: { Cookie: 'theme=dark; planer_session=abc.def; other=1' },
  });
  assert.equal(getSessionToken(request), 'abc.def');
  const empty = new Request('https://example.com/api/bookings', {
    headers: { Cookie: 'theme=dark' },
  });
  assert.equal(getSessionToken(empty), null);
  const blank = new Request('https://example.com/api/bookings', {
    headers: { Cookie: 'planer_session=; theme=dark' },
  });
  assert.equal(getSessionToken(blank), null);
});

test('detects secure requests', () => {
  assert.equal(isSecureRequest(new Request('https://example.com/')), true);
  assert.equal(isSecureRequest(new Request('http://localhost:8787/')), false);
});
