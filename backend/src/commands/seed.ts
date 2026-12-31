/** Loads the demo data and prints who can sign in, and the API keys. */
import { createS3Storage } from '../infrastructure/file-storage.js';
import { DEMO_ORGANISATIONS, DEMO_PASSWORD } from './demo/organisations.js';
import { seedDemo } from './demo/seed-demo.js';
import { runCommand } from './run-command.js';

await runCommand(async ({ config, logger }) => {
  const storage = createS3Storage(config.storage);
  try {
    await seedDemo({ config, storage, logger });
  } finally {
    storage.close();
  }
  process.stdout.write(describeLogins());
});

function describeLogins(): string {
  const organisations = DEMO_ORGANISATIONS.map(({ name, users, apiKey }) => {
    const rows = users.map(
      (user) => `  ${user.role.padEnd(10)}${user.email.padEnd(32)}${user.name}`,
    );
    return `\n${name}\n${rows.join('\n')}\n  API key   ${apiKey}\n`;
  });
  return `${organisations.join('')}\nPassword of every new demo user: ${DEMO_PASSWORD}\n`;
}
