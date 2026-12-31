import type { ApplicationNumbers, ReviewNumbers } from '@heron/shared';
import { queryOptions } from '@tanstack/react-query';
import { APPLICATIONS_KEY } from './applications';
import { request } from './client';

/** These numbers are about applications, so they are loaded again with their lists. */
const DASHBOARD_KEY = [...APPLICATIONS_KEY, 'dashboard'];

/** How many applications there are, by state, programme and month. For Officers and Admins. */
export const applicationNumbersQuery = queryOptions({
  queryKey: [...DASHBOARD_KEY, 'applications'],
  queryFn: ({ signal }) =>
    request<ApplicationNumbers>('GET', '/api/dashboard/applications', { signal }),
});

/** How many reviews this person has given and still has to give. */
export const reviewNumbersQuery = queryOptions({
  queryKey: [...DASHBOARD_KEY, 'reviews'],
  queryFn: ({ signal }) => request<ReviewNumbers>('GET', '/api/dashboard/reviews', { signal }),
});
