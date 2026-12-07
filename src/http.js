export const MAX_BODY_BYTES = 10 * 1024;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export function checkJsonContentType(request) {
  const contentType = request.headers.get('Content-Type') || '';
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new HttpError(415, 'Требуется Content-Type: application/json.');
  }
}

function checkContentLength(request) {
  const header = request.headers.get('Content-Length');
  if (header === null) return;
  const length = Number(header);
  if (!Number.isFinite(length) || length < 0) {
    throw new HttpError(400, 'Некорректная длина тела запроса.');
  }
  if (length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Слишком большой запрос.');
  }
}

async function readBodyText(request) {
  checkContentLength(request);
  if (!request.body) {
    throw new HttpError(400, 'Пустое тело запроса.');
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
        }
        finished = true;
        throw new HttpError(413, 'Слишком большой запрос.');
      }
      chunks.push(value);
    }
  } finally {
    if (!finished) {
      try {
        await reader.cancel();
      } catch {
      }
    }
    reader.releaseLock();
  }
  if (total === 0) return '';
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function readJson(request) {
  checkJsonContentType(request);
  const text = await readBodyText(request);
  if (text.trim().length === 0) {
    throw new HttpError(400, 'Пустое тело запроса.');
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Некорректный JSON.');
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError(400, 'Тело запроса должно быть объектом JSON.');
  }
  return payload;
}
