import { useCallback, useEffect, useRef } from 'react';

/**
 * Gives focus a new place when a change to a list takes it from the button that was used, because
 * the button moves or goes away. Keyboard users would otherwise start at the top of the page again.
 *
 * @param change A text that becomes another one with every such change.
 * @returns Call it with where focus has to be after the change.
 */
export function useFocusAfterChange(change: string): (target: HTMLElement | null) => void {
  const target = useRef<HTMLElement>(null);

  useEffect(() => {
    // Only when nothing has focus. Someone may have gone on to something else by now.
    if (document.activeElement === document.body) target.current?.focus();
  }, [change]);

  return useCallback((element) => {
    target.current = element;
  }, []);
}
