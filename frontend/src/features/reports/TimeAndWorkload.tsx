import type { DecisionTimeReport, PendingReviewsReport, ReportPeriod } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck, Clock } from 'lucide-react';
import { decisionTimeQuery, pendingReviewsQuery } from '../../api/reports';
import { Card } from '../../components/Card';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { PersonLabel } from '../../components/PersonLabel';
import { ProgressBar } from '../../components/ProgressBar';
import styles from './TimeAndWorkload.module.css';

/** How long decisions take, and who still has reviews to give. One works without the other. */
export function TimeAndWorkload({ period }: { period: ReportPeriod }) {
  const time = useQuery({ ...decisionTimeQuery(period), throwOnError: false });
  const workload = useQuery({ ...pendingReviewsQuery(period), throwOnError: false });

  return (
    <div className={styles.cards}>
      <Card title="Time to decide">
        {time.data && <DecisionTime report={time.data} />}
        {time.isPending && <Loading />}
        {time.isLoadingError && (
          <LoadingFailed error={time.error} onRetry={() => void time.refetch()} />
        )}
      </Card>
      <Card title="Pending reviews">
        {workload.data && <PendingReviews reviewers={workload.data} />}
        {workload.isPending && <Loading />}
        {workload.isLoadingError && (
          <LoadingFailed error={workload.error} onRetry={() => void workload.refetch()} />
        )}
      </Card>
    </div>
  );
}

function DecisionTime({ report: { decided, averageDays } }: { report: DecisionTimeReport }) {
  if (averageDays === null) {
    return <EmptyState icon={Clock}>There are no decisions to measure.</EmptyState>;
  }
  const days = averageDays.toLocaleString('en-GB', { maximumFractionDigits: 1 });
  return (
    <>
      <p className={styles.figure}>
        {days} {days === '1' ? 'day' : 'days'}
      </p>
      <p className={styles.explanation}>
        on average, from receiving an application to awarding or declining it.{' '}
        {decided === 1
          ? '1 application was decided.'
          : `${decided.toLocaleString('en-GB')} applications were decided.`}
      </p>
    </>
  );
}

function PendingReviews({ reviewers }: { reviewers: PendingReviewsReport }) {
  const [busiest] = reviewers;
  if (!busiest) {
    return <EmptyState icon={ClipboardCheck}>There are no pending reviews.</EmptyState>;
  }
  return (
    <ul className={styles.reviewers}>
      {reviewers.map(({ reviewer, pending }) => (
        <li key={reviewer.id} className={styles.reviewer}>
          <PersonLabel name={reviewer.name} />
          <ProgressBar value={pending} max={busiest.pending}>
            {pending.toLocaleString('en-GB')} pending
          </ProgressBar>
        </li>
      ))}
    </ul>
  );
}
