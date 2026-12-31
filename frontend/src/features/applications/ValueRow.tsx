import type { ApplicationField } from '@heron/shared';
import {
  Banknote,
  Building2,
  CalendarDays,
  FolderKanban,
  Hash,
  Hourglass,
  Mail,
  Pencil,
  Shapes,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { Chip } from '../../components/Chip';
import { ConfidenceMeter } from '../../components/ConfidenceMeter';
import { APPLICATION_FIELD_LABELS } from '../../lib/labels';
import type { ValueCheck } from './valueChecks';
import styles from './ValueRow.module.css';

const ICONS: Readonly<Record<ApplicationField, LucideIcon>> = {
  applicantName: Building2,
  charityNumber: Hash,
  projectTitle: FolderKanban,
  amountRequestedMinor: Banknote,
  projectStartDate: CalendarDays,
  durationMonths: Hourglass,
  contactEmail: Mail,
  programme: Shapes,
};

/** One value: what it is now, how sure the reading was, and where in the PDF it came from. */
export function ValueRow({ check }: { check: ValueCheck }) {
  const { field, text, read, original, needsAttention } = check;
  const Icon = ICONS[field];
  const isCorrected = original !== undefined;

  return (
    <div className={styles.row} data-attention={needsAttention}>
      <dt className={styles.label}>
        <Icon />
        {APPLICATION_FIELD_LABELS[field]}
      </dt>
      <dd className={styles.content}>
        <div className={styles.main}>
          <span className={text === null ? styles.missing : styles.value}>{text ?? 'Missing'}</span>
          {isCorrected ? (
            <Chip tone="blue" icon={Pencil}>
              Corrected
            </Chip>
          ) : (
            read && <ConfidenceMeter confidence={read.confidence} />
          )}
        </div>
        {isCorrected && (
          <p className={styles.detail}>
            {original === null ? 'Nothing was found in the PDF.' : `Read as ${original}.`}
          </p>
        )}
        {read?.sourceText && (
          <p className={styles.detail}>
            From the PDF: <q>{read.sourceText}</q>
          </p>
        )}
        {read?.warning && !isCorrected && (
          <p className={styles.warning}>
            <TriangleAlert />
            {read.warning}
          </p>
        )}
      </dd>
    </div>
  );
}
