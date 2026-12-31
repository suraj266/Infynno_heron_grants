import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Proves to a receiver that a webhook comes from us and wasn't changed on its way: the
 * `Heron-Signature` header, such as `t=1798621200,v1=5f8a...`. The time is signed too, so that a
 * receiver can refuse an old request that someone sends again.
 */
export function signWebhook(secret: string, body: string, at: Date): string {
  const timestamp = Math.floor(at.getTime() / 1000);
  return `t=${timestamp},v1=${hashOf(secret, `${timestamp}.${body}`).toString('hex')}`;
}

/** Whether this header was made with this secret for exactly this body, as a receiver checks it. */
export function isSignedWith(secret: string, body: string, header: string): boolean {
  const [, timestamp, signature = ''] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (timestamp === undefined) return false;
  // Takes the same time wherever the two differ, so that nobody can find a signature by trying.
  return timingSafeEqual(Buffer.from(signature, 'hex'), hashOf(secret, `${timestamp}.${body}`));
}

function hashOf(secret: string, text: string): Buffer {
  return createHmac('sha256', secret).update(text).digest();
}
