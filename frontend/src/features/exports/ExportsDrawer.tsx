import { EXPORT_DAYS, type ApplicationExport, type ExportStatus } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CircleAlert,
  CircleCheck,
  Clock,
  Download,
  FileSpreadsheet,
  Pencil,
  type LucideIcon,
} from 'lucide-react';
import { exportFileAddress, exportsQuery } from '../../api/exports';
import { buttonClass } from '../../components/buttonClass';
import { Chip } from '../../components/Chip';
import { Drawer } from '../../components/Drawer';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import type { Tone } from '../../components/tones';
import { formatDateTime } from '../../lib/dates';
import { usePageTitle } from '../../lib/usePageTitle';
import { useCloseDrawer } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import styles from './ExportsDrawer.module.css';

const TITLE = 'Exports';

/** The CSV files that this person asked for. They are written whether or not this is open. */
export function ExportsDrawer() {
  usePageTitle(TITLE);
  const closeDrawer = useCloseDrawer();
  const {
    data: exports,
    error,
    refetch,
  } = useQuery({
    ...exportsQuery,
    // Shown in the drawer, so that the list behind it stays usable.
    throwOnError: false,
  });

  return (
    <Drawer title={TITLE} onClose={closeDrawer}>
      <p className={styles.explanation}>
        Large files take a few minutes. You can close this and come back. Files are deleted after{' '}
        {EXPORT_DAYS} days.
      </p>
      {!exports && !error && <Loading />}
      {!exports && error && <LoadingFailed error={error} onRetry={() => void refetch()} />}
      {exports?.length === 0 && (
        <EmptyState icon={FileSpreadsheet}>
          No exports yet. Export CSV above the list writes the applications that match its filters
          to a file.
        </EmptyState>
      )}
      {exports !== undefined && exports.length > 0 && (
        <ul className={styles.exports} aria-label="Your exports">
          {exports.map((item) => (
            <li key={item.id} className={styles.export}>
              <ExportSummary item={item} />
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}

const STATUS_LOOKS: Readonly<
  Record<ExportStatus, { label: string; tone: Tone; icon: LucideIcon }>
> = {
  queued: { label: 'Waiting', tone: 'amber', icon: Clock },
  running: { label: 'Being written', tone: 'blue', icon: Pencil },
  ready: { label: 'Ready', tone: 'green', icon: CircleCheck },
  failed: { label: 'Failed', tone: 'red', icon: CircleAlert },
};

function ExportSummary({ item }: { item: ApplicationExport }) {
  const { timezone } = useCurrentUser();
  const { id, status, filters, createdAt, expiresAt } = item;
  const { label, tone, icon } = STATUS_LOOKS[status];
  const startedAt = formatDateTime(createdAt, timezone);

  return (
    <>
      <p className={styles.heading}>
        <span className={styles.moment}>{startedAt}</span>
        {/* Read out when it changes. The number of rows isn't, because it changes all the time. */}
        <span role="status">
          <Chip tone={tone} icon={icon}>
            {label}
          </Chip>
        </span>
      </p>
      <p>{filters.length > 0 ? filters.join(', ') : 'All applications'}</p>
      <p className={styles.detail}>{describeProgress(item)}</p>
      {status === 'ready' && (
        <div className={styles.download}>
          <a
            href={exportFileAddress(id)}
            download
            className={buttonClass({ variant: 'secondary', size: 'small' })}
          >
            <Download />
            Download CSV <span className="visually-hidden">of {startedAt}</span>
          </a>
          {expiresAt !== null && (
            <span className={styles.detail}>Until {formatDateTime(expiresAt, timezone)}</span>
          )}
        </div>
      )}
    </>
  );
}

function describeProgress({ status, rowsWritten }: ApplicationExport): string {
  const written = `${rowsWritten.toLocaleString('en-GB')} ${rowsWritten === 1 ? 'application' : 'applications'}`;
  switch (status) {
    case 'queued':
      return 'Starts in a moment.';
    case 'running':
      return `${written} so far`;
    case 'ready':
      return written;
    case 'failed':
      return "The file couldn't be written. Start the export again from the list.";
  }
}
