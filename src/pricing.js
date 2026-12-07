import {
  addDays,
  inclusiveDayCount,
  parseISODate,
} from './bookings.js';

const WEEKDAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTH_NAMES = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];
const WEEKDAY_PRICE = 890;
const FRIDAY_PRICE = 1190;
const WEEKEND_PRICE = 1890;
const PACKAGE_PRICE = 2690;
const MAX_RANGE_DAYS = 60;

export class PricingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PricingError';
    this.code = 'INVALID_PRICING';
  }
}

function requireDate(value, missingMessage, invalidMessage) {
  if (value === undefined || value === null || value === '') {
    throw new PricingError(missingMessage);
  }
  if (typeof value !== 'string') {
    throw new PricingError(invalidMessage);
  }
  const date = parseISODate(value);
  if (!date) {
    throw new PricingError(invalidMessage);
  }
  return date;
}

function singleDayLabel(date) {
  return `${WEEKDAY_NAMES[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function rangeLabel(start, end, prefix) {
  const startYear = start.getUTCFullYear();
  const endYear = end.getUTCFullYear();
  const startMonth = start.getUTCMonth();
  const endMonth = end.getUTCMonth();
  if (startYear === endYear && startMonth === endMonth) {
    return `${prefix}, ${start.getUTCDate()}–${end.getUTCDate()} ${MONTH_NAMES[startMonth]} ${startYear}`;
  }
  if (startYear === endYear) {
    return `${prefix}, ${start.getUTCDate()} ${MONTH_NAMES[startMonth]} – ${end.getUTCDate()} ${MONTH_NAMES[endMonth]} ${startYear}`;
  }
  return `${prefix}, ${start.getUTCDate()} ${MONTH_NAMES[startMonth]} ${startYear} – ${end.getUTCDate()} ${MONTH_NAMES[endMonth]} ${endYear}`;
}

function addItem(breakdown, label, amount) {
  breakdown.push({ label, amount });
}

export function quoteBooking(startDateValue, endDateValue) {
  const start = requireDate(
    startDateValue,
    'Укажите дату начала.',
    'Некорректная дата начала.',
  );
  const end = requireDate(
    endDateValue,
    'Укажите дату окончания.',
    'Некорректная дата окончания.',
  );
  if (end.getTime() < start.getTime()) {
    throw new PricingError('Дата окончания не может быть раньше даты начала.');
  }
  if (inclusiveDayCount(startDateValue, endDateValue) > MAX_RANGE_DAYS) {
    throw new PricingError('Максимальная длительность бронирования — 60 дней.');
  }

  const breakdown = [];
  const endTime = end.getTime();
  let cursor = start;
  let total = 0;

  while (cursor.getTime() <= endTime) {
    const weekday = cursor.getUTCDay();

    if (weekday >= 1 && weekday <= 4) {
      addItem(breakdown, singleDayLabel(cursor), WEEKDAY_PRICE);
      total += WEEKDAY_PRICE;
      cursor = addDays(cursor, 1);
      continue;
    }

    if (weekday === 5) {
      const saturday = addDays(cursor, 1);
      const sunday = addDays(cursor, 2);
      if (sunday.getTime() <= endTime) {
        addItem(breakdown, rangeLabel(cursor, sunday, 'Пт–Вс'), PACKAGE_PRICE);
        total += PACKAGE_PRICE;
        cursor = addDays(cursor, 3);
        continue;
      }
      if (saturday.getTime() <= endTime) {
        throw new PricingError('Суббота должна идти вместе с воскресеньем в одном бронировании.');
      }
      addItem(breakdown, singleDayLabel(cursor), FRIDAY_PRICE);
      total += FRIDAY_PRICE;
      cursor = addDays(cursor, 1);
      continue;
    }

    if (weekday === 6) {
      const sunday = addDays(cursor, 1);
      if (sunday.getTime() <= endTime) {
        addItem(breakdown, rangeLabel(cursor, sunday, 'Сб–Вс'), WEEKEND_PRICE);
        total += WEEKEND_PRICE;
        cursor = addDays(cursor, 2);
        continue;
      }
      throw new PricingError('Суббота должна идти вместе с воскресеньем в одном бронировании.');
    }

    throw new PricingError('Воскресенье должно идти вместе с субботой в одном бронировании.');
  }

  return { total, breakdown };
}
