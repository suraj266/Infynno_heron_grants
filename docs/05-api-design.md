# 5. API design

There are two APIs in front of the same services:

| | Web app API | Public API |
|---|---|---|
| Path | `/api/...` | `/api/v1/...` |
| Used by | Our React app | Partner systems |
| Signs in with | Session cookie | `Authorization: Bearer hg_...` |
| Can change | Whenever we need | Only in ways that don't break partners |
| Described in OpenAPI | No | Yes: `/api/v1/openapi.json`, readable at `/api/docs` |

## Public API

| Method and path | Access | Does |
|---|---|---|
| `GET /api/v1/applications` | Read | Lists applications, with `round_id`, `state`, `changed_since`, `limit` (1 to 100, default 50) and `cursor` |
| `GET /api/v1/applications/{id}` | Read | One application, with its state and final score |
| `POST /api/v1/applications` | Read-write | Form upload: `file`, `round_id`, optional `external_reference` |
| `POST /api/v1/applications/{id}/payment` | Read-write | Records a payment: `{ "reference": "PAY-1042" }` |
| `GET /api/v1/rounds` | Read | Lists rounds, so a partner can find the `round_id` it needs |

The last one isn't in the brief, but without it a partner couldn't find out a round's id.

An Admin makes a key on the page "API keys", where it is shown once. A **read** key can only do what has "Read" in the table. Anything else is refused with 403. A session cookie doesn't work here, and a key doesn't work in the web app API.

The description is made from the same Zod schemas that check the requests, so the two can't differ. A test compares it with every route and with real answers. `/api/docs` shows it as a page on which each request can be tried with a key.

### Example

```json
{
  "data": [
    {
      "id": 1042,
      "external_reference": "PORTAL-88",
      "round_id": 7,
      "state": "scored",
      "late": false,
      "received_at": "2026-12-29T10:15:30.120Z",
      "updated_at": "2026-12-30T09:00:00.000Z",
      "applicant_name": "Lantern Reading Project",
      "project_title": "Reading buddies for primary schools",
      "programme": "education",
      "amount_requested": { "minor": 2400000, "currency": "GBP" },
      "final_score": "7.50",
      "awarded_amount": null
    }
  ],
  "next_cursor": "eyJ1IjoiMjAyNi0xMi0zMFQwOTowMDowMFoiLCJpIjoxMDQyfQ"
}
```

- Lists are ordered by `updated_at`, then `id`. `next_cursor` is `null` on the last page.
- The score is text, so `7.50` keeps its two decimals.
- Bank accounts, individual reviews and people's names are never in the public API.
- A parameter or field that we don't know is refused with 422. Ignoring a typing mistake in a filter would return everything.
- `changed_since` needs an offset, such as `2026-12-30T09:00:00Z`, and includes that moment itself.
- We may add fields to an answer. Partners should ignore the ones they don't know.

**Keeping in step.** A partner stores the newest `updated_at` it has seen and asks for `changed_since` one minute earlier. The overlap matters because a change becomes visible a moment after its timestamp is set. Seeing an application twice does no harm. `late` follows from the closing time of the round. When an Admin extends a round, its applications are no longer late, but their `updated_at` stays the same: compare `received_at` with the `closes_at` from `GET /rounds` if you depend on it.

### Safe repeats

A partner that got no answer can send the same request again:

- **An application** with an `external_reference`: 201 the first time, with its address in `Location`. After that 200 with the same application, and nothing is stored twice. If the file or the round is another one, the answer is 409 `external_reference_used`. Without a reference, every upload is a new application.
- **A payment** with the same `reference`: 200 every time. With another reference: 409 `already_paid`.

### Limits

