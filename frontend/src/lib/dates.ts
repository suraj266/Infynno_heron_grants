/** Dates are shown the British way everywhere: day before month, and a 24-hour clock. */
const LOCALE = 'en-GB';

const LONG: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};
const SHORT_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
const SHORT_DATE_TIME: Intl.DateTimeFormatOptions = {
  ...SHORT_DATE,
  hour: '2-digit',
  minute: '2-digit',
};
const NUMERIC: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
};

/** The time and date in a timezone, such as "14:32 on Wednesday 30 December 2026". */
export function formatTimeAndDate(instant: Date, timezone: string): string {
  return inTimezone(instant, timezone, LONG, ({ hour, minute, weekday, day, month, year }) => {
    return `${hour}:${minute} on ${weekday} ${day} ${month} ${year}`;
  });
}

/** The day on which something happened, such as "30 Dec 2026". Takes a time from the API. */
export function formatDate(utcTime: string, timezone: string): string {
  return inTimezone(new Date(utcTime), timezone, SHORT_DATE, ({ day, month, year }) => {
    return `${day} ${month} ${year}`;
  });
}

/** When something happened, such as "30 Dec 2026, 14:32". Takes a time from the API. */
export function formatDateTime(utcTime: string, timezone: string): string {
  return inTimezone(new Date(utcTime), timezone, SHORT_DATE_TIME, (parts) => {
    return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
  });
}

/**
 * A day without a time, such as a project's start: "2027-01-20" becomes "20 Jan 2027".
 *
 * It is the same day for everyone. JavaScript reads such a text as midnight in UTC, so it has to be
 * shown in UTC too. West of London it would otherwise become the day before.
 */
export function formatDay(day: string): string {
  return formatDate(day, 'UTC');
}

/** A month such as "2026-12" for a chart: "Dec" below it, and "Dec 2026" where there is room. */
export function formatMonth(month: string): { shortLabel: string; label: string } {
  const [, shortLabel = month, year = ''] = formatDay(`${month}-01`).split(' ');
  return { shortLabel, label: `${shortLabel} ${year}` };
}

/**
 * What calendars and clocks show in a timezone, in the form of the date and time fields:
 * "2026-12-31" and "17:05". Undefined if the browser doesn't know the timezone.
 */
export function localDateAndTime(
  instant: Date,
  timezone: string,
): { date: string; time: string } | undefined {
  const local = localParts(instant, timezone, NUMERIC);
  return (
    local && {
      date: `${local.year}-${local.month}-${local.day}`,
      time: `${local.hour}:${local.minute}`,
    }
  );
}

/** The hour of the day in a timezone, from 0 to 23. */
export function hourOfDay(instant: Date, timezone: string): number {
  const local = localParts(instant, timezone, LONG);
  return local ? Number(local.hour) : instant.getUTCHours();
}

type DateParts = Partial<Record<Intl.DateTimeFormatPartTypes, string>>;

/** Shows a moment by a timezone's clock, in an order that doesn't depend on the browser. */
function inTimezone(
  instant: Date,
  timezone: string,
  options: Intl.DateTimeFormatOptions,
  arrange: (parts: DateParts) => string,
): string {
  const local = localParts(instant, timezone, options);
  if (local) return arrange(local);
  // An old browser may not know a zone the API accepts. A clearly marked UTC time is still right.
  return `${inTimezone(instant, 'UTC', options, arrange)} (UTC)`;
}

/** What the clock and calendar show in a timezone, or nothing if the browser doesn't know it. */
function localParts(
  instant: Date,
  timezone: string,
  options: Intl.DateTimeFormatOptions,
): DateParts | undefined {
  const parts = formatterFor(timezone, options)?.formatToParts(instant);
  return parts && Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function formatterFor(
  timezone: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat | undefined {
  try {
    // Midnight is 00, not 24.
    return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: timezone, hourCycle: 'h23' });
  } catch {
    // The only option that can be refused is the timezone.
    return undefined;
  }
}
