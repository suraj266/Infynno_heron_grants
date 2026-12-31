import type { NamedRecord } from '@heron/shared';
import { createContext, useContext, useEffect } from 'react';

/** What the pages and the connection for live updates tell each other. */
export interface Live {
  /** Who else has the shown application open. */
  viewers: { applicationId: number; people: readonly NamedRecord[] };
  /** Says which application is on the page, or null for none. */
  setShown: (applicationId: number | null) => void;
}

/** Filled in by `LiveUpdates`. */
export const LiveContext = createContext<Live | null>(null);

const NOBODY: readonly NamedRecord[] = [];

/**
 * Tells the API that this person has an application open, for as long as the component is on the
 * page. Returns who else has it open.
 */
export function useViewers(applicationId: number): readonly NamedRecord[] {
  const live = useContext(LiveContext);
  if (live === null) throw new Error('useViewers was called outside LiveUpdates');
  const { viewers, setShown } = live;

  useEffect(() => {
    setShown(applicationId);
    return () => setShown(null);
  }, [applicationId, setShown]);

  return viewers.applicationId === applicationId ? viewers.people : NOBODY;
}
