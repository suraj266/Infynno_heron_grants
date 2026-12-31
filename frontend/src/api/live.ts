/** The WebSocket through which the API says what has changed (docs/decisions/008-live-updates.md). */
import { LIVE_PATH, type LiveMessage, type LiveRequest } from '@heron/shared';

/** The API sends something every 20 seconds. After this long without, the connection is dead. */
const SILENCE_LIMIT_MS = 50_000;

/** Each failed attempt doubles the wait for the next one, up to the longest. */
const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 30_000;

interface LiveListener {
  onMessage: (message: LiveMessage) => void;
  /** Connected again. Nobody knows what has changed in the meantime. */
  onGap: () => void;
  /** Not connected any more, or not yet. The end of the session can be the reason. */
  onLost: () => void;
}

/** Stays connected until it is closed, whatever happens to the network or the API. */
export interface LiveConnection {
  /** Says which application the page shows now, or null for none. */
  show: (applicationId: number | null) => void;
  close: () => void;
}

/** Connects to the API, and connects again whenever that fails. */
export function connectLive({ onMessage, onGap, onLost }: LiveListener): LiveConnection {
  let socket: WebSocket;
  let viewing: number | null = null;
  let failures = 0;
  let hasGap = false;
  let retryTimer: ReturnType<typeof setTimeout>;
  let silenceTimer: ReturnType<typeof setTimeout>;

  function open() {
    socket = new WebSocket(liveAddress());
    socket.onopen = () => {
      failures = 0;
      waitForMessage();
      if (viewing !== null) sendViewing();
      if (hasGap) onGap();
      hasGap = false;
    };
    socket.onmessage = ({ data }) => {
      waitForMessage();
      onMessage(JSON.parse(data as string) as LiveMessage);
    };
    socket.onclose = tryAgain;
  }

  function tryAgain() {
    leave();
    hasGap = true;
    onLost();
    // The random part keeps all open pages from coming back to a restarted API at once.
    const delay = Math.min(FIRST_RETRY_MS * 2 ** failures, LONGEST_RETRY_MS);
    retryTimer = setTimeout(open, delay * (0.5 + Math.random() / 2));
    failures += 1;
  }

  function waitForMessage() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(tryAgain, SILENCE_LIMIT_MS);
  }

  function sendViewing() {
    const message: LiveRequest = { viewing };
    socket.send(JSON.stringify(message));
  }

  /** Closing a dead connection can take the browser minutes, so nobody waits for that. */
  function leave() {
    clearTimeout(silenceTimer);
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
  }

  open();
  return {
    show(applicationId) {
      viewing = applicationId;
      if (socket.readyState === WebSocket.OPEN) sendViewing();
    },
    close() {
      clearTimeout(retryTimer);
      leave();
    },
  };
}

/** Older browsers only accept a full address with the scheme of WebSockets. */
function liveAddress(): string {
  const address = new URL(LIVE_PATH, window.location.href);
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
  return address.href;
}
