import { formatMoney, type ApplicationListItem } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardPen } from 'lucide-react';
import { applicationsQuery } from '../../api/applications';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { Pager } from '../../components/Pager';
import { ProgrammeChip } from '../../components/ProgrammeChip';
import { StateChip } from '../../components/StateChip';
import { formatDateTime } from '../../lib/dates';
import { useCursorPages } from '../../lib/useCursorPages';
import { ApplicationName } from '../applications/ApplicationName';
import { describeTotal } from '../applications/describeTotal';
import { useListLocation } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import { NothingOnThisPage } from './NothingOnThisPage';
import { reviewsAddress, toReviewPath } from './reviewAddress';
import styles from './ReviewsPage.module.css';

/**
 * The applications this person took a review of, given or not, the newest first. A review that no
 * longer counts, such as after a conflict of interest, takes its application off the list.
 */
export function TakenReviews({ cursor }: { cursor: string | undefined }) {
  const { id: reviewer, timezone } = useCurrentUser();
  const { search, state } = useListLocation();
  const { data: list, isPlaceholderData } = useQuery(applicationsQuery({ reviewer, cursor }));
  const { showPrevious, showNext } = useCursorPages(cursor, list?.nextCursor, (page) =>
    reviewsAddress('taken', page),
  );

  return (
    <>
      <DataTable
        label="Applications you review"
        columns={columnsFor(timezone)}
        rows={list?.items}
        rowKey={({ id }) => id}
        rowLink={({ id }) => `${toReviewPath(id)}${search}`}
        rowLinkState={state}
        isUpdating={isPlaceholderData}
        empty={
          cursor === undefined ? (
            <EmptyState icon={ClipboardPen}>
              You haven&apos;t taken a review yet. When you do, its application stays here.
            </EmptyState>
          ) : (
            <NothingOnThisPage firstPage={reviewsAddress('taken')} />
          )
        }
      />
      <Pager
        total={list && describeTotal(list.total)}
        onPrevious={showPrevious}
        onNext={showNext}
      />
    </>
  );
}

/** The columns, with times by this person's clock. */
function columnsFor(timezone: string): Column<ApplicationListItem>[] {
  return [
    { header: 'Application', cell: (application) => <ApplicationName application={application} /> },
    { header: 'State', cell: ({ state }) => <StateChip state={state} /> },
    {
      header: 'Programme',
      cell: ({ programme }) => programme && <ProgrammeChip programme={programme} />,
    },
    {
      header: 'Amount',
      align: 'end',
      cell: ({ amountRequestedMinor, round }) =>
        amountRequestedMinor !== null && formatMoney(amountRequestedMinor, round.currency),
    },
    {
      header: 'Received',
      cell: ({ receivedAt }) => (
        <span className={styles.moment}>{formatDateTime(receivedAt, timezone)}</span>
      ),
    },
    { header: 'Final score', align: 'end', cell: ({ finalScore }) => finalScore },
  ];
}
