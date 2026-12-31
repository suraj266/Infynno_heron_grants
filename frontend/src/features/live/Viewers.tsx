import type { NamedRecord } from '@heron/shared';
import { Avatar } from '../../components/Avatar';
import { useViewers } from './liveContext';
import styles from './Viewers.module.css';

/** More names than this are counted instead. */
const MAX_NAMES = 3;

const LIST_FORMAT = new Intl.ListFormat('en-GB');

/** Who else has this application open right now. Shows nothing while that is nobody. */
export function Viewers({ applicationId }: { applicationId: number }) {
  const viewers = useViewers(applicationId);

  return (
    // On the page before anyone is in it, because only changes to it are read out.
    <div role="status">
      {viewers.length > 0 && (
        <span className={styles.viewers}>
          <span className={styles.avatars}>
            {viewers.slice(0, MAX_NAMES).map(({ id, name }) => (
              <Avatar key={id} name={name} />
            ))}
          </span>
          {describeViewers(viewers)}
        </span>
      )}
    </div>
  );
}

/** For example "Amara Okafor and Ben Carter are also viewing this". */
function describeViewers(viewers: readonly NamedRecord[]): string {
  const names = viewers.slice(0, MAX_NAMES).map(({ name }) => name);
  const rest = viewers.length - names.length;
  if (rest > 0) names.push(rest === 1 ? '1 other' : `${rest} others`);
  return `${LIST_FORMAT.format(names)} ${viewers.length === 1 ? 'is' : 'are'} also viewing this`;
}
