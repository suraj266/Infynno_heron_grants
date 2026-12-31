import type { Server } from 'node:http';
import type { Redis } from 'ioredis';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { Logger } from '../../infrastructure/logger.js';
import type { AuthService } from '../auth/auth.service.js';
import { announceChanges, createAnnouncer, listenToAnnouncements } from './announcements.js';
import { createLiveHub } from './live-hub.js';
import { startLiveServer } from './live-server.js';
import { createViewers } from './viewers.js';

/** Often enough that nginx, which closes a connection after a minute of silence, never does. */
const HEARTBEAT_MS = 20_000;
/** A page that misses two checks in a row no longer counts as a viewer. */
const HEARTBEATS_KEPT = 2.5;

interface LiveUpdatesOptions {
  /** The server that also answers the normal requests. */
  server: Server;
  db: Database;
  redis: Redis;
  auth: Pick<AuthService, 'findSession'>;
  clock: Clock;
  logger: Logger;
  /** Tests don't want to wait that long. */
  heartbeatMs?: number;
}

/**
 * Tells open pages what has changed, whichever API copy they are connected to and whichever copy
 * or worker made the change (docs/decisions/008-live-updates.md). Everything goes through Redis,
 * also for pages of this copy, so there is only one way that has to work.
 */
export function startLiveUpdates({
  server,
  db,
  redis,
  auth,
  clock,
  logger,
  heartbeatMs = HEARTBEAT_MS,
}: LiveUpdatesOptions): { stop: () => Promise<void> } {
  const announce = createAnnouncer(redis);
  announceChanges(db, announce);

  const viewers = createViewers(redis, clock, heartbeatMs * HEARTBEATS_KEPT);
  const hub = createLiveHub({ db, viewers, announce });
  const stopListening = listenToAnnouncements(redis, {
    onAnnouncement(announcement) {
      hub.handle(announcement).catch((error: unknown) => {
        logger.debug({ err: error }, 'An announcement could not be passed on');
      });
    },
    onGap: () => hub.reloadAll(),
  });
  const sockets = startLiveServer({ server, hub, auth, logger, heartbeatMs });

  return {
    async stop() {
      stopListening();
      await sockets.stop();
    },
  };
}
