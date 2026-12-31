/**
 * The WebSocket at /api/live, through which open pages hear about changes
 * (docs/decisions/008-live-updates.md). Express doesn't see these requests, so what its middleware
 * does for the others happens here: checking the origin and the session.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { LIVE_PATH, liveRequestSchema } from '@heron/shared';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { Logger } from '../../infrastructure/logger.js';
import { isSameOrigin } from '../../middleware/same-origin.js';
import type { ActiveSession, AuthService } from '../auth/auth.service.js';
import { readSessionToken } from '../auth/session-cookie.js';
import type { LiveHub, LivePage } from './live-hub.js';

/** Pages only send the id of an application. */
const MAX_MESSAGE_BYTES = 1_024;
/** Standard codes for closing a WebSocket: this server stops, and the client isn't allowed in. */
const GOING_AWAY = 1_001;
const POLICY_VIOLATION = 1_008;
/** How long a page may take to answer that the connection can close. */
const CLOSE_TIME_LIMIT_MS = 1_000;

interface LiveServerOptions {
  server: Server;
  hub: LiveHub;
  auth: Pick<AuthService, 'findSession'>;
  logger: Logger;
  /** How often each connection is checked, and its session with it. */
  heartbeatMs: number;
}

/** The open WebSockets of this API copy. */
export interface LiveServer {
  /** Takes no new connections and closes those that are open. */
  stop(): Promise<void>;
}

interface Connection {
  page: LivePage;
  token: string;
  socket: WebSocket;
  /** Whether the browser has answered since the last check. */
  isAlive: boolean;
}

/** Accepts WebSockets on the server that also answers the normal requests. */
export function startLiveServer({
  server,
  hub,
  auth,
  logger,
  heartbeatMs,
}: LiveServerOptions): LiveServer {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const connections = new Set<Connection>();
  let isStopping = false;
  /** Ends when every page that has left so far is no longer counted as a viewer. */
  let leaving: Promise<unknown> = Promise.resolve();

  /** Live updates are an extra. When Redis or MySQL is away, pages just stay as they are. */
  function ignoreFailure(error: unknown) {
    logger.debug({ err: error }, 'A live update failed');
  }

  async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    // A browser that goes away at this moment must not stop the API.
    socket.on('error', () => socket.destroy());
    if (isStopping) return refuse(socket, '503 Service Unavailable');
    if (req.url?.split('?')[0] !== LIVE_PATH) return refuse(socket, '404 Not Found');
    // Browsers let any website open a WebSocket to us, and send our cookie with it.
    if (!isSameOrigin(req.headers)) return refuse(socket, '403 Forbidden');
    const token = readSessionToken(req);
    const session = token && (await auth.findSession(token));
    if (!token || !session) return refuse(socket, '401 Unauthorized');
    sockets.handleUpgrade(req, socket, head, (webSocket) => connect(webSocket, token, session));
  }

  function connect(socket: WebSocket, token: string, { actor, user }: ActiveSession) {
    const page: LivePage = {
      id: randomUUID(),
      actor,
      name: user.name,
      send: (message) => socket.send(JSON.stringify(message)),
    };
    const connection: Connection = { page, token, socket, isAlive: true };
    connections.add(connection);
    hub.add(page);

    socket.on('pong', () => (connection.isAlive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      connections.delete(connection);
      leaving = Promise.all([leaving, hub.remove(page).catch(ignoreFailure)]);
    });
    socket.on('message', (data) => {
      const message = liveRequestSchema.safeParse(parseJson(data));
      if (message.success) hub.show(page, message.data.viewing).catch(ignoreFailure);
    });
    // Stopping can have started while the session was looked up.
    if (isStopping) socket.close(GOING_AWAY);
  }

  /** Drops a page that no longer answers, or whose session has ended since the last check. */
  async function check(connection: Connection) {
    const { page, token, socket } = connection;
    if (!connection.isAlive) return socket.terminate();
    connection.isAlive = false;
    // The browser answers a ping by itself, but only the page can see a message.
    socket.ping();
    page.send({ type: 'alive' });

    const session = await auth.findSession(token);
    if (!session) return socket.close(POLICY_VIOLATION);
    page.actor = session.actor;
    await hub.refresh(page);
  }

  async function checkAll() {
    // One after the other, so that many open pages don't take all database connections at once.
    for (const connection of [...connections]) await check(connection).catch(ignoreFailure);
  }

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    handleUpgrade(req, socket, head).catch((error: unknown) => {
      logger.warn({ err: error }, 'A WebSocket could not be opened');
      refuse(socket, '503 Service Unavailable');
    });
  });

  let checking = Promise.resolve();
  let isChecking = false;
  const heartbeat = setInterval(() => {
    // The next round waits if the database is slow.
    if (isChecking) return;
    isChecking = true;
    checking = checkAll().finally(() => (isChecking = false));
  }, heartbeatMs);

  return {
    async stop() {
      isStopping = true;
      clearInterval(heartbeat);
      await Promise.all([...connections].map(({ socket }) => closeSocket(socket)));
      await Promise.all([checking, leaving]);
    },
  };
}

/** Closes a connection, and doesn't wait long for a browser that doesn't answer. */
function closeSocket(socket: WebSocket): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => socket.terminate(), CLOSE_TIME_LIMIT_MS);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.close(GOING_AWAY);
  });
}

/** Answers a request that doesn't become a WebSocket. */
function refuse(socket: Duplex, status: string): void {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Undefined for what isn't JSON. */
function parseJson(data: RawData): unknown {
  try {
    return JSON.parse((data as Buffer).toString('utf8'));
  } catch {
    return undefined;
  }
}
