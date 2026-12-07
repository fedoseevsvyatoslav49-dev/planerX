const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SESSION_SUBJECT = 'owner';
const SESSION_COOKIE_NAME = 'planer_session';

export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export { SESSION_COOKIE_NAME };

export async function hashPassword(password) {
  if (typeof password !== 'string') return '';
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(password));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const length = Math.max(a.length, b.length);
  let mismatch = a.length ^ b.length;
  for (let index = 0; index < length; index += 1) {
    const codeA = index < a.length ? a.charCodeAt(index) : 0;
    const codeB = index < b.length ? b.charCodeAt(index) : 0;
    mismatch |= codeA ^ codeB;
  }
  return mismatch === 0;
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function signValue(secret, value) {
  const key = await importKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return new Uint8Array(signature);
}

export async function createSessionToken(secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('SESSION_SECRET is required.');
  }
  const issuedAt = Math.floor(now / 1000);
  const payload = {
    sub: SESSION_SUBJECT,
    iat: issuedAt,
    exp: issuedAt + SESSION_MAX_AGE_SECONDS,
  };
  const payloadPart = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signaturePart = bytesToBase64Url(await signValue(secret, payloadPart));
  return `${payloadPart}.${signaturePart}`;
}

export async function verifySessionToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || typeof secret !== 'string' || secret.length === 0) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadPart, signaturePart] = parts;
  if (!payloadPart || !signaturePart) return false;
  const signature = base64UrlToBytes(signaturePart);
  if (!signature) return false;
  let valid = false;
  try {
    const key = await importKey(secret);
    valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      encoder.encode(payloadPart),
    );
  } catch {
    return false;
  }
  if (!valid) return false;
  const payloadBytes = base64UrlToBytes(payloadPart);
  if (!payloadBytes) return false;
  let payload;
  try {
    payload = JSON.parse(decoder.decode(payloadBytes));
  } catch {
    return false;
  }
  if (!payload || typeof payload !== 'object') return false;
  if (payload.sub !== SESSION_SUBJECT) return false;
  const nowSeconds = Math.floor(now / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) return false;
  if (typeof payload.iat !== 'number' || payload.iat > nowSeconds + 300) return false;
  return true;
}

export function buildSessionCookie(token, secure = false) {
  const securePart = secure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${securePart}`;
}

export function buildExpiredSessionCookie(secure = false) {
  const securePart = secure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${securePart}`;
}

export function getSessionToken(request) {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const name = part.slice(0, separator).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    const value = part.slice(separator + 1).trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

export function isSecureRequest(request) {
  return new URL(request.url).protocol === 'https:';
}
