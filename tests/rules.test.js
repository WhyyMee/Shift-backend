import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkShift, computeOvertime, localDate } from '../src/rules.js';

const at = (d, h) => new Date(Date.parse(`2026-11-${String(d).padStart(2, '0')}T00:00:00+05:30`) + h * 3600_000).toISOString();
const shift = (d, a, b, id = 1) => ({ id, starts_at: at(d, a), ends_at: at(d, b) });
const worked = (d, a, b) => ({ clock_in: at(d, a), clock_out: at(d, b) });
const total = (rows, k) => rows.reduce((t, r) => t + r[k], 0) / 60;

test('accepts a valid shift', () => assert.equal(checkShift(shift(2, 9, 17), []), null));
test('rejects partial and contained overlaps', () => {
  for (const [a, b] of [[16, 20], [7, 10], [10, 12], [8, 18]])
    assert.match(checkShift(shift(2, a, b), [shift(2, 9, 17)]), /Overlaps/);
});
test('enforces 8 hour rest, including back-to-back', () => {
  assert.match(checkShift(shift(2, 17, 19), [shift(2, 9, 17)]), /rest/);
  assert.equal(checkShift(shift(3, 1, 5), [shift(2, 9, 17)]), null);
});
test('limits shift length', () => {
  assert.match(checkShift(shift(2, 9, 9.5), []), /at least/);
  assert.match(checkShift(shift(2, 6, 19), []), /exceed/);
});
test('daily overtime starts after 9 hours', () => {
  assert.equal(total(computeOvertime([worked(2, 8, 17)]), 'overtime'), 0);
  assert.equal(total(computeOvertime([worked(2, 8, 18.5)]), 'overtime'), 1.5);
});
test('weekly overtime starts after 48 regular hours', () => {
  const rows = computeOvertime([2, 3, 4, 5, 6, 7].map(d => worked(d, 8, 17)));
  assert.equal(total(rows, 'overtime'), 6);
});
test('daily and weekly overtime are not double counted', () => {
  const rows = computeOvertime([2, 3, 4, 5, 6, 7].map(d => worked(d, 7, 17)));
  assert.equal(total(rows, 'regular'), 48);
  assert.equal(total(rows, 'overtime'), 12);
});
test('overnight shift belongs to its IST start date', () => {
  assert.equal(localDate(at(2, 22)), '2026-11-02');
  assert.equal(computeOvertime([worked(2, 22, 30)]).length, 1);
});
