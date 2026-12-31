# 4. Workflow and review rules

## States

![Application states](images/03-application-states.png)

| From | To | Who | Conditions |
|---|---|---|---|
| (new) | Submitted | Officer, Admin, API key | A PDF of 10 MB or less |
| Submitted | Eligibility | Officer or Admin picks it up; Admin assigns an Officer | Reading has finished or failed |
| Eligibility | In review | Assigned Officer, Admin | Applicant, amount and programme set; not late, or accepted by an Admin |
| Eligibility | Declined | Assigned Officer, Admin, or a decline rule | A reason |
| In review | Scored | The system | The last required review is submitted |
| Scored | In review | The system | A reviewer whose review counted declares a conflict |
| Scored | Awarded | Admin | Amount above 0, no more than requested, and within the round's budget |
| Scored | Declined | Admin | A reason |
| Awarded | Disbursed | Admin, read-write API key | A payment reference |

During Eligibility an Admin can assign the application to a different Officer. Declined and Disbursed are final. Any other move is refused. All moves go through one function in the code, which also writes the history entry and queues the webhooks.

## Late applications

An application is late when `received_at >= closes_at`. At 17:00:00.000 exactly it is late; at 16:59:59.999 it isn't.

The Admin types a local date and time. We store what they typed and the same moment in UTC, and compare only in UTC. If they leave the time empty, the organisation's default (17:00) is filled in when the round is created, so changing the default later doesn't move existing rounds.

## Review rules

**Conditions**

| Field | equals, does not equal, is one of | greater than, less than |
|---|---|---|
| Amount requested | Yes | Yes |
| Programme | Yes | No |
| Applicant type | Yes | No |
| Applicant | Yes | No |

**Example.** Applications are checked from top to bottom, and the first match decides.

| Order | Rule | Outcome |
|---|---|---|
| 1 | Amount greater than £100,000 | 3 Admin reviews, Urgent |
| 2 | Programme equals Education AND amount greater than £20,000 | 2 Reviewer reviews, High |
| 3 | Applicant type is one of School | Decline: "Schools apply through a separate scheme" |
| (none) | Default | 2 Reviewer reviews, Normal |

A £24,000 Education application from a charity matches rule 2. The same application from a **school** also matches rule 2, because rule 2 comes first, so it isn't declined. The rules page will show the order clearly for this reason.

**Priority** is shown in the application list, and decides the order of a Reviewer's list: Urgent first, then the oldest.

When a rule decides, its name, conditions and outcome are copied onto the application. Editing or deleting the rule later changes nothing for that application, and its page can still show what decided it.

## Who can take a review place

All of these must be true, and they are checked again inside the transaction:

- the application is In review and has an open place;
- the person is active and in the group (all Reviewers, all Admins, or named);
- they didn't send it to review;
- they have no conflict with the applicant;
- they have no other review on it, and never had one voided because of a conflict.

An Admin can move a pending review to someone else who passes the same checks. The old review is kept as void with the reason "moved", so the history stays complete. A submitted review can't be changed or moved.

### When there aren't enough people

Conflicts, the sender, and people leaving can make the group smaller than the number of reviews needed. The application still goes to review, but its page warns "Needs 2 more reviews, 1 person can give one". An Admin can fix it in two ways:

- For all Reviewers or all Admins: add a user with that role. They can take a place at once.
- For named users: add a person to this application's group. This is written to its history, and the rule itself doesn't change.

## Scoring

Impact counts 50%, Feasibility 30% and Value for money 20%. In tenths of a point, a review's score is `5 × impact + 3 × feasibility + 2 × value`, which is always a whole number, so nothing is rounded early.

| Review | Impact | Feasibility | Value | Tenths | Score |
|---|---|---|---|---|---|
| 1 | 7 | 8 | 6 | 71 | 7.1 |
| 2 | 7 | 8 | 6 | 71 | 7.1 |
| 3 | 7 | 8 | 6 | 71 | 7.1 |
| 4 | 8 | 8 | 4 | 72 | 7.2 |

The average is 285 ÷ 40 = 7.125, which rounds half up to **7.13**. The [schema checks](database/checks/constraints.sql) test this example.

## Conflicts of interest

| When the conflict is declared | What happens |
|---|---|
| Before taking a place | The application disappears from their list and can't be opened |
| With a pending review | The review becomes void and the place opens again |
| After submitting, still In review | Same: the review stops counting and the place opens |
| After it was Scored | Back to In review, the final score is cleared, and a replacement is needed |
| After it was Awarded, Declined or Disbursed | The decision stands, but they can no longer open the application |

The group is emailed each time a place opens again.

## Emails

| Event | Sent to |
|---|---|
| An application needs a review, or a place opens again | Everyone who can take a place on it. If nobody can, all Admins |
| An Admin moves a pending review | The new reviewer |
| An application is scored | The person who sent it to review |
| A bank account is entered or changed | All Admins. The email never contains the IBAN |
| A comment mentions someone | That person, unless they may not read the comments any more when the email is sent |

Each person gets their own email job, so one bad address doesn't cause repeats for everyone else.
