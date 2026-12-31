import type { Applicant } from '@heron/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Building2, SearchX } from 'lucide-react';
import { applicantsQuery } from '../../api/applicants';
import { describeError } from '../../api/errors';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { LoadingFailed } from '../../components/LoadingFailed';
import { formatDate } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './ApplicantsTable.module.css';
import { ApplicantTypeChip } from './ApplicantTypeChip';

interface ApplicantsTableProps {
  /** Part of the name, or empty for all applicants. */
  search: string;
  onOpen: (applicant: Applicant) => void;
}

/** The applicants whose name fits the search, with more of them on request. */
export function ApplicantsTable({ search, onOpen }: ApplicantsTableProps) {
  const { timezone } = useCurrentUser();
  const list = useInfiniteQuery({
    ...applicantsQuery(search),
    // Shown below the search field, so that what was typed there stays.
    throwOnError: false,
  });
  const applicants = list.data?.pages.flatMap(({ items }) => items);
  const hasSeveralPages = list.hasNextPage || (list.data?.pages.length ?? 0) > 1;

  if (list.isLoadingError) {
    return <LoadingFailed error={list.error} onRetry={() => void list.refetch()} />;
  }
  return (
    <>
      <DataTable
        label="Applicants"
        columns={columnsIn(timezone)}
        rows={applicants}
        rowKey={({ id }) => id}
        onOpenRow={onOpen}
        isUpdating={list.isPlaceholderData}
        empty={
          search === '' ? (
            <EmptyState icon={Building2}>
              No applicants yet. Add the first one, so that you can link applications to it.
            </EmptyState>
          ) : (
            <EmptyState icon={SearchX}>
              No name contains “{search}”. Check the spelling, or add a new applicant.
            </EmptyState>
          )
        }
      />
      <div className={styles.footer}>
        <p role="status">{applicants && describeCount(applicants.length, list.hasNextPage)}</p>
        {list.isFetchNextPageError && <Alert tone="error">{describeError(list.error)}</Alert>}
        {hasSeveralPages && (
          <Button
            variant="secondary"
            // Not taken away after the last page, because it would take keyboard focus with it.
            isDisabled={!list.hasNextPage}
            isBusy={list.isFetchingNextPage}
            busyLabel="Loading"
            onClick={() => void list.fetchNextPage()}
          >
            Load more
          </Button>
        )}
      </div>
    </>
  );
}

function columnsIn(timezone: string): Column<Applicant>[] {
  return [
    { header: 'Name', cell: ({ name }) => name },
    { header: 'Type', cell: ({ type }) => <ApplicantTypeChip type={type} /> },
    {
      header: 'Bank account',
      cell: ({ bankAccount }) =>
        bankAccount ? (
          `Saved ${formatDate(bankAccount.savedAt, timezone)} by ${bankAccount.savedBy}`
        ) : (
          <span className={styles.none}>None</span>
        ),
    },
  ];
}

/** How much of the list is in view. The API doesn't count what is left. */
function describeCount(count: number, hasMore: boolean): string {
  if (count === 0) return '';
  if (hasMore) return `The first ${count} applicants`;
  return count === 1 ? '1 applicant' : `${count} applicants`;
}
