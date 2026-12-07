const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_RANGE_DAYS = 60;
const ALLOWED_FIELDS = new Set(['name', 'start_date', 'end_date', 'campus', 'room', 'note']);

export class BookingValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BookingValidationError';
    this.code = 'INVALID_BOOKING';
  }
}

export function parseISODate(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function isValidISODate(value) {
  return parseISODate(value) !== null;
}

export function formatISODate(date) {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(date, amount) {
  const result = new Date(date.getTime());
  result.setUTCDate(result.getUTCDate() + amount);
  return result;
}

export function inclusiveDayCount(startDate, endDate) {
  const start = parseISODate(startDate);
  const end = parseISODate(endDate);
  if (!start || !end || end.getTime() < start.getTime()) return 0;
  return Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
}

export function rangesOverlap(startA, endA, startB, endB) {
  return startA <= endB && endA >= startB;
}

function normalizeText(value, label, options = {}) {
  const { required = false, max = 100 } = options;
  if (value === undefined || value === null) {
    if (required) throw new BookingValidationError(`Укажите ${label.toLowerCase()}.`);
    return null;
  }
  if (typeof value !== 'string') {
    throw new BookingValidationError(`Поле «${label}» должно быть строкой.`);
  }
  const normalized = value.trim();
  if (required && normalized.length === 0) {
    throw new BookingValidationError(`Укажите ${label.toLowerCase()}.`);
  }
  if (normalized.length > max) {
    throw new BookingValidationError(`Поле «${label}» не должно превышать ${max} символов.`);
  }
  return normalized.length === 0 ? null : normalized;
}

function normalizeDate(value, missingMessage, invalidMessage) {
  if (value === undefined || value === null || value === '') {
    throw new BookingValidationError(missingMessage);
  }
  if (typeof value !== 'string' || !isValidISODate(value)) {
    throw new BookingValidationError(invalidMessage);
  }
  return value;
}

export function validateBookingInput(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new BookingValidationError('Тело запроса должно быть объектом JSON.');
  }
  for (const key of Object.keys(payload)) {
    if (!ALLOWED_FIELDS.has(key)) {
      throw new BookingValidationError(`Неизвестное поле: ${key}.`);
    }
  }
  const name = normalizeText(payload.name, 'Имя клиента', { required: true, max: 100 });
  const startDate = normalizeDate(
    payload.start_date,
    'Укажите дату начала.',
    'Некорректная дата начала.',
  );
  const endDate = normalizeDate(
    payload.end_date,
    'Укажите дату окончания.',
    'Некорректная дата окончания.',
  );
  if (endDate < startDate) {
    throw new BookingValidationError('Дата окончания не может быть раньше даты начала.');
  }
  const days = inclusiveDayCount(startDate, endDate);
  if (days > MAX_RANGE_DAYS) {
    throw new BookingValidationError('Максимальная длительность бронирования — 60 дней.');
  }
  const campus = normalizeText(payload.campus, 'Корпус', { max: 50 });
  const room = normalizeText(payload.room, 'Комната', { max: 50 });
  const note = normalizeText(payload.note, 'Заметка', { max: 500 });
  return {
    name,
    start_date: startDate,
    end_date: endDate,
    campus,
    room,
    note,
  };
}
