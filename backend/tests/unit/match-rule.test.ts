import type { RuleCondition } from '@heron/shared';
import { describe, expect, it } from 'vitest';
import { matchesRule, type RuleFacts } from '../../src/features/rules/match-rule.js';

/** A school that asks for £20,000.00 for an education project. */
const FACTS: RuleFacts = {
  amountMinor: 2_000_000,
  programme: 'education',
  applicantType: 'school',
  applicantId: 7,
};

function matches(condition: RuleCondition): boolean {
  return matchesRule({ matchMode: 'all', conditions: [condition] }, FACTS);
}

describe('a condition on the amount', () => {
  it.each([
    [1_999_999, { greater_than: true, less_than: false, equals: false, not_equals: true }],
    [2_000_000, { greater_than: false, less_than: false, equals: true, not_equals: false }],
    [2_000_001, { greater_than: false, less_than: true, equals: false, not_equals: true }],
  ] as const)('compares it with %i exactly', (value, expected) => {
    for (const operator of ['greater_than', 'less_than', 'equals', 'not_equals'] as const) {
      expect(matches({ field: 'amount', operator, value }), operator).toBe(expected[operator]);
    }
  });

  it('finds it in a list', () => {
    const isOneOf = (value: number[]) => matches({ field: 'amount', operator: 'is_one_of', value });
    expect(isOneOf([1_000_000, 2_000_000])).toBe(true);
    expect(isOneOf([1_000_000, 2_000_001])).toBe(false);
  });
});

describe('a condition on a value without an order', () => {
  it.each<[same: RuleCondition, other: RuleCondition]>([
    [
      { field: 'programme', operator: 'equals', value: 'education' },
      { field: 'programme', operator: 'equals', value: 'health' },
    ],
    [
      { field: 'programme', operator: 'not_equals', value: 'health' },
      { field: 'programme', operator: 'not_equals', value: 'education' },
    ],
    [
      { field: 'programme', operator: 'is_one_of', value: ['health', 'education'] },
      { field: 'programme', operator: 'is_one_of', value: ['health', 'other'] },
    ],
    [
      { field: 'applicant_type', operator: 'equals', value: 'school' },
      { field: 'applicant_type', operator: 'equals', value: 'charity' },
    ],
    [
      { field: 'applicant_type', operator: 'not_equals', value: 'charity' },
      { field: 'applicant_type', operator: 'not_equals', value: 'school' },
    ],
    [
      { field: 'applicant_type', operator: 'is_one_of', value: ['school'] },
      { field: 'applicant_type', operator: 'is_one_of', value: ['charity', 'community_group'] },
    ],
    [
      { field: 'applicant', operator: 'equals', value: 7 },
      { field: 'applicant', operator: 'equals', value: 8 },
    ],
    [
      { field: 'applicant', operator: 'not_equals', value: 8 },
      { field: 'applicant', operator: 'not_equals', value: 7 },
    ],
    [
      { field: 'applicant', operator: 'is_one_of', value: [8, 7] },
      { field: 'applicant', operator: 'is_one_of', value: [8, 9] },
    ],
  ])('%j holds, and %j does not', (holds, fails) => {
    expect(matches(holds)).toBe(true);
    expect(matches(fails)).toBe(false);
  });
});

describe('several conditions', () => {
  const holds: RuleCondition = { field: 'programme', operator: 'equals', value: 'education' };
  const fails: RuleCondition = { field: 'amount', operator: 'greater_than', value: 2_000_000 };

  it.each([
    { conditions: [holds, holds], all: true, any: true },
    { conditions: [holds, fails], all: false, any: true },
    { conditions: [fails, holds], all: false, any: true },
    { conditions: [fails, fails], all: false, any: false },
  ])('match with AND: $all, with OR: $any', ({ conditions, all, any }) => {
    expect(matchesRule({ matchMode: 'all', conditions }, FACTS)).toBe(all);
    expect(matchesRule({ matchMode: 'any', conditions }, FACTS)).toBe(any);
  });
});
