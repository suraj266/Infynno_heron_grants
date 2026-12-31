import {
  isBeingRead,
  type AcceptLateInput,
  type ApplicationDetail,
  type ApplicationFilterOptions,
  type ApplicationHistory,
  type ApplicationList,
  type AssignApplicationInput,
  type AwardApplicationInput,
  type DeclineApplicationInput,
  type ListApplicationsInput,
  type PayeeBankAccount,
  type PickUpApplicationInput,
  type RecordPaymentInput,
  type SendToReviewInput,
  type UpdateApplicationInput,
} from '@heron/shared';
import {
  keepPreviousData,
  mutationOptions,
  queryOptions,
  type MutationFunctionContext,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { request, withQuery } from './client';
import { roundsQuery } from './rounds';

/** Starts the key of everything about applications, so that all of it can be loaded again. */
export const APPLICATIONS_KEY = ['applications'];
const DETAIL = 'detail';
const listKey = [...APPLICATIONS_KEY, 'list'];
const detailKey = (id: number) => [...APPLICATIONS_KEY, DETAIL, id];
export const historyKey = (id: number) => [...APPLICATIONS_KEY, 'history', id];

/** Everything about one application has its id in the third place of the key. Lists have none. */
const isAbout = ({ queryKey }: Pick<Query, 'queryKey'>, id: number) => queryKey[2] === id;
const isList = ({ queryKey }: Pick<Query, 'queryKey'>) => typeof queryKey[2] !== 'number';

/** Reading a PDF takes a second or two, so the page asks again until it is done. */
const READING_POLL_MS = 1_500;
/** After this long, the worker has stopped or tries again later. Asking less often is enough then. */
const USUAL_READING_MS = 30_000;
const SLOW_READING_POLL_MS = 15_000;

/** One page of the applications that match the filters. */
export function applicationsQuery(filters: Partial<ListApplicationsInput>) {
  return queryOptions({
    queryKey: [...listKey, filters],
    queryFn: ({ signal }) =>
      request<ApplicationList>('GET', withQuery('/api/applications', filters), { signal }),
    placeholderData: keepPreviousData,
    refetchInterval: ({ state: { data } }) => pauseBeforeAskingAgain(data?.items),
  });
}

/** The rounds and reviewers that the list can be filtered by. */
export const filterOptionsQuery = queryOptions({
  queryKey: [...APPLICATIONS_KEY, 'filter-options'],
  queryFn: ({ signal }) =>
    request<ApplicationFilterOptions>('GET', '/api/applications/filter-options', { signal }),
});

/** One application with everything there is to see about it. */
export function applicationQuery(id: number) {
  return queryOptions({
    queryKey: detailKey(id),
    queryFn: ({ signal }) =>
      request<ApplicationDetail>('GET', `/api/applications/${id}`, { signal }),
    refetchInterval: ({ state: { data } }: Query<ApplicationDetail>) =>
      pauseBeforeAskingAgain(data && [data]),
  });
}

/** What happened to one application, as far as this person may see it. */
export function applicationHistoryQuery(id: number) {
  return queryOptions({
    queryKey: historyKey(id),
    queryFn: ({ signal }) =>
      request<ApplicationHistory>('GET', `/api/applications/${id}/history`, { signal }),
  });
}

/** Where the browser finds the uploaded PDF. */
export function documentAddress(id: number): string {
  return `/api/applications/${id}/document`;
}

/** For every change to an existing application. The API answers with the application as it is then. */
export const afterApplicationChange = {
  onSuccess: (
    application: ApplicationDetail,
    _input: unknown,
    _result: unknown,
    { client }: MutationFunctionContext,
  ) => showChange(client, application),
  // The page only offers what was possible when it was loaded. A refusal means that someone else
  // was first, and without an answer nobody knows whether the change was made.
  onError: (
    _error: Error,
    _input: unknown,
    _result: unknown,
    { client }: MutationFunctionContext,
  ) => reloadApplications(client),
};

/** Uploads a PDF into a round, which creates an application. */
export const uploadApplicationMutation = mutationOptions({
  mutationFn: ({ roundId, file }: { roundId: number; file: File }) => {
    const form = new FormData();
    // The fields go first, so that the API knows them before the file arrives.
    form.set('roundId', String(roundId));
    form.set('file', file);
    return request<ApplicationDetail>('POST', '/api/applications', { body: form });
  },
  onSuccess: (application, _input, _result, { client }) => showChange(client, application),
});

/** Corrects values, or links the application to an applicant. */
export const updateApplicationMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateApplicationInput & { id: number }) =>
    request<ApplicationDetail>('PATCH', `/api/applications/${id}`, { body: input }),
  ...afterApplicationChange,
});

/**
 * Takes responsibility for a Submitted application, which moves it to Eligibility.
 *
 * After a refusal, people reload the page themselves. The button they pressed would otherwise go
 * away, and keyboard focus with it.
 */
