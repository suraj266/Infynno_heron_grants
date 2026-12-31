import {
  FAILURE_KINDS,
  listFailuresSchema,
  type FailureKind,
  type ProcessingFailure,
} from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck } from 'lucide-react';
import { useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { withQuery } from '../../api/client';
import { failureCountsQuery, failuresQuery } from '../../api/failures';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { PageHeader } from '../../components/PageHeader';
import { Pager } from '../../components/Pager';
import { ViewLinks } from '../../components/ViewLinks';
import { formatDateTime } from '../../lib/dates';
import { useCursorPages } from '../../lib/useCursorPages';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { useCurrentUser } from '../auth/currentUser';
import { describeFailure } from './describeFailure';
import styles from './FailuresPage.module.css';
import { RetryButton } from './RetryButton';

const TITLES: Readonly<Record<FailureKind, string>> = {
  pdf: 'PDFs',
  email: 'Emails',
  webhook: 'Webhooks',
  export: 'Exports',
};

/** When something stops being a failure without anyone running it again. */
const HINTS: Readonly<Record<FailureKind, string>> = {
  pdf: 'Once someone enters the values by hand, an application is no longer listed here.',
  email: 'An email is listed here after it was tried for about a day.',
  webhook: 'A delivery is listed here after it was tried for about a day.',
  export: 'An export is only kept for some days, and so is one that failed.',
};

/** What isn't valid counts as not being there. The first view goes without saying. */
const addressSchema = z.object({
  kind: listFailuresSchema.shape.kind.catch('pdf'),
  cursor: listFailuresSchema.shape.cursor.catch(undefined),
});

function failuresAddress({ kind, cursor }: { kind: FailureKind; cursor?: string }): string {
  return withQuery('/failures', { kind: kind === 'pdf' ? undefined : kind, cursor });
}

/** Everything that failed in the background, one kind at a time. Admins run it again here. */
export function FailuresPage() {
  const [searchParams] = useSearchParams();
  const { kind, cursor } = addressSchema.parse(Object.fromEntries(searchParams));
  const { data: counts } = useQuery(failureCountsQuery);
  const { data: page, isPlaceholderData } = useQuery(failuresQuery({ kind, cursor }));
  const { showPrevious, showNext } = useCursorPages(cursor, page?.nextCursor, (next) =>
    failuresAddress({ kind, cursor: next }),
  );
  const listRef = useRef<HTMLDivElement>(null);
  // What runs again leaves the list, and takes the button that was pressed with it.
  const focusAfterChange = useFocusAfterChange(page?.items.map(({ id }) => id).join() ?? '');

  return (
    <>
      <PageHeader
        title="Failures"
        description="Work in the background that failed and isn't tried any more. Run it again once the cause is solved."
      />
      <ViewLinks
        label="Kinds of failure"
        views={FAILURE_KINDS.map((name) => ({
          label: counts
            ? `${TITLES[name]} (${counts[name].toLocaleString('en-GB')})`
            : TITLES[name],
          to: failuresAddress({ kind: name }),
          isCurrent: name === kind,
        }))}
      />
      <p className={styles.hint}>{HINTS[kind]}</p>
      <div ref={listRef} role="group" aria-label={TITLES[kind]} tabIndex={-1}>
        <DataTable
          label={`${TITLES[kind]} that failed`}
          columns={useColumns(() => focusAfterChange(listRef.current))}
          rows={page?.items}
          rowKey={(failure) => `${failure.kind} ${failure.id}`}
          isUpdating={isPlaceholderData}
          empty={<EmptyState icon={CircleCheck}>Nothing here needs you.</EmptyState>}
        />
      </div>
      <Pager onPrevious={showPrevious} onNext={showNext} />
    </>
  );
}

function useColumns(onRetried: () => void): Column<ProcessingFailure>[] {
  const { timezone } = useCurrentUser();
  return [
    { header: 'What', cell: (failure) => <Subject failure={failure} /> },
    {
      header: 'Why',
      cell: ({ error }) => error ?? 'A technical problem. The log has the details.',
    },
    { header: 'Started', cell: ({ startedAt }) => formatDateTime(startedAt, timezone) },
    {
      header: 'Action',
      align: 'end',
      cell: (failure) => <RetryButton failure={failure} onRetried={onRetried} />,
    },
  ];
}

function Subject({ failure }: { failure: ProcessingFailure }) {
  const { title, detail, to } = describeFailure(failure);
  return (
    <span className={styles.subject}>
      {to === undefined ? <strong>{title}</strong> : <Link to={to}>{title}</Link>}
      <span className={styles.detail}>{detail}</span>
    </span>
  );
}
