/**
 * Where webhooks may go. An Admin types the address, and without these checks it could make our
 * server call systems that only we can reach, such as the AWS metadata address
 * (docs/decisions/014-public-api-and-webhooks.md).
 */
import { lookup } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/** IPv4 ranges that don't belong to one place on the internet, from IANA's special registry. */
const SPECIAL_IPV4 = subnets('ipv4', [
  '0.0.0.0/8', // this network
  '10.0.0.0/8', // private
  '100.64.0.0/10', // carrier-grade NAT
  '127.0.0.0/8', // loopback
  '169.254.0.0/16', // link-local, with the metadata addresses of cloud providers
  '172.16.0.0/12', // private
  '192.0.0.0/24', // protocol assignments
  '192.0.2.0/24', // documentation
  '192.88.99.0/24', // relays into IPv6
  '192.168.0.0/16', // private
  '198.18.0.0/15', // benchmarks
  '198.51.100.0/24', // documentation
  '203.0.113.0/24', // documentation
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved, and broadcast
]);

/**
 * The only IPv6 range that is given out for the public internet. Everything special is outside of
 * it: loopback, link-local, private, multicast, and IPv4 addresses written or translated as IPv6.
 */
const PUBLIC_IPV6 = subnets('ipv6', ['2000::/3']);

/** What is special within that range. The first two can carry an IPv4 address inside. */
const SPECIAL_IPV6 = subnets('ipv6', [
  '2001::/23', // Teredo and other protocols
  '2002::/16', // 6to4
  '2001:db8::/32', // documentation
  '3fff::/20', // documentation
]);

function subnets(family: 'ipv4' | 'ipv6', ranges: readonly string[]): BlockList {
  const list = new BlockList();
  for (const range of ranges) {
    const [network = '', prefix] = range.split('/');
    list.addSubnet(network, Number(prefix), family);
  }
  return list;
}

/** Whether anyone on the internet could reach this IP address. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !SPECIAL_IPV4.check(address, 'ipv4');
  return PUBLIC_IPV6.check(address, 'ipv6') && !SPECIAL_IPV6.check(address, 'ipv6');
}

/** The address leads to a system that isn't on the public internet. */
export class PrivateAddressError extends Error {
  override readonly name = 'PrivateAddressError';

  constructor() {
    super('This address leads to a private network, which webhooks may not reach');
  }
}

/**
 * Why a webhook can't use this address, in words for a person, or undefined if it can. A name is
 * only checked when connecting to it, because what it points to can change at any time.
 */
export function findAddressProblem(
  url: string,
  allowedHosts: readonly string[],
): string | undefined {
  const { protocol, hostname, username, password } = new URL(url);
  if (username !== '' || password !== '') {
    return 'Leave out the user name and password. The signature proves that a webhook is from us';
  }
  if (allowedHosts.includes(hostname)) return undefined;
  if (protocol !== 'https:') return 'Enter an address that starts with https://';
  // Only IPv6 addresses are in brackets. The parser has already turned other ways to write an IPv4
  // address, such as 0x7f000001, into the usual one.
  const host = hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) !== 0 && !isPublicAddress(host)) return new PrivateAddressError().message;
  return undefined;
}

/**
 * Looks up a name for a connection, and fails if any of its addresses is private. The connection
 * uses what this returns, so a name can't point somewhere else between the check and the request.
 */
export const lookupPublic: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    const [first] = addresses ?? [];
    if (error || !first) {
      callback(error ?? new Error(`${hostname} has no address`), []);
    } else if (!addresses.every(({ address }) => isPublicAddress(address))) {
      callback(new PrivateAddressError(), []);
    } else if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, first.address, first.family);
    }
  });
};
