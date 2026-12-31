import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { createApp, type AppDependencies } from './app.js';
import { startLiveUpdates } from './features/live/live-updates.js';
import { createServices, type ServiceDependencies } from './services.js';

/**
 * Longer than the 60 seconds after which load balancers close an idle connection. If we closed it
 * first, a request already on its way would fail.
 */
const KEEP_ALIVE_MS = 65_000;

/** A running API. */
export interface RunningServer {
  port: number;
  /**
   * Reports "not ready" at once, takes no new connections, lets open requests finish, tells open
   * pages to connect to another copy, and then closes the connections to MySQL, Redis and the file
   * storage.
   */
  stop(): Promise<void>;
}

/** Starts the API on a port, or on any free one for port 0. */
export async function startServer(
  dependencies: ServiceDependencies & Pick<AppDependencies, 'config'>,
  port: number,
): Promise<RunningServer> {
  const { db, redis, storage } = dependencies;
  const services = createServices(dependencies);
  let isShuttingDown = false;

  const server = createServer(
    createApp({ ...dependencies, services, isShuttingDown: () => isShuttingDown }),
  );
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  // Closing the server closes only the connections that are idle at that moment. One that was still
  // busy would stay open for its whole keep-alive time, and hold up the shutdown.
  server.on('request', (_req, res) => {
    res.once('close', () => {
      if (isShuttingDown) server.closeIdleConnections();
    });
  });
  server.listen(port);
  // This also fails if the server can't start, for example because the port is taken.
  await once(server, 'listening');
  const live = startLiveUpdates({ ...dependencies, server, auth: services.auth });

  return {
    port: portOf(server),
    async stop() {
      isShuttingDown = true;
      const closed = once(server, 'close');
      server.close();
      await live.stop();
      await closed;
      await db.destroy();
      redis.disconnect();
      storage.close();
    },
  };
}

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Not listening on a port');
  return address.port;
}