export const pickUpApplicationMutation = mutationOptions({
  mutationFn: ({ id, ...input }: PickUpApplicationInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/pick-up`, { body: input }),
  onSuccess: (application, _input, _result, { client }) => showChange(client, application),
});

/** Makes someone else responsible for an application. For Admins. */
export const assignApplicationMutation = mutationOptions({
  mutationFn: ({ id, ...input }: AssignApplicationInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/assign`, { body: input }),
  ...afterApplicationChange,
});

/** Lets an application that came in late go to review like any other. For Admins. */
export const acceptLateMutation = mutationOptions({
  mutationFn: ({ id, ...input }: AcceptLateInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/accept-late`, { body: input }),
  ...afterApplicationChange,
});

/** Lets the review rules decide: the answer is either In review or already Declined. */
export const sendToReviewMutation = mutationOptions({
  mutationFn: ({ id, ...input }: SendToReviewInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/send-to-review`, { body: input }),
  ...afterApplicationChange,
});

/** Declines an application, as ineligible or after its reviews. */
export const declineApplicationMutation = mutationOptions({
  mutationFn: ({ id, ...input }: DeclineApplicationInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/decline`, { body: input }),
  ...afterApplicationChange,
});

/** Awards a grant from the budget of the round. For Admins. */
export const awardApplicationMutation = mutationOptions({
  mutationFn: ({ id, ...input }: AwardApplicationInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/award`, { body: input }),
  ...afterApplicationChange,
  // Also after a refusal, which can mean that others have used up the budget.
  onSettled: (_application, _error, _input, _result, { client }) =>
    void client.invalidateQueries({ queryKey: roundsQuery.queryKey }),
});

/**
 * Asks for the account that a grant has to be paid to. For Admins, and every time is recorded.
 *
 * Not a query on purpose: those load by themselves, and keep what they have loaded for a while.
 */
export const viewBankAccountMutation = mutationOptions({
  mutationFn: (id: number) =>
    request<PayeeBankAccount>('POST', `/api/applications/${id}/bank-account/view`),
  onSuccess: (_payee, id, _result, { client }) =>
    void client.invalidateQueries({ queryKey: historyKey(id) }),
  onError: afterApplicationChange.onError,
});

/** Records that an awarded grant was paid. For Admins. */
export const recordPaymentMutation = mutationOptions({
  mutationFn: ({ id, ...input }: RecordPaymentInput & { id: number }) =>
    request<ApplicationDetail>('POST', `/api/applications/${id}/payment`, { body: input }),
  ...afterApplicationChange,
});

/** How long to wait before loading applications again, or false if no PDF is being read. */
function pauseBeforeAskingAgain(
  applications: readonly Pick<ApplicationDetail, 'processingStatus' | 'receivedAt'>[] = [],
): number | false {
  const unread = applications.filter(({ processingStatus }) => isBeingRead(processingStatus));
  if (unread.length === 0) return false;
  const isOneNew = unread.some(
    ({ receivedAt }) => Date.now() - Date.parse(receivedAt) < USUAL_READING_MS,
  );
  return isOneNew ? READING_POLL_MS : SLOW_READING_POLL_MS;
}

/**
 * Shows an application as the API just returned it, and loads again whatever else depends on it,
 * such as the lists it appears in and its history. Nobody waits for those: the change is saved,
 * whether or not a list can be loaded now.
 */
export async function showChange(
  client: QueryClient,
  application: ApplicationDetail,
): Promise<void> {
  // An older answer that is still on its way must not overwrite this one.
  await client.cancelQueries({ queryKey: detailKey(application.id) });
  client.setQueryData(detailKey(application.id), application);
  void client.invalidateQueries({
    queryKey: APPLICATIONS_KEY,
    predicate: ({ queryKey: [, kind] }) => kind !== DETAIL,
  });
}

/** Loads everything about one application again, because someone has changed it. */
export function refreshApplication(client: QueryClient, id: number): void {
  void client.invalidateQueries({
    queryKey: APPLICATIONS_KEY,
    predicate: (query) => isAbout(query, id),
  });
}

/**
 * Loads the lists again, because someone has changed an application. An award also changes what is
 * left of the round's budget.
 *
 * A tab that nobody looks at waits until it is in front again. Otherwise every change would make
 * all open tabs in the organisation ask the API.
 */
export function refreshApplicationLists(client: QueryClient): void {
  const refetchType = document.hidden ? 'none' : 'active';
  void client.invalidateQueries({ queryKey: APPLICATIONS_KEY, predicate: isList, refetchType });
  void client.invalidateQueries({ queryKey: roundsQuery.queryKey, refetchType });
}

/** Loads everything about applications again, because what the page shows turned out to be old. */
export function reloadApplications(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: APPLICATIONS_KEY });
}
