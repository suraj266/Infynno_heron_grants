import { DateTime } from 'luxon';

/**
 * The moment at which clocks in a timezone show this date ("2027-01-31") and time ("17:00")
 * (docs/decisions/004-dates-and-closing-times.md).
 *
 * On the days when clocks change, a time that is skipped moves on by the gap, and one that comes
 * twice means the first.
 */
export function toInstant(date: string, time: string, timezone: string): Date {
  const local = DateTime.fromISO(`${date}T${time}`, { zone: timezone });
  if (!local.isValid) throw new Error(`Not a local time: ${date} ${time} ${timezone}`);
  const [first = local] = local
    .getPossibleOffsets()
    .toSorted((a, b) => a.toMillis() - b.toMillis());
  return first.toJSDate();
}

/** The first moment of a day in a timezone. */
export function startOfDay(date: string, timezone: string): Date {
  return toInstant(date, '00:00', timezone);
}

/**
 * The first moment of the day after, which is where a range that includes this day ends. It is
 * the start of that day by the same rule, so that no moment falls between two days.
 */
export function startOfNextDay(date: string, timezone: string): Date {
  const nextDate = DateTime.fromISO(date, { zone: 'utc' }).plus({ days: 1 });
  return startOfDay(nextDate.toFormat('yyyy-MM-dd'), timezone);
}

/** A month by the clocks of one timezone. */
export interface Month {
  /** Such as "2026-12". */
  name: string;
  from: Date;
  /** Not included itself. */
  before: Date;
}

/** The month that it is now in a timezone and those before it, the oldest first. */
export function lastMonths(count: number, now: Date, timezone: string): Month[] {
  // Only the names are worked out here, so UTC keeps changing clocks out of it.
  const current = DateTime.fromJSDate(now, { zone: timezone }).setZone('utc', {
    keepLocalTime: true,
  });
  const firstDay = (monthsAgo: number) =>
    current.startOf('month').minus({ months: monthsAgo }).toFormat('yyyy-MM-dd');
  return Array.from({ length: count }, (_, index) => {
    const monthsAgo = count - 1 - index;
    return {
      name: firstDay(monthsAgo).slice(0, 'yyyy-MM'.length),
      from: startOfDay(firstDay(monthsAgo), timezone),
      before: startOfDay(firstDay(monthsAgo - 1), timezone),
    };
  });
}
