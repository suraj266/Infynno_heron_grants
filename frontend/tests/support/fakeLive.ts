import { LIVE_PATH, type LiveMessage, type LiveRequest } from '@heron/shared';
import { act } from '@testing-library/react';
import { vi } from 'vitest';

/** The connections that the app has opened in this test, the newest last. */
const connections: FakeWebSocket[] = [];

/** Whether connecting works. */
let isApiThere = true;

/** Takes the place of the browser's WebSocket. It connects at once and reaches nobody. */
class FakeWebSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: LiveRequest[] = [];

  constructor(readonly url: string) {
    connections.push(this);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      this.readyState = isApiThere ? FakeWebSocket.OPEN : 3;
      if (isApiThere) this.onopen?.();
      else this.onclose?.();
    });
  }

  send(text: string) {
    this.sent.push(JSON.parse(text) as LiveRequest);
  }

  close() {
    this.readyState = 3;
  }
}

/** Has to be called before each test, because every page of the app connects. */
export function installFakeLive(): void {
  connections.length = 0;
  isApiThere = true;
  vi.stubGlobal('WebSocket', FakeWebSocket);
}

/** What the API does with the page's connection for live updates. */
export const fakeLive = {
  /** Sends a message to the page. */
  say(message: LiveMessage) {
    act(() => newest().onmessage?.({ data: JSON.stringify(message) }));
  },
  /** Loses the connection, as when an API copy stops. */
  drop() {
    act(() => {
      const connection = newest();
      connection.close();
      connection.onclose?.();
    });
  },
  /** Loses it for good, as when no API copy can be reached any more. */
  dropForGood() {
    isApiThere = false;
    this.drop();
  },
  /** The application that the API thinks the page shows. */
  shown: () => newest().sent.at(-1)?.viewing ?? null,
  address: () => newest().url,
  count: () => connections.length,
  isConnected: () => connections.at(-1)?.readyState === FakeWebSocket.OPEN,
};

function newest(): FakeWebSocket {
  const connection = connections.at(-1);
  if (!connection) throw new Error(`Nothing has connected to ${LIVE_PATH}`);
  return connection;
}
