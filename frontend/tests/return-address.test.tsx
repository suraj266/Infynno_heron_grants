import { describe, expect, it } from 'vitest';
import { returnPathFrom, signInAddress } from '../src/features/auth/returnAddress';

function returnPathOf(address: string): string {
  return returnPathFrom(`?${new URLSearchParams({ return: address }).toString()}`);
}

describe('the return address after signing in', () => {
  it.each(['/', '/profile', '/applications?state=scored&page=2', '/applications/42#history'])(
    'accepts our own path %s',
    (path) => expect(returnPathOf(path)).toBe(path),
  );

  it.each([
    'https://evil.example/',
    '//evil.example/profile',
    '///evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    '/.//evil.example',
    '/x/..//evil.example',
    'javascript:alert(1)',
    'evil.example',
    'profile',
    '//',
    '',
  ])('refuses %j', (address) => expect(returnPathOf(address)).toBe('/'));

  it('is the dashboard when there is none', () => {
    expect(returnPathFrom('')).toBe('/');
  });

  it('survives the way to the sign-in page and back', () => {
    const address = signInAddress({ pathname: '/applications', search: '?q=a%26b', hash: '#top' });
    expect(returnPathFrom(new URL(address, 'http://localhost').search)).toBe(
      '/applications?q=a%26b#top',
    );
  });

  it('is left out for the dashboard, which is where people go anyway', () => {
    expect(signInAddress({ pathname: '/', search: '', hash: '' })).toBe('/sign-in');
  });
});
