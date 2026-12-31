import { describe, expect, it, vi } from 'vitest';
import {
  formatDate,
  formatDateTime,
  formatDay,
  formatTimeAndDate,
  hourOfDay,
  localDateAndTime,
} from '../src/lib/dates';
import { timezoneRegions } from '../src/lib/timezones';

describe('formatTimeAndDate', () => {
  it.each([
    ['2026-12-30T14:32:00Z', 'Europe/London', '14:32 on Wednesday 30 December 2026'],
    // Summer time
    ['2026-07-01T14:32:00Z', 'Europe/London', '15:32 on Wednesday 1 July 2026'],
    // Already the next day and year
    ['2026-12-31T20:00:00Z', 'Asia/Kolkata', '01:30 on Friday 1 January 2027'],
    // Midnight is 00, not 24
    ['2026-12-30T05:00:00Z', 'America/New_York', '00:00 on Wednesday 30 December 2026'],
  ])('shows %s in %s as "%s"', (instant, timezone, expected) => {
    expect(formatTimeAndDate(new Date(instant), timezone)).toBe(expected);
  });

  it('falls back to a marked UTC time in a browser that does not know the zone', () => {
    expect(formatTimeAndDate(new Date('2026-12-30T14:32:00Z'), 'Mars/Olympus_Mons')).toBe(
      '14:32 on Wednesday 30 December 2026 (UTC)',
    );
  });
});

describe('the short forms', () => {
  it('show a time from the API by the clock of a timezone', () => {
    expect(formatDateTime('2026-12-30T20:05:00Z', 'Europe/London')).toBe('30 Dec 2026, 20:05');
    expect(formatDateTime('2026-12-30T20:05:00Z', 'Asia/Tokyo')).toBe('31 Dec 2026, 05:05');
    expect(formatDate('2026-12-31T20:05:00Z', 'Asia/Tokyo')).toBe('1 Jan 2027');
  });

  it('show a day without a time as the same day everywhere', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(formatDay('2027-01-20')).toBe('20 Jan 2027');
    vi.unstubAllEnvs();
  });
});

describe('localDateAndTime', () => {
  it('has the day and time of that timezone, as date and time fields hold them', () => {
    const instant = new Date('2027-01-04T18:30:00Z');
    expect(localDateAndTime(instant, 'Europe/London')).toEqual({
      date: '2027-01-04',
      time: '18:30',
    });
    expect(localDateAndTime(instant, 'Asia/Kolkata')).toEqual({
      date: '2027-01-05',
      time: '00:00',
    });
  });

  it('has nothing in a browser that does not know the zone', () => {
    expect(localDateAndTime(new Date(), 'Mars/Olympus')).toBeUndefined();
  });
});

describe('hourOfDay', () => {
  it('is the hour on the clock in that timezone', () => {
    const instant = new Date('2026-12-30T23:30:00Z');
    expect(hourOfDay(instant, 'Europe/London')).toBe(23);
    expect(hourOfDay(instant, 'Asia/Tokyo')).toBe(8);
  });
});

describe('timezoneRegions', () => {
  it('names the city first, inside its region', () => {
    const regions = timezoneRegions('America/Argentina/Buenos_Aires');
    const america = regions.find(({ name }) => name === 'America');
    expect(america?.timezones).toContainEqual({
      id: 'America/Argentina/Buenos_Aires',
      label: 'Buenos Aires, Argentina',
    });
  });

  it('uses the current name of a city that the browser lists under an old one', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['Asia/Calcutta', 'Asia/Tokyo']);
    const asia = timezoneRegions('Asia/Tokyo').find(({ name }) => name === 'Asia');
    expect(asia?.timezones).toEqual([
      { id: 'Asia/Kolkata', label: 'Kolkata' },
      { id: 'Asia/Tokyo', label: 'Tokyo' },
    ]);
  });

  it('always includes the current timezone and UTC, each once', () => {
    const ids = timezoneRegions('Asia/Kolkata').flatMap(({ timezones }) =>
      timezones.map(({ id }) => id),
    );
    expect(ids.filter((id) => id === 'Asia/Kolkata')).toHaveLength(1);
    expect(ids.filter((id) => id === 'UTC')).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
