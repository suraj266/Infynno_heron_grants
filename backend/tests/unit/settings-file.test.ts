/**
 * A setting that is missing in `.env.example` would stop the app from starting after a fresh clone,
 * where `.env` is a copy of that file.
 */
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, it } from 'vitest';
import { readConfig } from '../../src/config.js';

const settings = parseEnv(readProjectFile('.env.example')) as Record<string, string>;
const compose = readProjectFile('compose.yaml');

function readProjectFile(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
}

/** The names of all settings that Compose takes from `.env`: `SETTING:` and `${SETTING:?message}`. */
function settingsUsedIn(text: string): string[] {
  const matches = text.matchAll(/^ +([A-Z0-9_]+):$|\$\{([A-Z0-9_]+)/gm);
  const names = [...matches].map(([, passedOn, inserted]) => passedOn ?? inserted ?? '');
  return [...new Set(names)].sort();
}

it('explains exactly the settings that Compose uses', () => {
  expect(Object.keys(settings).sort()).toEqual(settingsUsedIn(compose));
});

it('is the only place with defaults', () => {
  expect(compose).not.toMatch(/\$\{[A-Z0-9_]+:?-/);
});

it('has values that the backend accepts', () => {
  const port = settings.WEB_PORT ?? '';
  const environment = {
    ...settings,
    // Compose fills in the port when it reads the file.
    APP_URL: settings.APP_URL?.replace('${WEB_PORT}', port),
    NODE_ENV: 'production',
    INSTANCE_NAME: 'api-1',
  };

  expect(readConfig(environment)).toMatchObject({
    email: { appUrl: `http://localhost:${port}` },
    apiRequestsPerMinute: 120,
  });
});
