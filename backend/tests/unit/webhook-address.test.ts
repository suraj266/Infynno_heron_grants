import { describe, expect, it } from 'vitest';
import {
  findAddressProblem,
  isPublicAddress,
} from '../../src/features/webhooks/webhook-address.js';

describe('an IP address', () => {
  it.each(['1.1.1.1', '100.63.255.255', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111'])(
    '%s is public',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );

  it.each([
    ['this network', '0.0.0.0'],
    ['private', '10.1.2.3'],
    ['private', '172.31.255.255'],
    ['private', '192.168.0.1'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['loopback', '127.0.0.53'],
    ['the metadata of a cloud provider', '169.254.169.254'],
    ['multicast', '224.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['IPv6 unspecified', '::'],
    ['IPv6 loopback', '::1'],
    ['IPv6 private', 'fd00:ec2::254'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv4 mapped into IPv6', '::ffff:127.0.0.1'],
    ['IPv4 translated with NAT64', '64:ff9b::a00:1'],
    ['IPv4 inside 6to4', '2002:a00:1::'],
  ])('is not public: %s %s', (_kind, address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});

describe('the address of a webhook', () => {
  const allowed = ['webhook-receiver'];

  it.each(['https://partner.example/hook', 'https://1.1.1.1/', 'http://webhook-receiver:4000/'])(
    'can be %s',
    (url) => {
      expect(findAddressProblem(url, allowed)).toBeUndefined();
    },
  );

  it.each([
    ['without HTTPS', 'http://partner.example/'],
    ['with a user name', 'https://someone@partner.example/'],
    ['in a private network', 'https://192.168.1.10/'],
    ['in a private network, written as a number', 'https://2130706433/'],
    ['in a private network with IPv6', 'https://[::1]/'],
    ['that only starts like an allowed one', 'http://webhook-receiver.example/'],
  ])('cannot be one %s', (_reason, url) => {
    expect(findAddressProblem(url, allowed)).toEqual(expect.any(String));
  });
});
