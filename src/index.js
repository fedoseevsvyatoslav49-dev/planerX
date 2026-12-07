import {
  BookingValidationError,
  validateBookingInput,
} from './bookings.js';
import {
  PricingError,
  quoteBooking,
} from './pricing.js';
import {
  buildExpiredSessionCookie,
  buildSessionCookie,
  createSessionToken,
  getSessionToken,
  hashPassword,
  isSecureRequest,
  timingSafeEqual,
  verifySessionToken,
} from './auth.js';
import {
  HttpError,
  readJson,
} from './http.js';

const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const BOOKING_COLUMNS = 'id, name, start_date, end_date, campus, room, price, note, created_at, updated_at';
const LOGIN_FIELDS = new Set(['password']);
const QUOTE_FIELDS = new Set(['start_date', 'end_date']);
const BOOKING_FIELDS = 'name, start_date, end_date, campus, room, price, note, created_at, updated_at';

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': JSON_CONTENT_TYPE,
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function errorResponse(status, message, extra = {}) {
  return json({ error: message, ...extra }, status);
}

function methodNotAllowed(allow) {
  return json({ error: 'Метод не поддерживается.' }, 405, { Allow: allow });
}

function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return;
  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new HttpError(403, 'Запрос с недопустимого источника.');
  }
  const requestUrl = new URL(request.url);
  if (originUrl.protocol !== requestUrl.protocol || originUrl.host !== requestUrl.host) {
    throw new HttpError(403, 'Запрос с недопустимого источника.');
  }
}

function assertKnownFields(payload, allowedFields) {
  for (const key of Object.keys(payload)) {
    if (!allowedFields.has(key)) {
      throw new HttpError(400, `Неизвестное поле: ${key}.`);
    }
  }
}

async function requireAuth(request, env) {
  if (!env || typeof env.SESSION_SECRET !== 'string' || env.SESSION_SECRET.length === 0) {
    return false;
  }
  const token = getSessionToken(request);
  if (!token) return false;
  return verifySessionToken(token, env.SESSION_SECRET);
}

function formatDisplayDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

function conflictResponse(conflicts) {
  if (conflicts.length === 0) {
    return errorResponse(409, 'Даты пересекаются с другим бронированием.');
  }
  const parts = conflicts.map(
    (item) => `«${item.name}» (${formatDisplayDate(item.start_date)} — ${formatDisplayDate(item.end_date)})`,
  );
  const message = parts.length === 1
    ? `Даты пересекаются с бронированием ${parts[0]}.`
    : `Даты пересекаются с бронированиями: ${parts.join(', ')}.`;
  return errorResponse(409, message, { conflicts });
}

async function findConflicts(db, startDate, endDate, excludeId = null) {
  let result;
  if (excludeId === null) {
    result = await db
      .prepare(
        'SELECT id, name, start_date, end_date FROM bookings WHERE start_date <= ? AND end_date >= ? ORDER BY start_date ASC',
      )
      .bind(endDate, startDate)
      .all();
  } else {
    result = await db
      .prepare(
        'SELECT id, name, start_date, end_date FROM bookings WHERE id != ? AND start_date <= ? AND end_date >= ? ORDER BY start_date ASC',
      )
      .bind(excludeId, endDate, startDate)
      .all();
  }
  return result.results || [];
}

