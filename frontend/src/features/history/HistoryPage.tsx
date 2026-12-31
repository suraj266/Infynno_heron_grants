import { AUDIT_ENTITY_TYPES, listHistorySchema, type AuditEntityType } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { withQuery } from '../../api/client';
import { historyQuery } from '../../api/history';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { PageHeader } from '../../components/PageHeader';
import { Pager } from '../../components/Pager';
import { SelectField } from '../../components/SelectField';
import { useCursorPages } from '../../lib/useCursorPages';
import styles from './HistoryPage.module.css';
import { HistoryTimeline } from './HistoryTimeline';

/** An entry is a good deal taller than the row of a table, so a page has fewer of them. */
const ENTRIES_PER_PAGE = 25;

/** What each kind of record is called in the filter. */
const ENTITY_TYPE_LABELS: Readonly<Record<AuditEntityType, string>> = {
  api_key: 'API keys',
  applicant: 'Applicants',
  application: 'Applications',
  comment: 'Comments',
  conflict: 'Conflicts of interest',
  organisation: 'Settings',
  review: 'Reviews',
  round: 'Rounds',
  rule: 'Review rules',
  user: 'Users',
  webhook: 'Webhooks',
};

/**
 * The filter and page are in the address, as those of the application list are. What isn't valid
 * counts as not being there.
 */
const addressSchema = z.object({
  entityType: listHistorySchema.shape.entityType.catch(undefined),
  cursor: listHistorySchema.shape.cursor.catch(undefined),
});

function historyAddress(view: { entityType?: string; cursor?: string }): string {
  return withQuery('/history', view);
}

/** Everything that happened in the organisation, the newest first. For Admins. */
export function HistoryPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { entityType, cursor } = addressSchema.parse(Object.fromEntries(searchParams));
  const { data: history, isPlaceholderData } = useQuery(
    historyQuery({ entityType, cursor, limit: ENTRIES_PER_PAGE }),
  );
  const { showPrevious, showNext } = useCursorPages(cursor, history?.nextCursor, (page) =>
    historyAddress({ entityType, cursor: page }),
  );

  return (
    <>
      <PageHeader title="History" description="Who changed what, and when. The newest is first." />
      <div className={styles.filter}>
        <SelectField
          label="Kind of record"
          name="entityType"
          value={entityType ?? ''}
          onChange={(chosen) => void navigate(historyAddress({ entityType: chosen }))}
        >
          <option value="">Everything</option>
          {AUDIT_ENTITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {ENTITY_TYPE_LABELS[type]}
            </option>
          ))}
        </SelectField>
      </div>
      <Card>
        {!history && <Loading />}
        {history?.items.length === 0 && (
          <EmptyState icon={History}>
            {entityType === undefined
              ? 'Nothing has happened yet. Every change will be listed here.'
              : 'Nothing has happened to records of this kind yet.'}
          </EmptyState>
        )}
        {history !== undefined && history.items.length > 0 && (
          <HistoryTimeline entries={history.items} showsRecords isUpdating={isPlaceholderData} />
        )}
      </Card>
      <Pager onPrevious={showPrevious} onNext={showNext} />
    </>
  );
}
