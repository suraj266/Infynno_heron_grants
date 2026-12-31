# 1. Requirements

What we are building, in our own words, and the choices we made where the brief leaves room.

## The product

Foundations use Heron Grants to run funding rounds. Officers upload grant applications as PDFs, the system reads them, the foundation's own rules decide how many reviews each one needs, Reviewers score them, and Admins award grants and record payments. Many foundations (**organisations**) share one deployment, and none may ever see another's data.

![Who uses Heron Grants](images/01-system-context.png)

## Who can do what

| Action | Officer | Reviewer | Admin | API key |
|---|---|---|---|---|
| See applications | All | Only ones they can review or have reviewed | All | All |
| Upload an application | Yes | No | Yes | Read-write key |
| Pick up a Submitted application | Yes | No | Yes | No |
| Assign or reassign an application | No | No | Yes | No |
| Correct values, link an applicant, send to review, decline as ineligible | If assigned to them | No | Yes | No |
| Add or change applicants | Yes | No | Yes | No |
| Enter or change a bank account | Yes | No | Yes | No |
| View a bank account | No | No | Only while paying an Awarded application | No |
| Take a review place and score | No | If in the group | If the rule asks for Admins or names them | No |
| Move a pending review to someone else | No | No | Yes | No |
| Keep their own list of conflicts (searching applicants by name only) | No | Yes | Yes | No |
| Accept a late application | No | No | Yes | No |
| Award or decline a Scored application | No | No | Yes | No |
| Record a payment | No | No | Yes | Read-write key |
| Rounds, rules, users, keys, webhooks, settings, reports, audit history | No | No | Yes | No |
| Export a filtered list to CSV | Yes | No | Yes | No |

Three rules apply to everyone, Admins included:

- Nobody reviews an application they sent to review.
- Nobody opens or reviews an application from an applicant they have a conflict with.
- Someone who could still review an application can't see its other reviews until they have submitted their own.

### Users and roles

There are three fixed roles, and every user has exactly one. An Admin can add users to their own organisation, change a user's role, and deactivate or reactivate a user. Changes take effect on the user's next request. A role can't be taken away without giving another; to remove someone's access, the Admin deactivates them. What happens to their unfinished work is in choice 12 below.

Admins can't create roles of their own, because the brief has exactly three. The design leaves room for it ([decision 18](decisions/018-roles-and-permissions.md)).

## The hard parts

These are the requirements most likely to go wrong, and where each is handled.

