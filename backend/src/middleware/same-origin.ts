import type { IncomingHttpHeaders } from 'node:http';
import type { RequestHandler } from 'express';
import { AppError } from '../errors.js';

const METHODS_THAT_ONLY_READ = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses a request that would change data if another website sent it from our user's browser.
 * The cookie's SameSite attribute already stops most of these; this also stops the rest, such as
 * those from another subdomain.
 */
export const requireSameOrigin: RequestHandler = (req, _res, next) => {
  if (!METHODS_THAT_ONLY_READ.has(req.method) && !isSameOrigin(req.headers)) {
    throw new AppError('forbidden', 'foreign_origin', 'This request came from another website');
  }
  next();
};

/** Whether the request comes from our own pages, or from a tool that isn't a browser. */
export function isSameOrigin(headers: IncomingHttpHeaders): boolean {
  if (headers.origin !== undefined) {
    // Browsers send the text "null" when they hide the origin. That isn't an address of ours.
    if (!URL.canParse(headers.origin)) return false;
    // nginx passes the Host header on unchanged, so it is the address in the user's browser.
    return new URL(headers.origin).host === headers.host?.toLowerCase();
  }

  // Browsers that leave out Origin still send this. "none" means the user typed the address.
  const site = headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}
