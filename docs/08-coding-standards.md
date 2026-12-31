# 8. Coding standards

How the code is written, so that someone new can open any file and understand it.

## Comments

All comments are in English. A comment explains **why**, or states a rule that the code alone doesn't show. Good names explain what.

| Where | What we write |
|---|---|
| Top of a file | One or two lines on its job, when the name doesn't already say it |
| Every exported function, type and React component | A short doc comment (`/** ... */`): what it does, and what the caller must know |
| A business rule | The rule in words, so it can be compared with the brief |
| Locks, transactions and unusual SQL | What could go wrong without it |
| A value that looks arbitrary | Where it comes from |

We don't write comments that repeat the code (`// add one to count`), commented-out code, or a `TODO` without a reason.

### Example

```ts
/** The brief's weights (50%, 30%, 20%) in tenths, so a score stays a whole number. */
const CRITERION_WEIGHTS = { impact: 5, feasibility: 3, valueForMoney: 2 } as const satisfies ReviewScores;

/** One review's score in tenths of a point, from 0 to 100. The database works out the same. */
export function reviewScoreInTenths(review: ReviewScores): number {
  return (
    CRITERION_WEIGHTS.impact * review.impact +
    CRITERION_WEIGHTS.feasibility * review.feasibility +
    CRITERION_WEIGHTS.valueForMoney * review.valueForMoney
  );
}

/**
 * An application's final score in hundredths: the average of its reviews, rounded half up.
 *
 * Reviews are in tenths, so the exact average is `10 * total / count` hundredths. Adding a half
 * and rounding down gives the formula below without ever leaving whole numbers.
 */
export function finalScoreInHundredths(reviewScores: readonly number[]): number {
  if (reviewScores.length === 0) throw new Error('A final score needs at least one review');
  const total = reviewScores.reduce((sum, score) => sum + score, 0);
  const count = reviewScores.length;
  return Math.floor((20 * total + count) / (2 * count));
}
```

## Structure

- **Three layers** in every backend feature: routes, service, repository. Each knows only what [Architecture](02-architecture.md#inside-the-backend) allows.
- **One job per function and per file.** If describing it needs "and", it is usually two.
- **Business rules are plain functions** where possible: no database, no HTTP, easy to test. Scoring, rule matching, lateness and PDF parsing are written this way.
- **Dependencies are passed in**, such as the database, clock and mailer. Tests can then replace them.

## Reuse

These exist once, and every feature uses them:

| Building block | Used for |
|---|---|
| `can(actor, permission)` | Every permission check, for users and API keys ([decision 18](decisions/018-roles-and-permissions.md)) |
| `canSeeApplication(actor, application)` | List, detail, document, history and live updates |
| `withTransaction` | Transactions, retried after a deadlock |
| `changeState` | Every state change, with its history entry and webhooks |
| `recordAudit`, `enqueueJob` | History entries and background jobs, inside the caller's transaction |
| `AppError` | Every expected failure: a code, a message for people, and details |
| Keyset paging helper | Every list and the CSV export |
| React: `DataTable`, `Form` and the fields, `Drawer`, `ConfirmDialog`, `Tabs`, `StateChip` | Every page |
| React: `useVersionedForm` | Every form for something that two people could change at once |

Something is shared once a **second** place needs it, not before. Code shared too early is harder to change than two similar lines.

An element can get classes from two components, such as `Modal` and `Drawer`. If both set the same property, one of them must be stronger by its selector (`:where` makes a class weaker). The order in which the build loads the files can change.

## TypeScript

- `strict` mode. No `any`, and no `as` to silence an error.
- Types for requests and responses come from the Zod schemas in `shared`, so the check and the type can't differ.
- Fixed lists such as states and roles are defined once, in `shared/src/enums.ts`.
- Money variables end in `Minor`, and times are UTC until they are shown.

## Names

| Thing | Style | Example |
|---|---|---|
| Files | `feature.layer.ts` | `reviews.service.ts` |
| Functions | A verb and what it acts on | `sendToReview` |
| Booleans | A question | `isLate`, `canReview` |
| React components | PascalCase, file has the same name | `ApplicationList.tsx` |
| Database | snake_case, as in the [schema](database/schema.sql) | `closes_at` |

## Checks

`npm run check` runs Prettier, ESLint, the TypeScript compiler and the unit tests. A stage in the [build plan](07-build-plan.md) is finished only when:

- the checks and the database tests pass;
- new business rules have tests, including the case that must be refused;
- exported code has doc comments;
- the [requirements checklist](09-requirements-checklist.md) and any changed decision are up to date.
