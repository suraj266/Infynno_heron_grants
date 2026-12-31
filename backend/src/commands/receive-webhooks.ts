/**
 * A small receiver for trying out webhooks: it prints each one, and checks the signature if
 * `WEBHOOK_SECRET` is set. In Compose it is the service `webhook-receiver`, so the address to enter
 * in the app is http://webhook-receiver:4000/.
 *
 * It stands for someone else's system. So it reads its one setting itself, instead of the settings
 * of our app, which it doesn't have.
 */
import { createServer, type IncomingMessage } from 'node:http';
import { text } from 'node:stream/consumers';
import { isSignedWith } from '../features/webhooks/webhook-signature.js';

const PORT = 4000;

const secret = process.env.WEBHOOK_SECRET ?? '';

const server = createServer((request, response) => {
  void receive(request).then(
    (report) => {
      process.stdout.write(report);
      response.writeHead(204).end();
    },
    // The sender has hung up, so there is nobody to answer.
    () => response.destroy(),
  );
});

async function receive(request: IncomingMessage): Promise<string> {
  const body = await text(request);
  const eventId = headerOf(request, 'heron-event-id');
  const signature = headerOf(request, 'heron-signature');
  return [
    `\n${new Date().toISOString()}  ${request.method} ${request.url}`,
    `Event:     ${eventId || 'none'}`,
    `Signature: ${describeSignature(body, signature)}`,
    `${format(body)}\n`,
  ].join('\n');
}

function headerOf(request: IncomingMessage, name: string): string {
  return String(request.headers[name] ?? '');
}

function describeSignature(body: string, signature: string): string {
  if (signature === '') return 'missing';
  if (secret === '') return 'not checked. Set WEBHOOK_SECRET to the secret of the webhook';
  return isSignedWith(secret, body, signature) ? 'correct' : 'WRONG';
}

/** Anything can arrive here. As JSON it can't change how the terminal looks. */
function format(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return JSON.stringify(body);
  }
}

server.listen(PORT, () => {
  process.stdout.write(`Waiting for webhooks on port ${PORT}\n`);
});

// Docker sends the first and Ctrl+C the second. Nothing here has to be finished before.
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => process.exit(0));
