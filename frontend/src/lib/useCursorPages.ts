import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';

/**
 * The API only says where the next page starts. So each entry in the browser's history keeps the
 * cursors of the pages before it, the first page's being an empty text.
 */
const historySchema = z.object({ earlierPages: z.array(z.string()) });

/** The ways to the pages beside this one, for a `Pager`. Undefined where there is none. */
interface CursorPages {
  showPrevious: (() => void) | undefined;
  showNext: (() => void) | undefined;
}

/**
 * Moves through a list one page at a time, with the page in the address. `cursor` is where the
 * page that is open starts, `nextCursor` comes from the API, and `addressOf` gives the address of
 * the same list at another page.
 */
export function useCursorPages(
  cursor: string | undefined,
  nextCursor: string | null | undefined,
  addressOf: (cursor: string | undefined) => string,
): CursorPages {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: history } = historySchema.safeParse(location.state);
  const earlierPages = history?.earlierPages ?? [];

  const show = (page: string | undefined, pagesBefore: string[]) =>
    void navigate(addressOf(page), { state: { earlierPages: pagesBefore } });

  return {
    // Someone who came by a shared link has no earlier pages in their history, so for them this
    // leads to the first page.
    showPrevious:
      cursor === undefined ? undefined : () => show(earlierPages.at(-1), earlierPages.slice(0, -1)),
    showNext: nextCursor ? () => show(nextCursor, [...earlierPages, cursor ?? '']) : undefined,
  };
}
