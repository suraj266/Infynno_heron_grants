/** What the review rules decide about an application. Without a database, so easy to test. */
import { DEFAULT_REVIEW_PLAN, type ReviewRule, type RuleOutcome } from '@heron/shared';
import { matchesRule, type RuleFacts } from './match-rule.js';

/** What happens to an application, and the rule that says so. */
export interface PlanDecision {
  /** Null if no rule matched, and the default decides. */
  rule: ReviewRule | null;
  outcome: RuleOutcome;
}

/**
 * The first rule that matches decides, in the order in which the rules are given. Those that are
 * switched off don't count.
 */
export function choosePlan(rules: readonly ReviewRule[], facts: RuleFacts): PlanDecision {
  const rule = rules.find((candidate) => candidate.enabled && matchesRule(candidate, facts));
  if (rule) return { rule, outcome: rule.outcome };
  return { rule: null, outcome: { type: 'require_reviews', ...DEFAULT_REVIEW_PLAN, people: [] } };
}
