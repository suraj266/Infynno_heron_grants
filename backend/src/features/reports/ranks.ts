/** Where a ranking was left off, so that it can go on without reading what came before. */
export interface RankingPosition {
  id: number;
  /** With two decimals, such as "7.50". */
  score: string;
  rank: number;
  /** How many applications there were up to here, counting this one. */
  place: number;
}

/**
 * The position of the application after `previous`, in an order from the best score down. Equal
 * scores share a rank, and the next score skips as many: 1, 1, 3.
 */
export function rankAfter(
  previous: RankingPosition | undefined,
  { id, finalScore }: { id: number; finalScore: string },
): RankingPosition {
  const place = (previous?.place ?? 0) + 1;
  const rank = previous?.score === finalScore ? previous.rank : place;
  return { id, score: finalScore, rank, place };
}
