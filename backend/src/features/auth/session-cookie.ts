import type { IncomingMessage } from 'node:http';
import type { CookieOptions, Response } from 'express';

const COOKIE_NAME = 'heron_session';
const HOUR_MS = 3_600_000;

/** Puts the session token in the browser's cookie, and removes it again. */
export interface SessionCookie {
  set(res: Response, token: string): void;
  clear(res: Response): void;
}

interface SessionCookieOptions {
  /** Whether browsers may send the cookie only over HTTPS. */
  isSecure: boolean;
  sessionHours: number;
}

/** The session token that a request came with. Undefined if there is none. */
export function readSessionToken({ headers }: IncomingMessage): string | undefined {
  // The token has no characters that need decoding, so splitting the header is enough.
  for (const pair of (headers.cookie ?? '').split(';')) {
    const [name, value] = pair.trim().split('=');
    if (name === COOKIE_NAME && value) return value;
  }
  return undefined;
}

/** Creates the session cookie with this environment's settings. */
export function createSessionCookie({
  isSecure,
  sessionHours,
}: SessionCookieOptions): SessionCookie {
  const attributes: CookieOptions = {
    // Scripts can't read it, so a script injected into a page can't steal the session.
    httpOnly: true,
    // Other sites can link to us, but their forms and scripts don't send it.
    sameSite: 'lax',
    secure: isSecure,
    path: '/',
  };

  return {
    set(res, token) {
      res.cookie(COOKIE_NAME, token, { ...attributes, maxAge: sessionHours * HOUR_MS });
    },
    clear(res) {
      res.clearCookie(COOKIE_NAME, attributes);
    },
  };
}
