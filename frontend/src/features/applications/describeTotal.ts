import type { ApplicationList } from '@heron/shared';

/** How many applications a list has on all its pages, for its pager. */
export function describeTotal({ count, isExact }: ApplicationList['total']): string {
  if (isExact && count === 1) return '1 application';
  // Above a certain number the API stops counting, because nobody needs it to be exact.
  return `${count.toLocaleString('en-GB')}${isExact ? '' : '+'} applications`;
}
