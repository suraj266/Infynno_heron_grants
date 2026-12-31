/**
 * What the application list shows is kept in the address and nowhere else. The back button, a
 * reload and a shared link then all lead to the same list.
 */
import { listApplicationsSchema } from '@heron/shared';
import { useLocation, useNavigate, type Location } from 'react-router';
import { z } from 'zod';
import { withQuery } from '../../api/client';
import { useCursorPages } from '../../lib/useCursorPages';

export const APPLICATIONS_PATH = '/applications';
export const UPLOAD_PATH = `${APPLICATIONS_PATH}/upload`;
export const EXPORTS_PATH = `${APPLICATIONS_PATH}/exports`;

const { shape } = listApplicationsSchema;

/** What isn't valid, such as a state that doesn't exist, counts as not being there. */
const addressSchema = z.object({
  round: shape.round.catch(undefined),
  state: shape.state.catch(undefined),
  programme: shape.programme.catch(undefined),
  reviewer: shape.reviewer.catch(undefined),
  receivedFrom: shape.receivedFrom.catch(undefined),
  receivedTo: shape.receivedTo.catch(undefined),
  sort: shape.sort.catch('received'),
  direction: shape.direction.catch('desc'),
  cursor: shape.cursor.catch(undefined),
});

/** The filters, order and page of the list. */
export type ListView = z.infer<typeof addressSchema>;

/** The filters by name, in the order they are shown. */
export const FILTERS = [
  'round',
  'state',
  'programme',
  'reviewer',
  'receivedFrom',
  'receivedTo',
] as const;

/** New filters or another order, as text from the controls. Empty text takes a filter away. */
export type ListChanges = Partial<Record<Exclude<keyof ListView, 'cursor'>, string>>;

/** The address of the list with some filters and an order. */
export function listAddress(view: Partial<Record<keyof ListView, string | number>>): string {
  return withQuery(APPLICATIONS_PATH, {
    ...view,
    // The usual order goes without saying, which keeps addresses short.
    sort: view.sort === 'received' ? undefined : view.sort,
    direction: view.direction === 'desc' ? undefined : view.direction,
  });
}

/**
 * Where the list is. Links to its drawers pass on `search` and `state`, so that it stays as it is
 * behind them.
 */
export function useListLocation(): Location<unknown> {
  return useLocation();
}

/** What the list shows now, and how to show something else. */
export function useListView() {
  const { search } = useListLocation();
  const navigate = useNavigate();
  const view = addressSchema.parse(Object.fromEntries(new URLSearchParams(search)));

  return {
    view,
    isFiltered: FILTERS.some((name) => view[name] !== undefined),
    /** Changes filters or the order, and starts at the first page again. */
    change: (changes: ListChanges) =>
      void navigate(listAddress({ ...view, ...changes, cursor: undefined })),
  };
}

/** The ways to the pages of the list before and after the one that is shown. */
export function useListPages(view: ListView, nextCursor: string | null | undefined) {
  return useCursorPages(view.cursor, nextCursor, (cursor) => listAddress({ ...view, cursor }));
}

/** Takes the open drawer away. The page it was opened from keeps its filters and page. */
export function useCloseDrawer(): () => void {
  const { search, state } = useListLocation();
  const navigate = useNavigate();
  // The page above it in the router, because more than one page can open an application.
  return () => void navigate({ pathname: '..', search }, { state });
}

/** The path of the drawer that shows one application. */
export function applicationPath(id: number): string {
  return `${APPLICATIONS_PATH}/${id}`;
}