async function getBooking(db, id) {
  const booking = await db
    .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = ?`)
    .bind(id)
    .first();
  return booking || null;
}

async function listBookings(env) {
  const result = await env.DB
    .prepare(
      `SELECT ${BOOKING_COLUMNS} FROM bookings ORDER BY start_date ASC, end_date ASC, id ASC`,
    )
    .all();
  return json({ bookings: result.results || [] });
}

function insertBookingRow(db, data, total, now) {
  return db
    .prepare(
      `INSERT INTO bookings (${BOOKING_FIELDS})
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM bookings WHERE start_date <= ? AND end_date >= ?
       )`,
    )
    .bind(
      data.name,
      data.start_date,
      data.end_date,
      data.campus,
      data.room,
      total,
      data.note,
      now,
      now,
      data.end_date,
      data.start_date,
    )
    .run();
}

function updateBookingRow(db, data, total, now, id) {
  return db
    .prepare(
      `UPDATE bookings
       SET name = ?, start_date = ?, end_date = ?, campus = ?, room = ?, price = ?, note = ?, updated_at = ?
       WHERE id = ?
         AND NOT EXISTS (
           SELECT 1 FROM bookings AS conflict
           WHERE conflict.id != ? AND conflict.start_date <= ? AND conflict.end_date >= ?
         )`,
    )
    .bind(
      data.name,
      data.start_date,
      data.end_date,
      data.campus,
      data.room,
      total,
      data.note,
      now,
      id,
      id,
      data.end_date,
      data.start_date,
    )
    .run();
}

async function createBooking(request, env) {
  const payload = await readJson(request);
  const data = validateBookingInput(payload);
  const { total } = quoteBooking(data.start_date, data.end_date);
  const now = new Date().toISOString();
  let result = await insertBookingRow(env.DB, data, total, now);
  if (!result.meta || result.meta.changes === 0) {
    const conflicts = await findConflicts(env.DB, data.start_date, data.end_date);
    if (conflicts.length > 0) return conflictResponse(conflicts);
    result = await insertBookingRow(env.DB, data, total, now);
    if (!result.meta || result.meta.changes === 0) {
      const retryConflicts = await findConflicts(env.DB, data.start_date, data.end_date);
      return conflictResponse(retryConflicts);
    }
  }
  const booking = await getBooking(env.DB, result.meta.last_row_id);
  if (!booking) throw new Error('Created booking could not be loaded.');
  return json({ booking }, 201);
}

async function updateBooking(request, env, id) {
  const payload = await readJson(request);
  const data = validateBookingInput(payload);
  const { total } = quoteBooking(data.start_date, data.end_date);
  const now = new Date().toISOString();
  let result = await updateBookingRow(env.DB, data, total, now, id);
  if (!result.meta || result.meta.changes === 0) {
    const existing = await getBooking(env.DB, id);
    if (!existing) return errorResponse(404, 'Бронирование не найдено.');
    const conflicts = await findConflicts(env.DB, data.start_date, data.end_date, id);
    if (conflicts.length > 0) return conflictResponse(conflicts);
    result = await updateBookingRow(env.DB, data, total, now, id);
    if (!result.meta || result.meta.changes === 0) {
      const current = await getBooking(env.DB, id);
      if (!current) return errorResponse(404, 'Бронирование не найдено.');
      const retryConflicts = await findConflicts(env.DB, data.start_date, data.end_date, id);
      if (retryConflicts.length > 0) return conflictResponse(retryConflicts);
      return errorResponse(409, 'Не удалось обновить бронирование. Попробуйте ещё раз.');
    }
  }
  const booking = await getBooking(env.DB, id);
  if (!booking) return errorResponse(404, 'Бронирование не найдено.');
  return json({ booking });
}

async function deleteBooking(env, id) {
  const result = await env.DB
    .prepare('DELETE FROM bookings WHERE id = ?')
    .bind(id)
    .run();
  if (!result.meta || result.meta.changes === 0) {
    return errorResponse(404, 'Бронирование не найдено.');
  }
  return json({ ok: true });
}

async function login(request, env) {
  const payload = await readJson(request);
  assertKnownFields(payload, LOGIN_FIELDS);
  if (typeof payload.password !== 'string' || payload.password.length === 0) {
    return errorResponse(400, 'Введите пароль.');
  }
  if (
    typeof env.PASSWORD_HASH !== 'string' ||
    env.PASSWORD_HASH.length === 0 ||
    typeof env.SESSION_SECRET !== 'string' ||
    env.SESSION_SECRET.length === 0
  ) {
    return errorResponse(500, 'Сервер не настроен.');
  }
  const digest = await hashPassword(payload.password);
  const expected = env.PASSWORD_HASH.trim().toLowerCase();
  if (!timingSafeEqual(digest, expected)) {
    return errorResponse(401, 'Неверный пароль.');
  }
  const token = await createSessionToken(env.SESSION_SECRET);
  return json(
    { ok: true },
    200,
    { 'Set-Cookie': buildSessionCookie(token, isSecureRequest(request)) },
  );
}

function logout(request) {
  return json(
    { ok: true },
    200,
    { 'Set-Cookie': buildExpiredSessionCookie(isSecureRequest(request)) },
  );
}

async function session(request, env) {
  const authenticated = await requireAuth(request, env);
  return json({ authenticated });
}

async function quote(request) {
  const payload = await readJson(request);
  assertKnownFields(payload, QUOTE_FIELDS);
  const result = quoteBooking(payload.start_date, payload.end_date);
  return json(result);
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
    checkOrigin(request);
  }

  if (pathname === '/api/login') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return login(request, env);
  }

  if (pathname === '/api/logout') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return logout(request);
  }

  if (pathname === '/api/session') {
    if (method !== 'GET') return methodNotAllowed('GET');
    return session(request, env);
  }

  const bookingMatch = /^\/api\/bookings\/([1-9]\d*)$/.exec(pathname);
  const protectedRoute = pathname === '/api/quote'
    || pathname === '/api/bookings'
    || bookingMatch !== null;
  if (protectedRoute) {
    const authenticated = await requireAuth(request, env);
    if (!authenticated) return errorResponse(401, 'Требуется вход.');
  }

  if (pathname === '/api/quote') {
    if (method !== 'POST') return methodNotAllowed('POST');
    return quote(request);
  }

  if (pathname === '/api/bookings') {
    if (method === 'GET') return listBookings(env);
    if (method === 'POST') return createBooking(request, env);
    return methodNotAllowed('GET, POST');
  }

  if (bookingMatch) {
    const id = Number(bookingMatch[1]);
    if (method === 'PUT') return updateBooking(request, env, id);
    if (method === 'DELETE') return deleteBooking(env, id);
    return methodNotAllowed('PUT, DELETE');
  }

  return errorResponse(404, 'Не найдено.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env);
      } catch (caught) {
        if (caught instanceof HttpError) {
          return errorResponse(caught.status, caught.message);
        }
        if (caught instanceof BookingValidationError || caught instanceof PricingError) {
          return errorResponse(400, caught.message);
        }
        console.error('Unhandled API error', caught);
        return errorResponse(500, 'Внутренняя ошибка сервера.');
      }
    }
    if (!env.ASSETS) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
