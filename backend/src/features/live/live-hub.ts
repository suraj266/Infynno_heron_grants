/**
 * The open pages that are connected to this API copy, and what each has to be told. It knows
 * nothing about WebSockets (see live-server.ts).
 */
import type { LiveMessage, NamedRecord } from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import { canSeeApplication } from '../applications/application-access.js';
import type { UserActor } from '../auth/permissions.js';
import type { Announcement } from './announcements.js';
import type { Viewers } from './viewers.js';

/** A page in someone's browser. */
export interface LivePage {
  /** Its own id, because one person can have several pages open. */
  id: string;
  /** Who is signed in there. Their role can change while the page is open. */
  actor: UserActor;
  name: string;
  send(message: LiveMessage): void;
}

export interface LiveHub {
  add(page: LivePage): void;
  remove(page: LivePage): Promise<void>;
  /** The page shows this application now, or none. */
  show(page: LivePage, applicationId: number | null): Promise<void>;
  /** Has to be called regularly for each page, so that it keeps counting as a viewer. */
  refresh(page: LivePage): Promise<void>;
  /** Passes on what an API copy or worker has announced. */
  handle(announcement: Announcement): Promise<void>;
  /** Has every page load its data again, because announcements may have been missed. */
  reloadAll(): void;
}

interface HubDependencies {
  db: Database;
  viewers: Viewers;
  announce: (announcement: Announcement) => void;
}

/** What the hub remembers about a page. */
interface PageState {
  /** The application whose news the page gets. */
  shown: number | null;
  /** The last one it asked for. The page may be further on than `shown`. */
  wanted: number | null;
  /** Ends when everything the page asked for so far is done. */
  turn: Promise<void>;
  /** The viewers it knows of, to stay silent when nothing changed. */
  knownViewers: string;
}

const NOBODY = JSON.stringify([]);

/** Creates the hub of one API copy. */
export function createLiveHub({ db, viewers, announce }: HubDependencies): LiveHub {
  const pages = new Map<LivePage, PageState>();

  function viewOf({ id, actor, name }: LivePage, applicationId: number) {
    return { applicationId, pageId: id, person: { id: actor.userId, name } };
  }

  function announceViewers({ actor }: LivePage, applicationId: number) {
    announce({ type: 'viewers', organisationId: actor.organisationId, applicationId });
  }

  async function startShowing(page: LivePage, state: PageState, applicationId: number) {
    if (!(await canSeeApplication(db, page.actor, applicationId))) return;
    state.shown = applicationId;
    await viewers.keep(viewOf(page, applicationId));
    announceViewers(page, applicationId);
  }

  async function stopShowing(page: LivePage, state: PageState) {
    const applicationId = state.shown;
    if (applicationId === null) return;
    state.shown = null;
    state.knownViewers = NOBODY;
    await viewers.remove(viewOf(page, applicationId));
    announceViewers(page, applicationId);
  }

  /** Does one thing at a time for a page, in the order in which it asked. */
  function inTurn(state: PageState, work: () => Promise<void>): Promise<void> {
    const result = state.turn.then(work);
    // A failure is for whoever asked, and mustn't hold up what comes after it.
    state.turn = result.catch(() => undefined);
    return result;
  }

  function change(page: LivePage, state: PageState, applicationId: number | null) {
    state.wanted = applicationId;
    return inTurn(state, async () => {
      // Someone who moves on quickly has asked for something else in the meantime.
      if (state.wanted !== applicationId || state.shown === applicationId) return;
      await stopShowing(page, state);
      if (applicationId !== null) await startShowing(page, state, applicationId);
    });
  }

  function pagesOf(organisationId: number) {
    return [...pages].filter(([{ actor }]) => actor.organisationId === organisationId);
  }

  async function tellViewers({ organisationId, applicationId }: Announcement) {
    const showing = pagesOf(organisationId).filter(([, { shown }]) => shown === applicationId);
    if (showing.length === 0) return;
    const people = await viewers.list(applicationId);
    for (const [page, state] of showing) {
      const others: NamedRecord[] = people.filter(({ id }) => id !== page.actor.userId);
      const text = JSON.stringify(others);
      // The page can have moved on while Redis was answering.
      if (state.shown !== applicationId || state.knownViewers === text) continue;
      state.knownViewers = text;
      page.send({ type: 'viewers', applicationId, viewers: others });
    }
  }

  function tellChange({ organisationId, applicationId }: Announcement) {
    for (const [page, { shown }] of pagesOf(organisationId)) {
      if (shown === applicationId) page.send({ type: 'application_changed', applicationId });
      // Without saying which one, because this person may not be allowed to know of it.
      page.send({ type: 'list_changed' });
    }
  }

  return {
    add(page) {
      pages.set(page, {
        shown: null,
        wanted: null,
        turn: Promise.resolve(),
        knownViewers: NOBODY,
      });
    },

    async remove(page) {
      const state = pages.get(page);
      pages.delete(page);
      if (state) await change(page, state, null);
    },

    async show(page, applicationId) {
      const state = pages.get(page);
      if (state) await change(page, state, applicationId);
    },

    async refresh(page) {
      const state = pages.get(page);
      if (!state) return;
      await inTurn(state, async () => {
        const applicationId = state.shown;
        if (applicationId === null) return;
        if (await canSeeApplication(db, page.actor, applicationId)) {
          await viewers.keep(viewOf(page, applicationId));
        } else {
          await stopShowing(page, state);
          // The page asks for it again and learns the same.
          page.send({ type: 'application_changed', applicationId });
        }
      });
      // Someone whose laptop was closed doesn't announce that they are gone.
      if (state.shown !== null) {
        const { organisationId } = page.actor;
        await tellViewers({ type: 'viewers', organisationId, applicationId: state.shown });
      }
    },

    async handle(announcement) {
      if (announcement.type === 'viewers') await tellViewers(announcement);
      else tellChange(announcement);
    },

    reloadAll() {
      for (const [page, { shown }] of pages) {
        if (shown !== null) page.send({ type: 'application_changed', applicationId: shown });
        page.send({ type: 'list_changed' });
      }
    },
  };
}
