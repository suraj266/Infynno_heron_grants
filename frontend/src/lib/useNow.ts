import { useEffect, useState } from 'react';

const MINUTE = 60_000;

/** The current time, updated as each minute starts, for clocks that show hours and minutes. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const untilNextMinute = MINUTE - (now.getTime() % MINUTE);
    const timer = setTimeout(() => setNow(new Date()), untilNextMinute);
    return () => clearTimeout(timer);
  }, [now]);

  return now;
}
