/** One page of a long list (docs/decisions/016-lists-and-paging.md). */
export interface Page<Item> {
  items: Item[];
  /** Send it back as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
}
