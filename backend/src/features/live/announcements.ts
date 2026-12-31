/** Passes the news about applications to every API copy, through Redis. */
import type { Redis } from 'ioredis';
import type { Database, Transaction } from '../../infrastructure/database.js';
import { afterCommit, databaseOf } from '../../infrastructure/transaction.js';

/** Something that open pages have to know about one application. */
export interface Announcement {
  /** `changed`: it isn't what it was. `viewers`: someone has opened or closed it. */
  type: 'changed' | 'viewers';
  organisationId: number;
  applicationId: number;
}

type Announce = (announcement: Announcement) => void;

/** How the changes made through each connection pool are announced. */
const announcers = new WeakMap<Database, Announce>();

/**
 * Creates the function that announces something. Nothing waits for it: without Redis there are no
 * live updates, and everything else goes on.
 */
export function createAnnouncer(redis: Redis): Announce {
  return (announcement) => {
    redis.publish(channelOf(redis), JSON.stringify(announcement)).catch(() => undefined);
  };
}

/** From now on, every change that is saved through `db` is announced. */
export function announceChanges(db: Database, announce: Announce): void {
  announcers.set(db, announce);
}

/**
 * Announces, once the transaction is committed, that it has changed an application. The history
 * calls this for each entry it writes. So a change can't be saved without being announced, and no
 * service has to think of it.
 */
export function announceChange(tx: Transaction, organisationId: number, applicationId: number) {
  const announce = announcers.get(databaseOf(tx));
  // Commands such as the seed don't tell anyone.
  if (!announce) return;
  afterCommit(tx, () => announce({ type: 'changed', organisationId, applicationId }));
}

interface Listener {
  onAnnouncement: Announce;
  /** Redis is back after it was away, and nobody knows what was announced in the meantime. */
  onGap: () => void;
}

/** Listens to what any API copy or worker announces. Returns the way to stop. */
export function listenToAnnouncements(
  redis: Redis,
  { onAnnouncement, onGap }: Listener,
): () => void {
  const channel = channelOf(redis);
  // A connection that listens can't be used for anything else. Its name shows in Redis what it is.
  const subscriber = redis.duplicate({ autoResubscribe: false, connectionName: channel });
  let wasListening = false;

  subscriber.on('ready', () => {
    subscriber
      .subscribe(channel)
      .then(() => {
        if (wasListening) onGap();
        wasListening = true;
      })
      // The connection was lost again, and it is ready again after the next attempt.
      .catch(() => undefined);
  });
  subscriber.on('message', (_channel, text) => onAnnouncement(JSON.parse(text) as Announcement));
  // The main connection to the same Redis already reports this.
  subscriber.on('error', () => undefined);
  return () => subscriber.disconnect();
}

/** ioredis puts its prefix in front of keys, but not in front of channels. */
function channelOf(redis: Redis): string {
  return `${redis.options.keyPrefix ?? ''}live`;
}
