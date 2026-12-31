import type { Logger } from './logger.js';

interface StopOptions {
  logger: Logger;
  /** Finishes open work and closes connections. */
  stop: () => Promise<void>;
  /** After this long the process ends anyway, before Docker or ECS kills it without a log line. */
  timeLimitMs: number;
}

/** Ends the process in an orderly way when Docker, ECS or Ctrl+C asks for it. */
export function stopOnSignal({ logger, stop, timeLimitMs }: StopOptions): void {
  let isStopping = false;

  function onSignal(signal: NodeJS.Signals): void {
    if (isStopping) return;
    isStopping = true;
    logger.info({ signal }, 'Stopping');

    setTimeout(() => {
      logger.error('Open work took too long, stopping without it');
      process.exit(1);
    }, timeLimitMs).unref();

    stop().then(
      () => {
        logger.info('Stopped');
        process.exit(0);
      },
      (error: unknown) => {
        logger.error({ err: error }, 'Could not stop cleanly');
        process.exit(1);
      },
    );
  }

  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
}
