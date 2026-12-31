import { formatMoney, type ToReviewItem } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { toReviewQuery } from '../../api/reviews';
import { Chip } from '../../components/Chip';
import { DataTable, type Column } from '../../components/DataTable';
import { Pager } from '../../components/Pager';
import { PriorityBadge } from '../../components/PriorityBadge';
import { ProgrammeChip } from '../../components/ProgrammeChip';
import { formatDateTime } from '../../lib/dates';
import { useCursorPages } from '../../lib/useCursorPages';
import { ApplicationName } from '../applications/ApplicationName';
import { describeTotal } from '../applications/describeTotal';
import { useListLocation } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import { NothingOnThisPage } from './NothingOnThisPage';
import { NothingToReview } from './NothingToReview';
import { reviewsAddress, toReviewPath } from './reviewAddress';
import styles from './ReviewsPage.module.css';

/** The applications where this person has a review to give or can take a place. */
export function WaitingReviews({ cursor }: { cursor: string | undefined }) {
  const { timezone } = useCurrentUser();
  const { search, state } = useListLocation();
  const { data: list, isPlaceholderData } = useQuery(toReviewQuery({ cursor }));
  const { showPrevious, showNext } = useCursorPages(cursor, list?.nextCursor, (page) =>
    reviewsAddress('waiting', page),
  );

  return (
    <>
      <DataTable
        label="Applications to review"
        columns={columnsFor(timezone)}
        rows={list?.items}
        rowKey={({ id }) => id}
        rowLink={({ id }) => `${toReviewPath(id)}${search}`}
        rowLinkState={state}
        isUpdating={isPlaceholderData}
        empty={
          cursor === undefined ? (
            <NothingToReview />
          ) : (
            <NothingOnThisPage firstPage={reviewsAddress('waiting')} />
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
function columnsFor(timezone: string): Column<ToReviewItem>[] {
  return [
    { header: 'Application', cell: (application) => <ApplicationName application={application} /> },
    {
      header: 'Priority',
      cell: ({ priority }) => priority && <PriorityBadge priority={priority} />,
    },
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
    {
      header: 'Places',
      cell: ({ hasPlace, openPlaces }) =>
        hasPlace ? (
          <Chip tone="purple">Your review is open</Chip>
        ) : (
          `${openPlaces} ${openPlaces === 1 ? 'place' : 'places'} open`
        ),
    },
  ];
}