| Requirement | What could go wrong | Where we deal with it |
|---|---|---|
| The app must start from the README on a clean Ubuntu machine | An image is no longer published, or a step needs a tool that isn't there | [Decision 15](decisions/015-compose-and-pinned-images.md) |
| Organisations are separate | One forgotten `WHERE org_id = ?` leaks data | [Decision 2](decisions/002-organisation-isolation.md) |
| Awards never exceed the budget | Two Admins award at the same moment on different API copies | [Decision 7](decisions/007-concurrency.md) |
| N review places, no more | Two reviewers take the last place together | [Decision 7](decisions/007-concurrency.md) |
| A conflict declared after reviewing | The score is already final, so it has to be undone | [Workflow](04-workflow-and-rules.md#conflicts-of-interest) |
| Officers can't see a bank account | It leaks through the API, history, logs or email | [Decision 12](decisions/012-bank-accounts.md) |
| 200,000 applications | Lists and reports slow down | [Database design](03-database-design.md#speed-with-200000-applications) |
| Live updates with two API copies | The change happens on one copy, the viewer is on the other | [Decision 8](decisions/008-live-updates.md) |
| Email, webhooks and PDF reading | The change is saved but the message is lost | [Decision 6](decisions/006-job-queue-in-mysql.md) |

## Choices where the brief leaves room

If any of these turns out to be wrong, this is the list to change first.

| # | Question | Our choice | Why |
|---|---|---|---|
| 1 | The PDF says $ but the organisation uses £ | Keep the number, lower its confidence and show a warning. No conversion | A silent conversion would change what the applicant asked for |
| 2 | When exactly is an application "received"? | When the API has the whole file, by the database clock | Two API copies can have slightly different clocks |
| 3 | An Admin moves a round's closing time | Lateness is worked out from the round, not stored. The new time must be in the future | Extending a deadline makes the extra applications on time, and an on-time one can never become late |
| 4 | An Admin changes the organisation's timezone | Open rounds keep their local time (17:00 stays 17:00) and get a new UTC moment. Closed rounds don't change. Refused if a round would end up closing in the past | The brief defines closing in the organisation's timezone |
| 5 | Who can edit during Eligibility? | The assigned Officer, or any Admin | "An Officer has picked it up" means one person is responsible |
| 6 | Can values change after sending to review? | No | Rules and scores were based on them |
| 7 | What must be filled in before review? | Applicant, amount and programme | Rules, conflicts and award limits need them |
| 8 | Who can take over a moved review? | Someone in the same group with no conflict, who isn't the sender and has no review on it | Otherwise moving a review would get around the rule |
| 9 | Who can a rule name? | Active Reviewers and Admins, at least as many as the reviews it needs. Otherwise the rule isn't saved | Officers don't review, and a rule with too few people could never be completed |
| 10 | An Admin edits a rule while applications are in review | Those applications keep the rule as it was | Requirements shouldn't change midway |
| 11 | Someone removes a declared conflict | They can see new applications again, but can't review one where their review was voided | Stops "declare, remove, score again" |
| 12 | A user is deactivated or changes role | Their pending reviews are released and the group is emailed again. Submitted reviews still count. Applications assigned to them can be reassigned by an Admin. The last active Admin can't be removed | Nobody should wait on someone who has left |
| 13 | A partner sends the same external reference twice | Same file and round: return the first application. Otherwise: refuse | Makes a retry after a timeout safe |
| 14 | A partner records the same payment twice | Same reference: return the first result. Different reference: refuse | Same reason |
| 15 | Paying without a bank account on file | Allowed, with a warning on screen | The finance system may already hold the details |
| 16 | Which date do date filters use? | Application list and ranking: received. Budget: awarded. Average days: decided. Pending reviews: when the place was taken | Each one filters on the event it is about |
| 17 | Which timezone do dates use? | Lists use the user's; closing times and reports use the organisation's, and name the timezone if it isn't the user's own | Two Admins must see the same report totals |
| 18 | Which applications are in the round ranking? | Every one with a final score, including those since awarded, declined or paid | The ranking shouldn't lose rows as decisions are made |
| 19 | How do equal scores rank? | 1, 1, 3 | Standard competition ranking |
| 20 | Who can export a list to CSV? | Officers and Admins. The file can be downloaded only by the person who asked for it | Reviewers see only their own applications, and an export would outlive a conflict they declare later |
| 21 | Does an upload send `application.status_changed`? | No, only later changes do | Nothing has changed yet |
| 22 | Fewer people can review an application than the reviews it needs | It still goes to review, with a warning on its page. An Admin adds a user, or adds a person to that application's named group | In review can only become Scored, so without a way to add someone it would wait forever |
| 23 | What does a rule's priority do? | It is shown in the list, and Reviewers see Urgent first, then the oldest | The brief names the levels but not their effect |
| 24 | Can a submitted review be changed? | No | The final score may already depend on it |
| 25 | Does a conflict also stop an Admin from awarding, declining or paying? | Yes, for that applicant. Another Admin has to do it | Someone with a conflict shouldn't decide about the money either |
| 26 | How does a new user get a password? | The Admin sets a first one. Users change their password and timezone on their profile page | The brief has no invitation email |
| 27 | Which applications do the numbers on the dashboard count? | Those that the person can see, so without the applicants they have a conflict of interest with. Months are by the organisation's clock | Each bar opens a list, and both must show the same number |

## Optional features

Built once everything above worked, in this order:

| Feature | What it does | Choices we made |
|---|---|---|
| Webhook delivery log | An Admin sees every delivery of a webhook, with its answer, and can send one again | It keeps its event id, so a receiver can tell that it already has it |
| Rule preview | While editing a rule, an Admin sees how many applications match its conditions, and the newest ten | It looks at the conditions only, not at the rules before it. It also says how many of them aren't decided yet, because only those could still be affected |
| Processing failures | An Admin sees which PDFs, emails, webhooks and exports were given up on, and why, and can run each again | It goes away by itself once it is solved elsewhere, for example when someone enters the values by hand |
| Metrics | Numbers for Prometheus, from each copy of the API | They are about all organisations together, and can't be reached from outside |
| Comments with mentions | Everyone who may see an application can comment on it. Typing @ suggests names, and whoever is mentioned gets an email | Someone who could still review the application sees only their own comments, because those of others can give away a score. For the same reason nobody can mention them yet. A comment can't be changed or deleted, like the history |

OCR is out of scope in the brief.
