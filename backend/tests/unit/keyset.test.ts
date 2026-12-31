import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, toPage } from '../../src/infrastructure/keyset.js';

describe('a cursor', () => {
  it('survives the trip through a web address', () => {
    for (const position of [
      { value: 'Café & Söhne 100%', id: 7 },
      { value: null, id: 1 },
      { value: 7.5, id: 2 },
    ]) {
      const cursor = encodeCursor(position);
      expect(encodeURIComponent(cursor)).toBe(cursor);
      expect(decodeCursor(cursor)).toEqual(position);
    }
  });

  it.each(['', 'nonsense', Buffer.from('{"id":"1 OR 1=1"}').toString('base64url')])(
    'is refused as invalid input when it is not ours: %j',
    (cursor) => {
      expect(() => decodeCursor(cursor)).toThrow(expect.objectContaining({ kind: 'invalid' }));
    },
  );
});

describe('toPage', () => {
  const positionOf = (id: number) => ({ value: id, id });

  it('leaves out the extra row and continues after the last one shown', () => {
    const page = toPage([1, 2, 3], 2, positionOf);
    expect(page.items).toEqual([1, 2]);
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ value: 2, id: 2 });
  });

  it('has no next page when nothing is left', () => {
    expect(toPage([1, 2], 2, positionOf).nextCursor).toBeNull();
    expect(toPage([], 2, positionOf)).toEqual({ items: [], nextCursor: null });
  });
});
