import { useOutletContext } from 'react-router';
import type { NavigationItem } from './Navigation';

/** The pages in the navigation that this person may open. `AppLayout` passes them to every page. */
export function useReachablePages(): readonly NavigationItem[] {
  return useOutletContext<readonly NavigationItem[]>();
}
