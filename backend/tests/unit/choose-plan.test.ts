import type { ReviewRule, RuleOutcome } from '@heron/shared';
import { describe, expect, it } from 'vitest';
import { choosePlan } from '../../src/features/rules/choose-plan.js';
import type { RuleFacts } from '../../src/features/rules/match-rule.js';

/** A school that asks for £24,000.00 for an education project. */
const FACTS: RuleFacts = {
  amountMinor: 2_400_000,
  programme: 'education',
  applicantType: 'school',
  applicantId: 7,
};

const TWO_REVIEWS: RuleOutcome = {
  type: 'require_reviews',
  reviews: 2,
  group: 'reviewers',
  people: [],
  priority: 'high',
};
const DECLINE: RuleOutcome = { type: 'decline', reason: 'Schools apply through another scheme' };

function rule(id: number, values: Partial<ReviewRule> = {}): ReviewRule {
  return {
    id,
    name: `Rule ${id}`,
    enabled: true,
    matchMode: 'all',
    conditions: [{ field: 'applicant_type', operator: 'is_one_of', value: ['school'] }],
    applicants: [],
    outcome: TWO_REVIEWS,
    unavailableUserIds: [],
    version: 1,
    ...values,
  };
}

/** A rule that these facts don't match. */
function otherRule(id: number): ReviewRule {
  return rule(id, {
    conditions: [{ field: 'amount', operator: 'greater_than', value: 10_000_000 }],
  });
}

describe('choosing what a rule decides', () => {
  it('takes the first rule that matches, in the order they are given', () => {
    const [education, schools] = [rule(2), rule(1, { outcome: DECLINE })];
    expect(choosePlan([otherRule(3), education, schools], FACTS)).toEqual({
      rule: education,
      outcome: TWO_REVIEWS,
    });
    expect(choosePlan([otherRule(3), schools, education], FACTS)).toEqual({
      rule: schools,
      outcome: DECLINE,
    });
  });

  it('skips a rule that is switched off', () => {
    const [off, on] = [rule(1, { enabled: false, outcome: DECLINE }), rule(2)];
    expect(choosePlan([off, on], FACTS).rule).toBe(on);
  });

  it.each([
    ['there are no rules', []],
    ['no rule matches', [otherRule(1), rule(2, { enabled: false })]],
  ])('asks for 2 reviews by Reviewers with Normal priority if %s', (_when, rules) => {
    expect(choosePlan(rules, FACTS)).toEqual({
      rule: null,
      outcome: {
        type: 'require_reviews',
        reviews: 2,
        group: 'reviewers',
        people: [],
        priority: 'normal',
      },
    });
  });
});
