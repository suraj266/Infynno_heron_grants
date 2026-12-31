import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Tests read the shared package from its source, so it doesn't have to be built first. */
const alias = {
  '@heron/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'unit',
          include: ['shared/src/**/*.test.ts', 'backend/tests/unit/**/*.test.ts'],
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'integration',
          include: ['backend/tests/integration/**/*.test.ts'],
          globalSetup: ['backend/tests/integration/support/global-setup.ts'],
          // After the others. MySQL and all tests at once would make a small computer too slow.
          sequence: { groupOrder: 1 },
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'frontend',
          environment: 'jsdom',
          testTimeout: 30_000,
          include: ['frontend/tests/**/*.test.tsx'],
          setupFiles: ['frontend/tests/setup.ts'],
        },
      },
    ],
  },
});
