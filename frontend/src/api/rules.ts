import type {
  CreateRuleInput,
  OrderRulesInput,
  PreviewRuleInput,
  ReviewRule,
  RulePreview,
  UpdateRuleInput,
} from '@heron/shared';
import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { request } from './client';

const RULES_KEY = ['rules'];

/** The review rules, in the order in which they are checked. For Admins. */
export const rulesQuery = queryOptions({
  queryKey: RULES_KEY,
  queryFn: ({ signal }) => request<ReviewRule[]>('GET', '/api/rules', { signal }),
});

/** Adds a rule after the others. */
export const createRuleMutation = mutationOptions({
  mutationFn: (input: CreateRuleInput) =>
    request<ReviewRule>('POST', '/api/rules', { body: input }),
  onSuccess: (_rule, _input, _result, { client }) => refreshRules(client),
});

/** Finds the applications that would fit a rule. It changes nothing, so nothing is loaded again. */
export const previewRuleMutation = mutationOptions({
  mutationFn: (input: PreviewRuleInput) =>
    request<RulePreview>('POST', '/api/rules/preview', { body: input }),
});

/** Changes a rule, or turns it on or off. */
export const updateRuleMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateRuleInput & { id: number }) =>
    request<ReviewRule>('PATCH', `/api/rules/${id}`, { body: input }),
  onSuccess: (saved, _input, _result, { client }) =>
    showRules(client, (rules) => rules.map((rule) => (rule.id === saved.id ? saved : rule))),
  onError: (_error, _input, _result, { client }) => refreshRules(client),
});

/** Puts the rules in another order. */
export const orderRulesMutation = mutationOptions({
  mutationFn: (input: OrderRulesInput) =>
    request<ReviewRule[]>('PUT', '/api/rules/order', { body: input }),
  onSuccess: (rules, _input, _result, { client }) => showRules(client, () => rules),
  onError: (_error, _input, _result, { client }) => refreshRules(client),
});

/** Deletes a rule. */
export const deleteRuleMutation = mutationOptions({
  mutationFn: (id: number) => request<undefined>('DELETE', `/api/rules/${id}`),
  onSuccess: (_nothing, deletedId, _result, { client }) =>
    showRules(client, (rules) => rules.filter(({ id }) => id !== deletedId)),
  onError: (_error, _id, _result, { client }) => refreshRules(client),
});

/**
 * Shows at once what the API has just saved. Until a new list has arrived, a rule would otherwise
 * jump back to where it was, or seem to be on again.
 */
async function showRules(
  client: QueryClient,
  update: (rules: ReviewRule[]) => ReviewRule[],
): Promise<void> {
  // An older answer that is still on its way must not overwrite this one.
  await client.cancelQueries({ queryKey: RULES_KEY });
  client.setQueryData<ReviewRule[]>(RULES_KEY, (rules) => rules && update(rules));
}

/**
 * Loads the list again. Also after a refusal, which usually means that someone else's change isn't
 * in the list yet. Nobody waits for it.
 */
function refreshRules(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: RULES_KEY });
}
