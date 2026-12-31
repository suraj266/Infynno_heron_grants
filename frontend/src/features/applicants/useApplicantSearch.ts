import { useState } from 'react';
import { describeError } from '../../api/errors';

/** The part of a query result that a search needs, for a query of any kind. */
interface SearchResult {
  error: Error | null;
  isPending: boolean;
  isPlaceholderData: boolean;
  refetch: () => Promise<unknown>;
}

/**
 * Keeps what someone searches applicants for, and connects the query for it to a `ComboboxField`.
 *
 * Use the query with `throwOnError: false`. The field shows the error in its list, while an error
 * page would take away everything around it.
 */
export function useApplicantSearch(firstSearch = '') {
  const [search, setSearch] = useState(firstSearch);

  function fieldFor({ error, isPending, isPlaceholderData, refetch }: SearchResult) {
    return {
      onSearch: (text: string) => {
        setSearch(text);
        // The same text again wouldn't start a new request by itself.
        if (error && text === search) void refetch();
      },
      isLoading: isPending || isPlaceholderData,
      searchError: error ? describeError(error) : undefined,
    };
  }

  return { search, fieldFor };
}
