import { describeError, isStaleVersion } from '../../api/errors';

/**
 * Why a rule wasn't moved, turned on or turned off. Nothing was typed that a reload could take
 * away, so the list has loaded the rules again by itself, and nobody has to be told to do that.
 */
export function describeRefusal(error: unknown): string {
  return isStaleVersion(error)
    ? 'Someone else has just changed the rules. You see their changes now, so check them and try again.'
    : describeError(error);
}
