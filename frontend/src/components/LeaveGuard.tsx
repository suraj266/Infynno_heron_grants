import { useEffect } from 'react';
import { NavigationType, useBlocker } from 'react-router';
import type { FormInModal } from './modalContext';

/**
 * Asks before the browser's own buttons lose what is typed in a dialog or drawer: Back, Forward,
 * and those that reload or close the tab. On the page only while there is something to lose.
 */
export function LeaveGuard({ form }: { form: FormInModal }) {
  // Nothing else has to be stopped. Links are out of reach behind a dialog, and the app itself only
  // goes somewhere after saving or asking.
  const blocker = useBlocker(({ historyAction }) => historyAction === NavigationType.Pop);

  useEffect(() => {
    if (blocker.state === 'blocked') form.askToDiscard(blocker.proceed, blocker.reset);
  }, [blocker, form]);

  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);

  return null;
}
