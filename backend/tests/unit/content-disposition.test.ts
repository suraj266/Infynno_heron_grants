import { describe, expect, it } from 'vitest';
import {
  attachmentDisposition,
  inlineDisposition,
} from '../../src/features/applications/content-disposition.js';

describe('inlineDisposition', () => {
  it('leaves a simple name as it is', () => {
    expect(inlineDisposition('Application 7.pdf')).toBe(
      'inline; filename="Application 7.pdf"; filename*=UTF-8\'\'Application%207.pdf',
    );
  });

  it('gives other characters in UTF-8, with a simple name for old programs', () => {
    expect(inlineDisposition('Zoë’s 🌳.pdf')).toBe(
      'inline; filename="Zo__s _.pdf"; filename*=UTF-8\'\'Zo%C3%AB%E2%80%99s%20%F0%9F%8C%B3.pdf',
    );
  });

  it.each(['a"; filename="b.exe', 'a\r\nSet-Cookie: x=1', "a'b(c)*%22\\.pdf", 'a\0b'])(
    'keeps %j from changing the header',
    (filename) => {
      const [, simpleName, encodedName = ''] =
        /^inline; filename="([^"\\%]*)"; filename\*=UTF-8''([\w.!~%-]*)$/.exec(
          inlineDisposition(filename),
        ) ?? [];
      expect(simpleName).toMatch(/^[ -~]+$/);
      expect(decodeURIComponent(encodedName)).toBe(filename);
    },
  );
});

it('tells the browser to save a file that is not for looking at', () => {
  expect(attachmentDisposition('applications-7.csv')).toBe(
    'attachment; filename="applications-7.csv"; filename*=UTF-8\'\'applications-7.csv',
  );
});
