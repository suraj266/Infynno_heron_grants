import type { ApplicationHistory } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { applicationHistoryQuery } from '../../api/applications';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { HistoryTimeline } from '../history/HistoryTimeline';
import styles from './HistoryTab.module.css';

/** Why someone doesn't see the whole history. */
const LEFT_OUT: Readonly<Record<ApplicationHistory['leftOut'], string | null>> = {
  nothing: null,
  reviews: 'Reviews are left out until you have given yours.',
  details: 'This shows how the application moved. Admins can see every change to it.',
};

/** What happened to one application, from its upload to the last change. */
export function HistoryTab({ applicationId }: { applicationId: number }) {
  const {
    data: history,
    error,
    refetch,
  } = useQuery({
    ...applicationHistoryQuery(applicationId),
    // Shown in the tab, so that the rest of the application stays usable.
    throwOnError: false,
  });

  if (!history) {
    return error ? <LoadingFailed error={error} onRetry={() => void refetch()} /> : <Loading />;
  }
  const leftOut = LEFT_OUT[history.leftOut];
  return (
    <>
      {leftOut !== null && <p className={styles.note}>{leftOut}</p>}
      {history.entries.length === 0 ? (
        <EmptyState icon={History}>Nothing has happened to this application yet.</EmptyState>
      ) : (
        <HistoryTimeline entries={history.entries} />
      )}
    </>
  );
}
