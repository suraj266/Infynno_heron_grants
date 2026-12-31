import type { RequestHandler } from 'express';

/**
 * Headers for every answer from this process. nginx adds the ones for the web app's own pages,
 * such as the content security policy.
 */
export function responseHeaders(instanceName: string): RequestHandler {
  return (_req, res, next) => {
    res.set({
      // Answers depend on who asks and can be confidential, so nothing in between may keep them.
      'Cache-Control': 'no-store',
      // Browsers must not guess that data is really a web page.
      'X-Content-Type-Options': 'nosniff',
      // Shows which copy answered, so anyone can see the load being shared.
      'X-Served-By': instanceName,
    });
    next();
  };
}
