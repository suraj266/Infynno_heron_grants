import { formatDateTime } from '../../lib/dates';
import { useCurrentUser } from './currentUser';

/**
 * Shows moments by the clock of the organisation, which decides when a round closes. People whose
 * own clock is another one also see which clock it is, because they see other times by their own.
 */
export function useOrganisationTime(): (utcTime: string) => string {
  const { timezone, organisation } = useCurrentUser();
  return (utcTime) => {
    const time = formatDateTime(utcTime, organisation.timezone);
    return organisation.timezone === timezone ? time : `${time} (${organisation.timezone})`;
  };
}
