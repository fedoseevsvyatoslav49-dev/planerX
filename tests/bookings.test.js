import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BookingValidationError,
  inclusiveDayCount,
  isValidISODate,
  rangesOverlap,
  validateBookingInput,
} from '../src/bookings.js';

const baseInput = {
  name: 'Анна',
  start_date: '2026-12-05',
  end_date: '2026-12-06',
};

test('validates and normalizes a booking input', () => {
  const result = validateBookingInput({
    name: '  Анна  ',
    start_date: '2026-12-05',
    end_date: '2026-12-06',
    campus: '  2  ',
    room: '',
    note: '   ',
  });
  assert.deepEqual(result, {
    name: 'Анна',
    start_date: '2026-12-05',
    end_date: '2026-12-06',
    campus: '2',
    room: null,
    note: null,
  });
});

test('requires a client name', () => {
  assert.throws(
    () => validateBookingInput({ ...baseInput, name: '' }),
    (error) => error instanceof BookingValidationError && /имя клиента/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, name: '   ' }),
    (error) => error instanceof BookingValidationError,
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, name: null }),
    (error) => error instanceof BookingValidationError,
  );
});

test('rejects a non-string client name', () => {
  assert.throws(
    () => validateBookingInput({ ...baseInput, name: 42 }),
    (error) => error instanceof BookingValidationError && /строкой/.test(error.message),
  );
});

test('enforces text length limits', () => {
  assert.throws(
    () => validateBookingInput({ ...baseInput, name: 'a'.repeat(101) }),
    (error) => error instanceof BookingValidationError && /100/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, campus: 'a'.repeat(51) }),
    (error) => error instanceof BookingValidationError && /50/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, room: 'a'.repeat(51) }),
    (error) => error instanceof BookingValidationError && /50/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, note: 'a'.repeat(501) }),
    (error) => error instanceof BookingValidationError && /500/.test(error.message),
  );
});

test('accepts text at the maximum length', () => {
  const result = validateBookingInput({
    ...baseInput,
    name: 'a'.repeat(100),
    campus: 'c'.repeat(50),
    room: 'r'.repeat(50),
    note: 'n'.repeat(500),
  });
  assert.equal(result.name.length, 100);
  assert.equal(result.campus.length, 50);
  assert.equal(result.room.length, 50);
  assert.equal(result.note.length, 500);
});

test('rejects unknown fields', () => {
  assert.throws(
    () => validateBookingInput({ ...baseInput, price: 1 }),
    (error) => error instanceof BookingValidationError && /Неизвестное поле: price/.test(error.message),
  );
});

test('rejects non-object payloads', () => {
  for (const payload of [null, [], 'booking', 42]) {
    assert.throws(
      () => validateBookingInput(payload),
      (error) => error instanceof BookingValidationError,
    );
  }
});

test('rejects invalid dates and reversed ranges', () => {
  assert.throws(
    () => validateBookingInput({ ...baseInput, start_date: '2026-02-30' }),
    (error) => error instanceof BookingValidationError && /Некорректная дата начала/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, start_date: '2026-12-10', end_date: '2026-12-01' }),
    (error) => error instanceof BookingValidationError && /раньше/.test(error.message),
  );
  assert.throws(
    () => validateBookingInput({ ...baseInput, end_date: '2026-12-06T00:00:00Z' }),
    (error) => error instanceof BookingValidationError && /Некорректная дата окончания/.test(error.message),
  );
});

test('enforces the inclusive 60 day maximum', () => {
  assert.equal(inclusiveDayCount('2026-01-01', '2026-03-01'), 60);
  assert.equal(inclusiveDayCount('2026-01-01', '2026-03-02'), 61);
  assert.equal(inclusiveDayCount('2026-12-05', '2026-12-05'), 1);
  validateBookingInput({
    name: 'Анна',
    start_date: '2026-01-01',
    end_date: '2026-03-01',
  });
  assert.throws(
    () => validateBookingInput({
      name: 'Анна',
      start_date: '2026-01-01',
      end_date: '2026-03-02',
    }),
    (error) => error instanceof BookingValidationError && /60/.test(error.message),
  );
});

test('validates real ISO dates', () => {
  assert.equal(isValidISODate('2024-02-29'), true);
  assert.equal(isValidISODate('2026-12-04'), true);
  assert.equal(isValidISODate('2023-02-29'), false);
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(isValidISODate('2026-04-31'), false);
  assert.equal(isValidISODate('2026-13-01'), false);
  assert.equal(isValidISODate('2026-00-10'), false);
  assert.equal(isValidISODate('2026-1-01'), false);
  assert.equal(isValidISODate('2026-12-01T00:00:00Z'), false);
  assert.equal(isValidISODate(20261201), false);
});

test('detects overlapping inclusive ranges', () => {
  assert.equal(rangesOverlap('2026-12-10', '2026-12-12', '2026-12-11', '2026-12-13'), true);
  assert.equal(rangesOverlap('2026-12-10', '2026-12-12', '2026-12-10', '2026-12-10'), true);
  assert.equal(rangesOverlap('2026-12-10', '2026-12-20', '2026-12-12', '2026-12-14'), true);
  assert.equal(rangesOverlap('2026-12-12', '2026-12-14', '2026-12-10', '2026-12-20'), true);
});

test('allows adjacent and disjoint ranges', () => {
  assert.equal(rangesOverlap('2026-12-10', '2026-12-10', '2026-12-11', '2026-12-11'), false);
  assert.equal(rangesOverlap('2026-12-11', '2026-12-11', '2026-12-10', '2026-12-10'), false);
  assert.equal(rangesOverlap('2026-12-01', '2026-12-03', '2026-12-05', '2026-12-07'), false);
  assert.equal(rangesOverlap('2026-12-05', '2026-12-07', '2026-12-01', '2026-12-03'), false);
});
