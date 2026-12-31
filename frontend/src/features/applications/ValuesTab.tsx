import { isBeingRead, type ApplicationDetail } from '@heron/shared';
import { ScanText } from 'lucide-react';
import { Alert } from '../../components/Alert';
import { EmptyState } from '../../components/EmptyState';
import { checkValues } from './valueChecks';
import { ValueRow } from './ValueRow';
import styles from './ValuesTab.module.css';

/** The eight values of an application, and how much of them can be trusted. */
export function ValuesTab({ application }: { application: ApplicationDetail }) {
  if (isBeingRead(application.processingStatus)) {
    return (
      <div role="status">
        <EmptyState icon={ScanText}>
          The PDF is being read. This takes a few seconds, and the values then appear here by
          themselves.
        </EmptyState>
      </div>
    );
  }

  const checks = checkValues(application);
  const openCount = checks.filter(({ needsAttention }) => needsAttention).length;
  const hasFailed = application.processingStatus === 'failed';

  return (
    <div className={styles.tab}>
      {hasFailed && (
        <Alert tone="error">
          <p>{application.processingError ?? "The PDF couldn't be read."}</p>
          <p>{describeWayOut(application)}</p>
        </Alert>
      )}
      {!hasFailed && openCount > 0 && (
        <Alert tone="warning">
          {openCount === 1 ? '1 value needs' : `${openCount} values need`} checking against the
          document.
        </Alert>
      )}
      <dl className={styles.values}>
        {checks.map((check) => (
          <ValueRow key={check.field} check={check} />
        ))}
      </dl>
    </div>
  );
}

/** How the values still get in when the system can't read them. */
function describeWayOut({ actions }: ApplicationDetail): string {
  if (actions.includes('edit')) return 'Choose Edit to type them in from the document.';
  if (actions.includes('pick_up')) return 'Pick the application up to type them in yourself.';
  return 'Whoever is responsible for the application can type them in.';
}
