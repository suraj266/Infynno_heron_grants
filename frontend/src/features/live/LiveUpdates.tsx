import type { LiveMessage } from '@heron/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  refreshApplication,
  refreshApplicationLists,
  reloadApplications,
} from '../../api/applications';
import { connectLive, type LiveConnection } from '../../api/live';
import { sessionQuery } from '../../api/session';
import { throttle } from '../../lib/throttle';
import { LiveContext, type Live } from './liveContext';

/** A partner system can upload hundreds of applications in a row. Lists follow at this pace. */
const LIST_PAUSE_MS = 3_000;

const NO_VIEWERS: Live['viewers'] = { applicationId: 0, people: [] };

/**
 * Keeps everything on the pages inside it up to date. The API only says that something changed.
 * The pages then load it in the normal way, so they show what this person may see and no more.
 */
export function LiveUpdates({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const connection = useRef<LiveConnection>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [viewers, setViewers] = useState(NO_VIEWERS);

  useEffect(() => {
    const lists = throttle(() => refreshApplicationLists(client), LIST_PAUSE_MS);

    function handleMessage(message: LiveMessage) {
      if (message.type === 'list_changed') lists.call();
      if (message.type === 'application_changed') refreshApplication(client, message.applicationId);
      if (message.type === 'viewers') {
        setViewers({ applicationId: message.applicationId, people: message.viewers });
      }
    }

    connection.current = connectLive({
      onMessage: handleMessage,
      onGap: () => reloadApplications(client),
      onLost: () => {
        setViewers(NO_VIEWERS);
        // If the session has ended, this leads to the sign-in page.
        void client.invalidateQueries({ queryKey: sessionQuery.queryKey });
      },
    });
    return () => {
      lists.cancel();
      connection.current?.close();
    };
  }, [client]);

  // Below the effect that connects, because effects run in this order.
  useEffect(() => connection.current?.show(shown), [shown]);

  const live = useMemo(() => ({ viewers, setShown }), [viewers]);
  return <LiveContext value={live}>{children}</LiveContext>;
}
