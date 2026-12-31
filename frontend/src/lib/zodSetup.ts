import { config } from 'zod';

/**
 * Zod normally builds its checks as new code while the app runs. Our content security policy
 * forbids that, as it should, and the browser would report the attempt as an error. The checks
 * work the same without it.
 *
 * `main.tsx` imports this first, because Zod reads the setting when a schema is created.
 */
config({ jitless: true });
