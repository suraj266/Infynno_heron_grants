# 6. Security

What could go wrong, what stops it, and how we will test it.

| Risk | Protection | Test |
|---|---|---|
| One organisation sees another's data | Organisation id taken from the session or key only; in every query and foreign key ([decision 2](decisions/002-organisation-isolation.md)) | Sign in to B and request each kind of A's records, files, exports and live updates |
| A reviewer opens an application they have a conflict with | One "may this user see this application?" function, used by the list, detail, document, history and live updates | Declare a conflict, then try each of those |
| A reviewer sees others' scores before submitting | The API leaves out the reviews of others and their history entries; the page doesn't have to hide anything. Admins, who move reviews, still see who has one, but no scores | Read the raw API response as that reviewer |
| Someone reviews an application they sent | Checked inside the transaction, for Admins too, and when a review is moved | Send as an Admin, then try to take a place and to be moved onto it |
| An IBAN leaks | Encrypted; one endpoint returns it; left out of logs, history and email ([decision 12](decisions/012-bank-accounts.md)) | Save a known IBAN, then search logs, history, emails and API responses for it |
| Payment to a changed account | Versions, an email to all Admins, and refusal if it changed since it was viewed | Change it between viewing and paying |
| Overspending a budget | Conditional update and a CHECK ([decision 7](decisions/007-concurrency.md)) | Many awards at once, through both API copies |
| A stolen password list | Argon2id, slowed sign-in attempts, the same message for every failure | Repeated failed sign-ins |
| Another site acts as a signed-in user | `SameSite` cookie and an origin check, including for WebSockets | Send a request with a foreign origin |
| A script hidden in applicant data | React escapes text; a content security policy; PDFs can't run as pages | An applicant named `<script>` |
| A formula hidden in a CSV | Values starting with `=`, `+`, `-`, `@`, a tab or a carriage return are made plain text | Export an applicant named like a formula (`exports.test.ts`, `csv.test.ts`) |
| A harmful PDF | Size and type checks; read in a separate process with time and output limits | Damaged, huge and endless files |
| A webhook aimed at internal systems | Private addresses are refused when connecting; no redirects | Register `https://169.254.169.254/`, which is refused at once, and a name that resolves to a private address, which is refused when sending (`webhooks.test.ts`, `webhook-address.test.ts`) |
| A leaked API key | Only its hash is stored; it is never logged; read-only keys; can be revoked at once | Use a key straight after revoking it, and search the log for it (`api-keys.test.ts`) |
| Guessing API keys, or overloading the API with one | 32 random bytes; a limit for each key and for wrong keys from one address ([decision 14](decisions/014-public-api-and-webhooks.md)) | Go past both limits, through two API copies (`public-api.test.ts`) |
| SQL injection | Kysely sends values separately from the query; sort columns come from a fixed list | An unknown sort value gives 422 |

## Secrets

- All secrets come from environment variables, which Compose reads from `.env`. Git ignores that file, and the values in `.env.example` are only for a local computer. The API refuses to start if one is missing.
- Compose includes working **demo** values, so the evaluator needs no setup. They are marked as such, and must be replaced anywhere real.
- Logs are JSON with a request id. Passwords, cookies, keys and IBANs are removed before writing.

## Known limits

- There is no two-factor sign-in and no password reset by email. The brief doesn't ask for them, but a real launch should have them.
- Uploaded PDFs aren't scanned for viruses.
- An Admin who has already read the reviews of a Scored application could take a replacement place on it, if a conflict reopens it and its rule asks for Admins. Admins need those reviews to decide on an award, so we can't hide them. The history shows who reviewed. If the rule names people, an Admin can't be added any more once someone has submitted a review.
- Officers don't keep a list of conflicts, because they don't review. If a Reviewer with conflicts becomes an Officer, those stay and keep hiding the applications. To change them, an Admin gives the person their old role back for a moment.
- An open page is checked every 20 seconds. After someone is deactivated, their page can still hear for that long that something has changed, but not what: loading the change is refused at once.
