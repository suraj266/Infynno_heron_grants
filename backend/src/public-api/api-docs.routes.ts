import { Router } from 'express';
import locateSwaggerUi from 'swagger-ui-dist/absolute-path.js';

/** The files of Swagger UI that the page needs. The rest of its package isn't served. */
const SWAGGER_UI_FILES = ['index.css', 'swagger-ui.css', 'swagger-ui-bundle.js'];

/** They only change when we update the package. */
const ONE_HOUR = 'public, max-age=3600';

/**
 * Addresses start at the root, because the page can be opened with and without a slash at the end.
 */
const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Heron Grants API</title>
    <link rel="stylesheet" href="/api/docs/swagger-ui.css">
    <link rel="stylesheet" href="/api/docs/index.css">
  </head>
  <body>
    <main id="description"></main>
    <script src="/api/docs/swagger-ui-bundle.js"></script>
    <script src="/api/docs/start.js"></script>
  </body>
</html>
`;

/** A file of its own, because the policy below allows no scripts inside the page. */
const START_SCRIPT = `SwaggerUIBundle({
  url: '/api/v1/openapi.json',
  dom_id: '#description',
  deepLinking: true,
  // Otherwise it sends the address of the description to a website that checks it.
  validatorUrl: null,
});
`;

/**
 * People paste keys into this page, so it may only load from and talk to this server. The images
 * are inside the style sheet.
 */
const CONTENT_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** `/api/docs`: the description of the public API as a page to read and try out. */
export function apiDocsRoutes(): Router {
  const router = Router();
  const folder = locateSwaggerUi();

  router.get('/', (_req, res) => {
    res.set('Content-Security-Policy', CONTENT_POLICY).type('html').send(PAGE);
  });

  router.get('/start.js', (_req, res) => {
    res.set('Cache-Control', ONE_HOUR).type('js').send(START_SCRIPT);
  });

  for (const file of SWAGGER_UI_FILES) {
    router.get(`/${file}`, (_req, res) => {
      res.set('Cache-Control', ONE_HOUR).sendFile(file, { root: folder });
    });
  }

  return router;
}