120 requests per minute for each key (`API_REQUESTS_PER_MINUTE`), counted before the body is read. Every answer to a working key, also an error, has `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (in seconds). Past the limit the answer is 429 with `Retry-After`.

Wrong keys are counted for each network address. After 1,000 in 15 minutes, everyone at that address has to wait.

### Codes

| Code | Status | Meaning |
|---|---|---|
| `missing_api_key`, `invalid_api_key` | 401 | There is no key, or it is wrong or revoked |
| `not_allowed` | 403 | The key can only read |
| `external_reference_used` | 409 | The reference belongs to an application with another file or round |
| `wrong_state`, `already_paid` | 409 | The application isn't Awarded, or was paid with another reference |
| `validation_failed` | 422 | `details.fields` has a message for each wrong value |
| `rate_limit_exceeded` | 429 | This key made too many requests |
| `too_many_attempts` | 429 | Too many wrong keys came from this address |

## Errors

Both APIs use one format, with a message that can be shown to a person:

```json
{
  "error": {
    "code": "budget_exceeded",
    "message": "This award would take the round over its budget. £5,000.00 is left.",
    "details": { "remaining_minor": 500000 },
    "request_id": "0b7c9a52-..."
  }
}
```

| Status | When |
|---|---|
| 400 | The request is malformed |
| 401 | Not signed in, or the key is wrong or revoked |
| 403 | Signed in, but this role or key may not do it |
| 404 | It doesn't exist, **or it belongs to another organisation**, or this reviewer may not see it |
| 409 | It conflicts with the current state: wrong state, stale version, no budget or no place left |
| 413, 415 | The file is over 10 MB, or isn't a PDF |
| 422 | A value is invalid; `details` names the field |
| 429 | Too many requests |

## Web app API

| Area | Main endpoints |
|---|---|
| Sign-in | `POST /api/session`, `GET /api/session`, `DELETE /api/session` |
| Own profile | `PATCH /api/me` (timezone, password) |
| Applications | `GET, POST /api/applications`, `GET, PATCH /api/applications/{id}`, `GET .../document`, `GET .../history`, `GET /api/applications/filter-options` (the rounds and reviewers to filter by) |
| Comments | `GET, POST /api/applications/{id}/comments`. A comment has a `body` and the `mentionedUserIds`; the answer also says whom this person can mention |
| Workflow | `POST /api/applications/{id}/` followed by `pick-up`, `assign`, `accept-late`, `send-to-review`, `decline`, `award` or `payment` |
| Reviews | `GET /api/applications/to-review`; `POST /api/applications/{id}/reviews` takes a place; `PUT /api/reviews/{id}` submits scores; `POST /api/reviews/{id}/move`; `GET /api/applications/{id}/reviewers` lists who can take over a review or be added; `POST` to the same address adds a person to a named group (Admin) |
| Applicants | `GET, POST /api/applicants`, `GET, PATCH /api/applicants/{id}`, `PUT /api/applicants/{id}/bank-account` |
| Viewing an IBAN | `POST /api/applications/{id}/bank-account/view` (Admin, Awarded only, recorded in the history) |
| Conflicts | `GET, POST /api/conflicts`, `DELETE /api/conflicts/{applicantId}`, `GET /api/conflicts/applicants?search=` (names only, for Reviewers and Admins) |
| Admin | `/api/rounds`, `/api/rules` and `PUT /api/rules/order`, `/api/users`, `/api/api-keys`, `/api/webhooks`, `/api/settings`, `/api/audit` |
| Rule preview | `POST /api/rules/preview` takes the conditions of a rule and changes nothing. It answers how many applications match, how many of them aren't decided yet, and the newest ten |
| Webhook deliveries | `GET /api/webhooks/{id}/deliveries`, `POST /api/webhooks/{id}/deliveries/{deliveryId}/resend` |
| Failures | `GET /api/failures?kind=`, `GET /api/failures/counts`, `POST /api/failures/{kind}/{id}/retry`, where the kind is `pdf`, `email`, `webhook` or `export` |
| Reports | `GET /api/reports/` followed by `ranking`, `budget`, `decision-time` or `pending-reviews` (Admin) |
| Dashboard | `GET /api/dashboard/applications` (Officer and Admin) counts applications by state, programme and month received. `GET /api/dashboard/reviews` (Reviewer and Admin) counts the person's own reviews |
| Exports | `GET, POST /api/exports`, `GET /api/exports/{id}`, `GET /api/exports/{id}/file`. Everyone only sees their own |
| Live updates | `GET /api/live` (WebSocket) |

The application list takes these filters: `round`, `state`, `programme`, `reviewer`, `receivedFrom` and `receivedTo`. It sorts by date received (the default), final score, amount requested or last change. The list of applications to review is always sorted by priority.

Every report takes `from` and `to`, two days by the organisation's clock, both included. What the period is about differs for each report ([choice 16](01-requirements.md)). The ranking also needs a `round`, and has pages. Its cursor carries the rank on, so a later page doesn't read the earlier ones. Applications of an applicant that the Admin has a conflict of interest with are left out, but they keep their ranks, and `leftOut` says how many there are.

`POST /api/exports` takes the filters and order of the application list and answers 202, because a worker writes the file. The page asks every 2 seconds how far it is.

Workflow actions are separate endpoints rather than `PATCH { "state": ... }`. Each one needs different input and permission, and a client can't ask for a state directly.

Requests that change an application send the `version` they loaded. If it is out of date, the answer is 409 with code `stale_version`. Taking a place, submitting scores, moving a review and adding a reviewer don't send one: they change one review, and other reviewers may work on the application at the same time. The state, the places left and the review itself are checked under a lock instead.

Repeating a `PUT` or `DELETE` is harmless, because nginx sends one again when an API copy stops while answering. Submitting the same scores twice answers 200 both times, and deleting a rule that is already gone answers 204.

The other refusals each have a code of their own, so the web app can explain them:

| Code | Status | Meaning |
|---|---|---|
| `wrong_state` | 409 | The application has already moved on, so this action isn't possible now |
| `still_reading` | 409 | Its PDF is still being read, so it can't be picked up yet |
| `not_allowed` | 403 | This role doesn't have the permission for it |
| `not_assigned` | 403 | Another Officer is responsible for it |
| `not_ready_for_review` | 409 | Something is missing before it can go to review; `details.missing` lists what |
| `no_place_left` | 409 | Someone else took the last review place |
| `already_reviewing` | 409 | This person already has a review on the application |
| `already_submitted` | 409 | The review has its scores, so it can't be changed or moved |
| `review_void` | 409 | The review no longer counts, for example because it was moved to someone else |
| `cannot_review` | 403 | They sent it to review, have a conflict of interest, or aren't in its group |
| `budget_exceeded` | 409 | The round has too little left; `details.remaining_minor` says how much |
| `bank_account_changed` | 409 | The bank account isn't the one the Admin looked at any more |
| `bank_account_unreadable` | 409 | The stored IBAN can't be decrypted, so it has to be entered again |
| `already_paid` | 409 | The grant was paid with another payment reference |
| `export_not_ready` | 409 | The file is still being written, or couldn't be written |
| `last_admin` | 409 | This would leave the organisation without an active Admin |
| `webhook_off` | 409 | The webhook is turned off, so nothing can be sent to it again |
| `already_handled` | 409 | This is no longer a failure. Someone may have run it again already |
| `cannot_export` | 409 | The person who asked for the export may not export any more, so it can't be written again |
| `file_too_large`, `not_a_pdf` | 413, 415 | The uploaded file isn't accepted |

## Live updates

A page opens a WebSocket at `/api/live` with its session cookie. It sends one kind of message, and gets four ([decision 8](decisions/008-live-updates.md)):

| From | Message | Meaning |
|---|---|---|
| Page | `{ "viewing": 42 }` | It shows application 42 now. `null` means none |
| API | `{ "type": "application_changed", "applicationId": 42 }` | Load the application that you show again |
| API | `{ "type": "list_changed" }` | Some application has changed. It doesn't say which |
| API | `{ "type": "viewers", "applicationId": 42, "viewers": [...] }` | Who else has it open: their ids and names |
| API | `{ "type": "alive" }` | Sent every 20 seconds, so that a page notices a dead connection |

A request from another website gets 403, and one without a session 401. When the session ends, the API closes the connection with code 1008.

## Webhooks

```
POST https://finance.example.org/hooks/heron
Heron-Event-Id: 7d0f3c1e-...
Heron-Signature: t=1798621200,v1=5f8a...
```

```json
{
  "id": "7d0f3c1e-...",
  "type": "application.awarded",
  "occurred_at": "2026-12-30T09:00:00.000Z",
  "data": {
    "application_id": 1042,
    "external_reference": "PORTAL-88",
    "version": 9,
    "state": "awarded",
    "previous_state": "scored",
    "awarded_amount": { "minor": 2000000, "currency": "GBP" }
  }
}
```

- `v1` is the HMAC-SHA256 of `t + "." + body` in hex, using the endpoint's secret. The secret is only in the answer of `POST /api/webhooks`.
- `t` is when this attempt was sent, in seconds since 1970. A receiver should refuse a request that is more than five minutes old.
- Any 2xx answer within 10 seconds counts as delivered, and the rest of the answer isn't read. Anything else, also a redirect, is retried with growing delays: 8 attempts in about a day.
- The content is fixed when the application moves. A retry sends the same content with the same `id`, but a new signature. `version` tells which of two events is the newer one.
- Awarding sends both `application.status_changed` and `application.awarded`, to the endpoints that asked for each. Payments do the same with `application.disbursed`. The upload itself sends nothing, because the application hasn't moved yet.
- An address has to start with `https://` and must not lead to a private network. A literal private address is refused with 422 when it is saved, and a name when we connect to it.
- An Admin can send a delivery again from the log. It gets the same `id` and content, a new signature, and 8 new attempts.
- What still waits when a webhook is turned off or deleted isn't sent any more, and nothing is caught up on later. A new address also gets what couldn't be delivered to the old one.

To try it out without a system of your own, use the receiver that comes with Compose. It prints each webhook, and with the secret it also says whether the signature is right:

1. Add a webhook with the address `http://webhook-receiver:4000/` and copy its secret.
2. Start the receiver with that secret: `WEBHOOK_SECRET=whsec_... docker compose --profile webhooks up -d webhook-receiver`
3. Move an application, and look at `docker compose logs -f webhook-receiver`
