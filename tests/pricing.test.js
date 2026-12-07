import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PricingError,
  quoteBooking,
} from '../src/pricing.js';

test('prices Monday through Thursday at 890 per day', () => {
  const result = quoteBooking('2026-12-07', '2026-12-10');
  assert.equal(result.total, 3560);
  assert.equal(result.breakdown.length, 4);
  for (const item of result.breakdown) {
    assert.equal(item.amount, 890);
    assert.equal(typeof item.label, 'string');
    assert.ok(item.label.length > 0);
  }
});

test('prices a standalone Friday at 1190', () => {
  const result = quoteBooking('2026-12-04', '2026-12-04');
  assert.equal(result.total, 1190);
  assert.deepEqual(result.breakdown.map((item) => item.amount), [1190]);
});

test('prices Saturday and Sunday together at 1890', () => {
  const result = quoteBooking('2026-12-05', '2026-12-06');
  assert.equal(result.total, 1890);
  assert.deepEqual(result.breakdown.map((item) => item.amount), [1890]);
  assert.match(result.breakdown[0].label, /^Сб–Вс/);
});

test('prices Friday through Sunday as a 2690 package', () => {
  const result = quoteBooking('2026-12-04', '2026-12-06');
  assert.equal(result.total, 2690);
  assert.deepEqual(result.breakdown.map((item) => item.amount), [2690]);
  assert.match(result.breakdown[0].label, /^Пт–Вс/);
});

test('prices multiple full weekends separately', () => {
  const result = quoteBooking('2026-12-04', '2026-12-13');
  assert.equal(result.total, 8940);
  assert.deepEqual(
    result.breakdown.map((item) => item.amount),
    [2690, 890, 890, 890, 890, 2690],
  );
  assert.equal(result.breakdown.filter((item) => item.amount === 2690).length, 2);
});

test('prices a mix of weekend pairs, weekdays and packages', () => {
  const result = quoteBooking('2026-12-05', '2026-12-14');
  assert.equal(result.total, 9030);
  assert.deepEqual(
    result.breakdown.map((item) => item.amount),
    [1890, 890, 890, 890, 890, 2690, 890],
  );
});

test('breakdown always adds up to the total', () => {
  const result = quoteBooking('2026-12-04', '2027-01-11');
  const sum = result.breakdown.reduce((total, item) => total + item.amount, 0);
  assert.equal(sum, result.total);
});

test('rejects Saturday without Sunday', () => {
  assert.throws(
    () => quoteBooking('2026-12-05', '2026-12-05'),
    (error) => error instanceof PricingError && /Суббота/.test(error.message),
  );
  assert.throws(
    () => quoteBooking('2026-12-04', '2026-12-05'),
    (error) => error instanceof PricingError && /Суббота/.test(error.message),
  );
});

test('rejects Sunday without Saturday', () => {
  assert.throws(
    () => quoteBooking('2026-12-06', '2026-12-06'),
    (error) => error instanceof PricingError && /Воскресенье/.test(error.message),
  );
  assert.throws(
    () => quoteBooking('2026-12-06', '2026-12-07'),
    (error) => error instanceof PricingError && /Воскресенье/.test(error.message),
  );
});

test('accepts a Friday followed by a complete weekend', () => {
  const result = quoteBooking('2026-12-04', '2026-12-07');
  assert.equal(result.total, 3580);
  assert.deepEqual(result.breakdown.map((item) => item.amount), [2690, 890]);
});

test('rejects invalid, impossible and reversed dates', () => {
  assert.throws(
    () => quoteBooking('2026-02-30', '2026-03-02'),
    (error) => error instanceof PricingError && error.message === 'Некорректная дата начала.',
  );
  assert.throws(
    () => quoteBooking('2026-12-01', '2026-04-31'),
    (error) => error instanceof PricingError && error.message === 'Некорректная дата окончания.',
  );
  assert.throws(
    () => quoteBooking('04.12.2026', '2026-12-05'),
    (error) => error instanceof PricingError,
  );
  assert.throws(
    () => quoteBooking('2026-12-10', '2026-12-01'),
    (error) => error instanceof PricingError && /раньше/.test(error.message),
  );
});

test('rejects missing dates', () => {
  assert.throws(
    () => quoteBooking('', '2026-12-05'),
    (error) => error instanceof PricingError && error.message === 'Укажите дату начала.',
  );
  assert.throws(
    () => quoteBooking('2026-12-05', undefined),
    (error) => error instanceof PricingError && error.message === 'Укажите дату окончания.',
  );
});

test('enforces the 60 day maximum', () => {
  const exact = quoteBooking('2026-01-01', '2026-03-01');
  assert.ok(exact.total > 0);
  assert.throws(
    () => quoteBooking('2026-01-01', '2026-03-02'),
    (error) => error instanceof PricingError && /60/.test(error.message),
  );
});
