# 10. User manual

How to work with Heron Grants, step by step. It is for the people who use the app every day; to install it, see the [README](../README.md#start).

The pictures come from the demo data, after uploading `sample-1.pdf` of the brief. Your own lists look a little different.

**Contents**

- [The basics](#the-basics): what happens to an application, signing in, finding things
- [For Officers](#for-officers): upload, check, send to review
- [For Reviewers](#for-reviewers): take a place, give scores, declare a conflict
- [For Admins](#for-admins): award, pay, and set everything up
- [Questions and answers](#questions-and-answers)

## The basics

### What happens to an application

| State | What it means | Who acts next |
|---|---|---|
| **Submitted** | The PDF has arrived and is read automatically | An Officer picks it up |
| **Eligibility** | One Officer is responsible and checks the values | That Officer sends it to review, or declines it |
| **In review** | Your organisation's rules decided how many reviews it needs, and from whom | Reviewers give their scores |
| **Scored** | All reviews are in, and the final score is their average | An Admin awards or declines it |
| **Awarded** | The money is set aside in the round's budget | An Admin records the payment |
| **Disbursed** | The grant has been paid | Nobody, it is finished |
| **Declined** | Refused by a person or by a rule, with the reason | Nobody, it is finished |

### Who does what

| | Officer | Reviewer | Admin |
|---|---|---|---|
| Upload, check and send applications to review | Yes | | Yes |
| Add applicants and enter their bank accounts | Yes | | Yes |
| Give scores | | Yes | If a rule asks for Admins |
| Award, pay, accept late applications | | | Yes |
| Rounds, rules, users, reports, history and the rest | | | Yes |

You only see the pages and buttons that you can use. If a button from this manual isn't there, your role or the state of the application doesn't allow it.

### Sign in

1. Open the app, http://localhost:8080 in the demo.
2. Enter your email and password, and choose **Sign in**.

![Sign in page](images/manual/01-sign-in.png)

The demo users are in the [README](../README.md#demo-logins). To sign out, use the small arrow next to your name, at the bottom left.

### Find your way around

You start on the **Dashboard**. The menu on the left has all your other pages.

![Dashboard of an Officer](images/manual/02-dashboard.png)

| What it shows | Who sees it |
|---|---|
| How many applications were received, aren't decided yet and were awarded | Officers and Admins |
| How long a decision takes on average | Admins |
| Applications by state and by programme. Choose a bar to open these applications | Officers and Admins |
| Applications received in each of the last twelve months. Point at a column for its number, or choose **Show as a table** | Officers and Admins |
| Open rounds, and how much of each budget is awarded | Officers and Admins |
| How many applications you can review, and how many reviews you have started and submitted | Reviewers and Admins |

If you have a conflict of interest with an applicant, their applications aren't in your numbers.

Pages update by themselves. When a colleague changes something, you see it without reloading.

### Find an application

Officers and Admins open **Applications**.

1. Narrow the list with the filters: round, state, programme, reviewer, or the days it was received. **Clear filters** shows everything again.
2. Choose a column title with arrows, such as **Amount** or **Score**, to sort by it.
3. Choose an application to open it on the right. The list stays where it was.

![The list with two filters](images/manual/03-application-list.png)

### Export a list

1. Set the filters, then choose **Export CSV**.
2. The panel **Exports** opens. When the file is **Ready**, choose **Download CSV**.

![Exports](images/manual/04-exports.png)

Large files take a few minutes. You can close the panel and come back with the button **Exports**. Only you can download your files, and they are deleted after 7 days.

### Write a comment

Open an application and choose the tab **Comments**. Everyone who can open the application can write there.

To ask someone in particular, type **@** and the start of their name, and choose them from the list. They get an email with your comment.

![Comments with a mention](images/manual/32-comments.png)

> A comment can't be changed or deleted later.

If you could still review the application, you see only your own comments. Those of others appear when you have submitted your review. Until then, nobody can mention you there either.

### Your timezone and password

Open **Profile**, at the bottom of the menu. Times across the app are shown in the timezone you choose here. Closing times of rounds and days in reports always use the organisation's timezone.

![Profile](images/manual/05-profile.png)

## For Officers

### 1. Upload an application

1. Choose **Upload application**, at the top of the menu.
2. Choose the round. Its closing time is shown below.
3. Choose the PDF, or drop it on the field. It can be up to 10 MB.
4. Choose **Upload**.

![Upload](images/manual/06-upload.png)

The application opens at once, and its values appear after a few seconds. You can already leave the page or upload the next one.

### 2. Pick it up

Choose **Pick up**. You are now responsible for this application, and its state is Eligibility. Only you or an Admin can change it.

![An application that has just been picked up](images/manual/07-picked-up.png)

The box **Before it can go to review** lists what is still missing, with a button that solves it. In this picture, only the applicant has to be linked.

### 3. Check the values

Each value shows the words from the PDF it was taken from, and how sure the app is:

- **High confidence**: the app is almost certain.
- **Medium or low confidence**: compare it with the document.
- **Missing**: it wasn't found. Type it in if it is in the document.

Choose **Edit** to correct values. The PDF stands next to the form, so you can compare them.

![Editing with the PDF next to the form](images/manual/08-edit.png)

**Applicant** links the application to your list of applicants:

- If the app knows the name, it offers a button such as **Link to Lantern Reading Project**.
- Otherwise search by name, or choose **Add new applicant**, and pick a type.

![Adding an applicant](images/manual/09-new-applicant.png)

Choose **Save changes** at the end.

### 4. Send it to review

Choose **Send to review**, and confirm. The review rules now decide how many reviews it needs and from whom. A rule can also decline it at once.

![Send to review](images/manual/10-send-to-review.png)

> After this, the values can't be changed any more, and you can't review the application yourself.

The box **Decisions** then shows which rule decided. The reviewers get an email, and you get one when all reviews are in.

![The decision of the rules](images/manual/11-in-review.png)

### Decline an application

If an application isn't eligible, choose **Decline…** and write the reason. Everyone who can open the application can read it.

### When a PDF couldn't be read

A scan or a photo has no text, so the app can't read it. The list shows **Couldn't be read**. Pick the application up, choose **Edit**, and type the values in.

![A PDF without text](images/manual/12-unreadable-pdf.png)

### Enter a bank account

1. Open **Applicants**, and choose the applicant.
2. Enter the **IBAN**, and choose **Save bank account**.

![Bank account of an applicant](images/manual/13-bank-account.png)

The number isn't shown again after you save it, not even to you. Only an Admin can see it, while paying a grant. All Admins get an email about every change, so that nobody can change an account unnoticed.

## For Reviewers

### 1. Find something to review

Open **Reviews**. **To review** lists the applications that need a review from you, the urgent ones first. **Your reviews** lists the ones you took.

![Reviews](images/manual/14-reviews.png)

### 2. Take a place

Open an application, read its values and the PDF in the tab **Document**, and choose **Take a review place**. The place is then yours, and nobody else can take it.

![Take a review place](images/manual/15-take-place.png)

If all places are taken, the application disappears from your list.

### 3. Give your scores

Choose a whole number from 0 to 10 for each of the three:

| | Counts for |
|---|---|
| **Impact** | 50% |
| **Feasibility** | 30% |
| **Value for money** | 20% |

The weighted score is worked out while you choose. In this picture it is 9 × 50% + 8 × 30% + 8 × 20% = 8.5.

![Scores](images/manual/16-scores.png)

Choose **Submit review**, and confirm.

> A submitted review can't be changed.

You can't see the reviews and comments of others until you have submitted yours. This keeps every review independent.

### Declare a conflict of interest

You have a conflict when you are close to an applicant, such as through family, work or money.

1. Open **Conflicts**.
2. Search for the applicant, and choose **Declare conflict**.

![Conflicts](images/manual/17-conflicts.png)

From then on you can't see or review their applications. Your reviews of this applicant stop counting, also those you have submitted, and someone else has to review instead. Removing the conflict later doesn't bring them back.

## For Admins

Admins can do everything an Officer can, on every application. This part has what comes on top.

### Award a grant

1. Open a **Scored** application, and choose **Award…**.
2. Check the score and what is left of the round's budget.
3. Enter the amount, up to the amount requested, and choose **Award**.

![Award](images/manual/18-award.png)

If the budget isn't enough, the app refuses and offers the amount that is left. An award can't be changed afterwards. To refuse the application instead, choose **Decline…**.

### Record a payment

The app records payments; it doesn't send money.

1. Open an **Awarded** application, and choose **Record payment…**.
2. Choose **Show bank account**. The history records who looked at it, and when.
3. Pay the grant in your bank or finance system.
4. Enter the **payment reference** from there, and choose **Record payment**.

![Payment](images/manual/19-payment.png)

### Accept a late application

An application that arrives after its round has closed is marked **Late**. It can't go to review until an Admin chooses **Accept…** and writes the reason.

![A late application](images/manual/20-late.png)

### Give work to someone else

- **An application:** open it, and choose **Assign to…**.
- **A review that isn't submitted yet:** open the application's tab **Reviews**, and choose **Move to…**.
- **When a rule names people and one of them can't review:** choose **Add a person** in the same tab. This counts for that application only.

![Reviews as an Admin sees them](images/manual/21-reviews-admin.png)

### Review rules

Rules decide what happens when an application is sent to review. They are checked from top to bottom, and **the first one that matches decides**. If none matches, two Reviewers have to review it.

![Review rules](images/manual/22-rules.png)

On each rule you can switch it on or off, move it up or down, edit it or delete it.

To add one:

1. Choose **New rule**, and give it a name.
2. Set the conditions, such as "Amount requested greater than 10,000". With several, choose whether all of them or only one must be true.
3. Choose **Preview matches** to see which of your applications fit. This changes nothing.
4. Choose the outcome: how many reviews, from whom and how urgent, or decline.
5. Choose **Add rule**. It goes to the end of the list, so move it up if it should be checked earlier.

![Preview of a rule](images/manual/23-rule-preview.png)

A change only counts for applications that are sent to review later.

### Rounds

**Rounds** shows until when each round is open, and what is left of its budget. **New round** adds one, with a name, a budget and a closing time. The closing time has to be in the future, so the calendar doesn't offer earlier days.

![Rounds](images/manual/24-rounds.png)

### Users

1. Open **Users**, and choose **New user**.
2. Enter the name and email, and choose the role.
3. Enter a first password, or choose **Suggest a strong password**. Copy it and give it to the person yourself, because it isn't emailed and can't be shown again.
4. Choose **Add user**.

![New user](images/manual/25-new-user.png)

Choose a name in the list to change the role, or to **Deactivate** someone who has left. They are signed out at once. Reviews they haven't finished go back to their group, and the ones they have submitted still count. You can reactivate them at any time.

### Reports

**Ranking** lists the scored applications of a round, the best first.

![Ranking](images/manual/26-report-ranking.png)

**Budget use** shows what is awarded and paid in each round and programme. **Time and workload** shows how long decisions take, and who still has reviews to do.

![Budget use](images/manual/27-report-budget.png)

### API keys

Partners use a key to send applications and record payments from their own systems. Open **API keys**, choose **New key**, and decide between **Read** and **Read and write**. Copy the key at once, because it can't be shown again. **Revoke** ends a key's access immediately. The [API design](05-api-design.md) is for the partner's programmers.

### Webhooks

A webhook tells your own systems at once when something happens to an application. Choose **New webhook**, enter the address, which has to start with `https://`, and choose the events. The secret is shown only once; the receiving system needs it to check that a message is really from Heron Grants.

![Webhooks](images/manual/28-webhooks.png)

The address in this picture belongs to the small [test receiver](../README.md#webhooks) that comes with the demo.

**All deliveries** shows what was sent, and how the other system answered. **Send again** repeats a delivery.

![Deliveries](images/manual/29-deliveries.png)

### Failures

**Failures** lists work in the background that failed for good: PDFs, emails, webhooks and exports. Solve the cause first, then choose **Run again**. A scan fails again, because it has no text, so enter its values by hand. After that it leaves this list.

![Failures](images/manual/30-failures.png)

### History

**History** shows who changed what, and when, also what partners did with their keys. It can't be changed or deleted. Each application has the same in its own tab **History**.

![History](images/manual/31-history.png)

### Settings

**Settings** has the organisation's timezone, the currency for new rounds and the usual closing time. The list of currencies shows the symbol and the name of each, such as "GBP (£) – British Pound". If you change the timezone, open rounds keep the time on their clock: 17:00 stays 17:00, in the new timezone.

## Questions and answers

**Why can't I send this application to review?**
Look at the box "Before it can go to review". It needs a linked applicant, an amount and a programme, and a late application has to be accepted by an Admin.

**Why can't I edit this application?**
Someone else is responsible for it, or it has already been sent to review. An Admin can assign it to you before that.

**The app says that someone else has changed this in the meantime. What now?**
Your change hasn't been saved, so that it can't undo theirs. Choose **Reload** in the message, look at what is different, and make your change again.

**I'm a Reviewer and an application has disappeared. Why?**
Others took its last place, an Admin moved your review, or you declared a conflict with the applicant.

**I sent an application to review and can't review it. Why?**
Whoever sends an application to review can't also score it. This holds for Admins too.

**I'm an Admin and can't open an application. Why?**
You have declared a conflict with its applicant. Another Admin has to decide about it.

**Someone forgot their password. What can we do?**
This version can't reset a password. If you still know yours, you can change it on your **Profile** page. Otherwise an Admin deactivates the account and adds a new one with another email address.

**Where are the emails in the demo?**
In the local mailbox at http://localhost:8025. Nothing leaves the computer.
