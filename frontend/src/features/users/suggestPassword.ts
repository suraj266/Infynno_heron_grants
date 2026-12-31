/**
 * Digits and lower-case letters without i, l, o and u, which are easily misread. There are 32, so
 * that every random byte gives each of them the same chance.
 */
const CHARACTERS = '0123456789abcdefghjkmnpqrstvwxyz';

const GROUPS = 4;
const GROUP_LENGTH = 5;

/**
 * A password that nobody can guess, such as "7kq2m-x0rtb-9wc4h-nv3dz". The 20 random characters are
 * worth 100 bits, and the groups make it easier to read out or type over.
 */
export function suggestPassword(): string {
  const groups = Array.from({ length: GROUPS }, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(GROUP_LENGTH));
    return Array.from(bytes, (byte) => CHARACTERS.charAt(byte % CHARACTERS.length)).join('');
  });
  return groups.join('-');
}
