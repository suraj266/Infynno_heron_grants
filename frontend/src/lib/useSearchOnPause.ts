import { useEffect, useEffectEvent } from 'react';

/** Long enough that a request isn't sent for every letter, and short enough to feel immediate. */
const PAUSE_MS = 300;

/** The API refuses longer searches. No name is longer either. */
export const MAX_SEARCH_LENGTH = 200;

/** Searches by itself once someone stops typing. Does nothing while `typed` was searched already. */
export function useSearchOnPause(
  typed: string,
  searched: string,
  onSearch: (text: string) => void,
): void {
  const search = useEffectEvent(onSearch);

  useEffect(() => {
    if (typed === searched) return;
    const timer = setTimeout(() => search(typed), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, searched]);
}
