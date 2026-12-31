import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import https from 'node:https';
import type { Clock } from '../../infrastructure/clock.js';
import { findAddressProblem, lookupPublic, PrivateAddressError } from './webhook-address.js';
import { signWebhook } from './webhook-signature.js';

/** For everything together: finding the address, connecting, sending and waiting for the answer. */
const TIME_LIMIT_MS = 10_000;

/** One webhook, ready to be sent. */
export interface OutgoingWebhook {
  url: string;
  eventId: string;
  body: string;
  secret: string;
}

/** How an attempt ended. Without an error, the receiver has accepted the webhook. */
export interface WebhookResult {
  /** What the receiver answered, or null if it didn't. */
  statusCode: number | null;
  /** What went wrong, in words for a person. */
  error: string | null;
}

interface SendOptions {
  clock: Clock;
  /** Names that may be private and without HTTPS, for trying webhooks out. */
  allowedHosts: readonly string[];
  /** Ends the attempt early. */
  signal: AbortSignal;
  timeLimitMs?: number;
}

/**
 * Sends a webhook once. Whatever goes wrong at the receiver is a result and not an error, because
 * people see it beside the webhook.
 */
export async function sendWebhook(
  { url, eventId, body, secret }: OutgoingWebhook,
  { clock, allowedHosts, signal, timeLimitMs = TIME_LIMIT_MS }: SendOptions,
): Promise<WebhookResult> {
  // Checked when it was saved, but since then the list of exceptions can have changed.
  const problem = findAddressProblem(url, allowedHosts);
  if (problem !== undefined) return { statusCode: null, error: problem };

  const address = new URL(url);
  const timeLimit = AbortSignal.timeout(timeLimitMs);
  const request = (address.protocol === 'https:' ? https : http).request(address, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'User-Agent': 'Heron-Grants',
      'Heron-Event-Id': eventId,
      'Heron-Signature': signWebhook(secret, body, clock()),
    },
    // A connection of its own each time, so that every request goes through the lookup.
    agent: false,
    lookup: allowedHosts.includes(address.hostname) ? undefined : lookupPublic,
    signal: AbortSignal.any([signal, timeLimit]),
  });
  request.end(body);
  try {
    const { statusCode = 0 } = await answerTo(request);
    return toResult(statusCode);
  } catch (error) {
    const reason = timeLimit.aborted
      ? `It didn't answer within ${timeLimitMs / 1000} seconds`
      : describeFailure(error);
    return { statusCode: null, error: reason };
  } finally {
    // Only the status counts. What else the receiver sends could be endless, so nobody reads it.
    request.destroy();
  }
}

function answerTo(request: ClientRequest): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    request.once('response', resolve);
    request.on('error', reject);
    // A receiver that wants to switch to another protocol ends the request without an error.
    request.once('close', () => reject(new Error('The connection was closed')));
  });
}

function toResult(statusCode: number): WebhookResult {
  if (statusCode >= 200 && statusCode < 300) return { statusCode, error: null };
  const error =
    statusCode >= 300 && statusCode < 400
      ? `It answered with a redirect (${statusCode}), which we don't follow. Enter the final address`
      : `It answered with status ${statusCode}`;
  return { statusCode, error };
}

function describeFailure(error: unknown): string {
  if (error instanceof PrivateAddressError) return error.message;
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return "The name in the address couldn't be found";
  if (code === 'ECONNREFUSED') return 'It refused the connection';
  if (code === 'ECONNRESET') return 'It closed the connection without an answer';
  if (/CERT|SIGNATURE/.test(code)) return "Its certificate isn't valid";
  if (/SSL|EPROTO/.test(code)) return "It doesn't support HTTPS";
  return "It couldn't be reached";
}
