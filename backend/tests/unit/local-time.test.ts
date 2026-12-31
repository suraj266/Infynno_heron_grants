import { describe, expect, it } from 'vitest';
import {
  lastMonths,
  startOfDay,
  startOfNextDay,
  toInstant,
} from '../../src/infrastructure/local-time.js';

describe('toInstant', () => {
  it.each([
    ['in winter', '2027-01-31', '17:00', 'Europe/London', '2027-01-31T17:00:00.000Z'],
    ['in summer', '2027-07-31', '17:00', 'Europe/London', '2027-07-31T16:00:00.000Z'],
    ['far away', '2027-01-31', '17:00', 'America/New_York', '2027-01-31T22:00:00.000Z'],
    // Clocks go from 01:00 to 02:00, so 01:30 never happens and becomes 02:30.
    ['when it is skipped', '2027-03-28', '01:30', 'Europe/London', '2027-03-28T01:30:00.000Z'],
    // Clocks go from 02:00 back to 01:00, so 01:30 happens at 00:30 and at 01:30 UTC.
    ['when it comes twice', '2027-10-31', '01:30', 'Europe/London', '2027-10-31T00:30:00.000Z'],
  ])('finds the moment %s', (_case, date, time, timezone, expected) => {
    expect(toInstant(date, time, timezone).toISOString()).toBe(expected);
  });
});

it('knows where a day starts and ends, even one with 23 hours', () => {
  expect(startOfDay('2027-03-28', 'Europe/London').toISOString()).toBe('2027-03-28T00:00:00.000Z');
  expect(startOfNextDay('2027-03-28', 'Europe/London').toISOString()).toBe(
    '2027-03-28T23:00:00.000Z',
  );
});

it('leaves no gap between two days when midnight comes twice', () => {
  // In the Azores, clocks go from 01:00 back to 00:00, so 00:00 happens at 00:00 and 01:00 UTC.
  const firstMidnight = '2026-10-25T00:00:00.000Z';
  expect(startOfNextDay('2026-10-24', 'Atlantic/Azores').toISOString()).toBe(firstMidnight);
  expect(startOfDay('2026-10-25', 'Atlantic/Azores').toISOString()).toBe(firstMidnight);
});

it('goes back through months without a gap, also over the end of a year and changing clocks', () => {
  const now = new Date('2027-04-15T12:00:00.000Z');
  const months = lastMonths(5, now, 'Europe/London');

  expect(months.map(({ name }) => name)).toEqual([
    '2026-12',
    '2027-01',
    '2027-02',
    '2027-03',
    '2027-04',
  ]);
  expect(months.map(({ from }) => from.toISOString())).toEqual([
    '2026-12-01T00:00:00.000Z',
    '2027-01-01T00:00:00.000Z',
    '2027-02-01T00:00:00.000Z',
    '2027-03-01T00:00:00.000Z',
    // Summer time began in March.
    '2027-03-31T23:00:00.000Z',
  ]);
  expect(months.slice(0, -1).map(({ before }) => before)).toEqual(
    months.slice(1).map(({ from }) => from),
  );
});
