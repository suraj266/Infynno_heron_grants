/** The address of the sign-in page. */
export const SIGN_IN_PATH = '/sign-in';

const HOME_PATH = '/';
const RETURN_PARAMETER = 'return';

interface LocalAddress {
  pathname: string;
  search: string;
  hash: string;
}

/** The address of the sign-in page, remembering where to go afterwards. */
export function signInAddress({ pathname, search, hash }: LocalAddress): string {
  const returnPath = pathname + search + hash;
  if (returnPath === HOME_PATH) return SIGN_IN_PATH;
  return `${SIGN_IN_PATH}?${new URLSearchParams({ [RETURN_PARAMETER]: returnPath }).toString()}`;
}

/**
 * Where to go after signing in. Anything but a path inside this app becomes the dashboard.
 *
 * The address is part of a link that anyone can write. Without this check, a link to our own
 * sign-in page could lead people on to a copy of it that collects passwords.
 */
export function returnPathFrom(search: string): string {
  const requested = new URLSearchParams(search).get(RETURN_PARAMETER);
  if (!requested?.startsWith('/')) return HOME_PATH;

  // Browsers read "/\evil.example" and "/<tab>/evil.example" as another site, so the browser's
  // own parser decides.
  const { origin } = window.location;
  const url = URL.canParse(requested, origin) ? new URL(requested, origin) : undefined;
  if (url?.origin !== origin) return HOME_PATH;

  // "/.//evil.example" is on this site, but its shortened form "//evil.example" isn't.
  if (url.pathname.startsWith('//')) return HOME_PATH;
  return url.pathname + url.search + url.hash;
}
