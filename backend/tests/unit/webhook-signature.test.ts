import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isSignedWith, signWebhook } from '../../src/features/webhooks/webhook-signature.js';

const SECRET = 'whsec_test';
const BODY = '{"id":"1"}';
const AT = new Date('2026-12-30T10:00:00.900Z');

describe('the signature of a webhook', () => {
  it('is made the way that receivers are told to check it', () => {
    const hash = createHmac('sha256', SECRET).update(`1798624800.${BODY}`).digest('hex');
    expect(signWebhook(SECRET, BODY, AT)).toBe(`t=1798624800,v1=${hash}`);
  });

  it('only fits its own secret, body and time', () => {
    const signature = signWebhook(SECRET, BODY, AT);
    expect(isSignedWith(SECRET, BODY, signature)).toBe(true);
    expect(isSignedWith('whsec_other', BODY, signature)).toBe(false);
    expect(isSignedWith(SECRET, `${BODY} `, signature)).toBe(false);
    expect(isSignedWith(SECRET, BODY, signature.replace('t=1', 't=2'))).toBe(false);
    expect(isSignedWith(SECRET, BODY, 'nonsense')).toBe(false);
  });
});
