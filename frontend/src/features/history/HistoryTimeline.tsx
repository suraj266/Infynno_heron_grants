import type { AuditAction, HistoryEntry } from '@heron/shared';
import { ArrowRight, Bird, KeyRound, Milestone, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../components/Avatar';
import { DescriptionList } from '../../components/DescriptionList';
import { formatDateTime } from '../../lib/dates';
import { applicationPath } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import { describeAction } from './describeAction';
import { describeField, describeValue } from './describeChange';
import styles from './HistoryTimeline.module.css';

interface HistoryTimelineProps {
  entries: readonly HistoryEntry[];
  /** Names the record of every entry. Left out where they are all about the same one. */
  showsRecords?: boolean;
  /** True while these are still the entries of the last page or filter. They stay, but faded. */
  isUpdating?: boolean;
}

/** What happened, one entry below the other in the order they are given: who, what and when. */
export function HistoryTimeline({
  entries,
  showsRecords = false,
  isUpdating = false,
}: HistoryTimelineProps) {
  return (
    <ol className={styles.timeline} aria-busy={isUpdating}>
      {entries.map((entry) => (
        <li key={entry.id} className={styles.entry}>
          <Marker actor={entry.actor} />
          <div className={styles.content}>
            <Heading entry={entry} />
            {showsRecords && <RecordName entry={entry} />}
            <Changes entry={entry} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The sentence, and when it happened by the clock of whoever reads it. */
function Heading({ entry }: { entry: HistoryEntry }) {
  const { timezone } = useCurrentUser();
  const name = nameOf(entry.actor);
  const action = describeAction(entry);
  return (
    <div className={styles.heading}>
      <p className={styles.sentence}>
        {name === null ? (
          startWithCapital(action)
        ) : (
          <>
            <strong className={styles.name}>{name}</strong> {action}
          </>
        )}
      </p>
      <time className={styles.time} dateTime={entry.at}>
        {formatDateTime(entry.at, timezone)}
      </time>
    </div>
  );
}

function startWithCapital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What to call whoever did it. Null if this person may not know who it was. */
function nameOf(actor: HistoryEntry['actor']): string | null {
  switch (actor?.type) {
    case undefined:
      return null;
    case 'system':
      return 'Heron Grants';
    case 'api_key':
      return actor.name === null ? 'An API key' : `${actor.name} (API key)`;
    case 'user':
      return actor.name ?? 'Someone';
  }
}

/** Decoration only, to follow one person down the page. The sentence has the name. */
function Marker({ actor }: Pick<HistoryEntry, 'actor'>) {
  if (actor?.type === 'user') return <Avatar name={nameOf(actor) ?? ''} />;
  const Icon = actor === null ? Milestone : MARKER_ICONS[actor.type];
  return (
    <span className={styles.marker}>
      <Icon />
    </span>
  );
}

const MARKER_ICONS: Readonly<Record<'api_key' | 'system', LucideIcon>> = {
  api_key: KeyRound,
  system: Bird,
};

/** Actions that can only be about one record: the organisation, or whoever did it. */
const CLEAR_WITHOUT_RECORD: ReadonlySet<AuditAction> = new Set<AuditAction>([
  'conflict.declared',
  'conflict.removed',
  'settings.updated',
  'user.password_changed',
]);

/** Which record it is about, with a link if there is a page for it. */
function RecordName({ entry: { action, application, subject } }: { entry: HistoryEntry }) {
  let record: ReactNode = subject.name;
  if (application) record = <Link to={applicationPath(application.id)}>{application.name}</Link>;
  if (record === null || CLEAR_WITHOUT_RECORD.has(action)) return null;
  return <p className={styles.record}>{record}</p>;
}

/** Each changed field with its old and new value. */
function Changes({ entry: { changes, currency } }: { entry: HistoryEntry }) {
  const fields = Object.entries(changes);
  if (fields.length === 0) return null;

  return (
    <div className={styles.changes}>
      <DescriptionList
        items={fields.map(([field, { from, to }]) => ({
          label: describeField(field),
          value: (
            <Change
              // Something that had no value before didn't really change, so it only has a new one.
              from={from === null ? null : describeValue(field, from, currency)}
              to={describeValue(field, to, currency)}
            />
          ),
        }))}
      />
    </div>
  );
}

function Change({ from, to }: { from: string | null; to: string }) {
  if (from === null) return <span className={styles.value}>{to}</span>;
  return (
    <>
      <span className={`${styles.value} ${styles.old}`}>{from}</span>
      <ArrowRight className={styles.arrow} />
      <span className="visually-hidden"> changed to </span>
      <span className={styles.value}>{to}</span>
    </>
  );
}
