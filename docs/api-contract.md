# API conventions

## Canonical knowledge reads

All canonical knowledge reads live below `/api/v1/knowledge`:

- `GET /roles?q=&limit=&offset=` and `GET /roles/{id}`
- `GET /roles/{id}/skills`
- `GET /skills/{id}`, `/skills/{id}/resources`, and `/skills/{id}/topics`
- `GET /resources/{id}/topics`
- `GET /assertions/{id}/provenance`
- `GET /company-roles`, `/company-roles/{id}/context`, and `/company-roles/{id}/skills`

List results are ordered by name then stable ID. `limit` is 1–100 and `offset` is 0–10000. IDs use lowercase canonical syntax. Related-entity results embed assertion and provenance source metadata. Missing knowledge uses `KNOWLEDGE_NOT_FOUND`/404; unavailable Neo4j uses `DEPENDENCY_UNAVAILABLE`/503; inconsistent stored knowledge uses sanitized `KNOWLEDGE_INCONSISTENT`/500. Graph mutation is intentionally absent from HTTP.

Application APIs live under `/api/v1`. Infrastructure diagnostics use unversioned `/health/live` and `/health/ready`; they are not business APIs. `/api/v1/system` describes identity, version and implemented phase.

`GET /skills` is also available as a bounded canonical picker for evidence correction.

## Private student APIs

`POST /auth/register` and `POST /auth/token` issue short-lived bearer JWTs. All `/student` routes require that token and derive ownership exclusively from its signed subject. Private identifiers are opaque and every repository lookup also filters on the authenticated owner.

- `PUT /auth/password` with `current_password` and `new_password`: signs out every other device and returns a new token
- `POST /auth/password/forgot` with `email`: always 202, so it never reveals whether an account exists. Without a mail server it returns `MAIL_NOT_CONFIGURED`/503
- `POST /auth/password/reset` with `token` and the new password: a link works once; otherwise `RESET_LINK_INVALID`/400
- `GET|PUT /student/profile`
- `POST|GET /student/resumes`
- `POST /student/resumes/{id}/process`
- `DELETE /student/resumes/{id}`
- `GET /student/resumes/{id}/evidence` and `GET /student/evidence`
- `PUT /student/evidence/{id}` with `CONFIRM` or `REJECT`
- `POST /student/gap-analyses` and `GET /student/gap-analyses/{id}`

`POST /auth/logout` revokes the presented token for every replica until it would have expired. Sign-in and registration attempts are limited; exceeding a limit returns `RATE_LIMITED`/429 with `Retry-After`. Deleting a resume hides it immediately and removes its file and evidence; if storage is unavailable, a background sweep finishes the removal. The same file can be uploaded again afterwards. Uploading a file whose earlier processing failed processes it again.

## Interview sessions

The server owns the questions, their order, and when an interview ends. All routes are under `/api/v1/interview`.

- `POST /sessions` with `role_id`, `resume_id`, `final_round` and an optional `skill_id`: starts and returns the first question in `current`. The technical round tests that skill; an unknown one returns `SKILL_NOT_FOUND`/404. `interview_type` is `full` (default), `technical`, `behavioral`, `hr` or `custom`. A custom interview needs one to five `custom_questions`, and only a custom interview may have them
- `GET /sessions`, `GET /sessions/{id}`, `DELETE /sessions/{id}`
- `POST /sessions/{id}/answers` with `turn_index` and `answer`: saves the answer, then returns the next question. Repeating the same request is safe, including after a timeout or model failure
- `POST /sessions/{id}/finish`: ends early, optionally with the answer in progress
- `PUT /sessions/{id}/transcript` with `answers`: corrects wording only and drops feedback about the old wording
- `POST /sessions/{id}/feedback`: returns 202; poll the session until `feedback.status` is `ready` or `failed`. HR and custom rounds have `score: null` and a tip in `recommendation`

- `GET /speech`: loads the speech model and returns `{"ready": true}`, or 503 when spoken answers cannot be transcribed. With a remote speech server it does not contact that server

A request that no longer matches the session returns `INTERVIEW_STATE_CHANGED`/409.

## Coaching

All routes are under `/api/v1/coaching` and use only the signed-in student's records.

`GET /coaching/plan` ranks the target role's skills, most useful to practise first. Each item has its `importance`, `resume_status`, `state`, `priority`, and `observations` (newest first: session, date, checks met, checks missing). The first three also have learning `resources`. `state` is `NOT_TESTED`, `NEEDS_PRACTICE`, `UNSETTLED`, `REFRESH` or `ANSWERED_WELL`; none of them is a proficiency level. Without a target role it returns `TARGET_ROLE_NOT_FOUND`/404. See [ADR-007](architecture/ADR-007-coaching-loop.md).

- `GET /progress`: the latest 50 interviews with their scored rounds, and up to 20 recent actions. Nothing in it is estimated beyond the interview scores
- `GET /resources`: the learning resources in the knowledge graph, with the student's bookmarks
- `PUT|DELETE /bookmarks/{resource_id}`: saves or removes a bookmark
- `GET /search?q=`: finds roles and skills by name; `q` is 2 to 80 characters
- `POST /assistant` with `question`: returns a short `answer` from the configured language model, based on the target role, the practice plan and the learning resources. The conversation is not saved
- `POST /companies` with `company` (2 to 80 characters): returns 202 and a guide for that company and the student's target role. `again: true` asks for a new search when the guide is more than a week old. Poll `GET /companies/{guide_id}` until `status` is `ready` or `failed`. `findings` has `rounds`, `dsa` and `ai` topics with the number of pages that mention them, reported `questions` with their topics, page and date (`full_text` is set when a long question was shortened, `also` lists other pages with the same question, `names` is another company in it), the `sources` that were read, and `more` pages that are only linked. `practised` lists the questions this student has answered in an interview. A `ready` guide with an `error` is an older one that could not be searched again. `POST /companies/{guide_id}/answers` with a `question` from the guide returns its hint and answer, or only steps when `personal` is true. See [company search](company-search.md)

Uploads use multipart field `file` and return the resume after synchronous processing. An extraction or normalization failure returns a safe error while retaining an explicit retryable record. Private resume responses exclude `student_id` and never expose a storage key or filesystem path.

## Success

Typed payloads are returned directly without a generic success envelope. Liveness returns HTTP 200 with `status: alive`. Readiness returns HTTP 200 with `status: ready` and `dependencies.mongodb` and `dependencies.neo4j` set to `up`.

## Errors

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested endpoint does not exist.",
    "request_id": "example-request"
  }
}
```

Readiness HTTP 503 additionally retains its typed health payload:

```json
{
  "status": "not_ready",
  "dependencies": { "mongodb": "down", "neo4j": "up" },
  "error": {
    "code": "DEPENDENCY_UNAVAILABLE",
    "message": "A required service is unavailable.",
    "request_id": "example-request"
  }
}
```

| Status | Code | Policy |
| --- | --- | --- |
| 401 | `AUTHENTICATION_REQUIRED` / `INVALID_CREDENTIALS` | Generic authentication failure |
| 404 | `NOT_FOUND` | No echo of supplied URL |
| 413 | `RESUME_TOO_LARGE` | Configured bounded upload |
| 415 | `UNSUPPORTED_RESUME_TYPE` | Extension, MIME, and signature must agree |
| 405 | `METHOD_NOT_ALLOWED` | Preserve `Allow` header |
| 422 | `VALIDATION_ERROR` | No raw input/context echo |
| 503 | `DEPENDENCY_UNAVAILABLE` | No credentials or driver details |
| 500 | `INTERNAL_ERROR` | No traceback, even with debug enabled |

No validation-only test endpoint is shipped. Tests install temporary routes into isolated app factories to exercise real FastAPI validation and exception paths. Framework CORS preflight rejections follow the CORS middleware's HTTP 400 behavior, not the application error schema.

`X-Request-ID` accepts only `[A-Za-z0-9_-]{1,64}`; otherwise a new 32-character UUID hex ID is generated. It appears in response headers, error payloads, request state and logs. Background jobs keep the ID of the request that started them. It is correlation metadata, never authorization. CORS exposes it to permitted browser origins. Responses also carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

The frontend validates health, knowledge, and student bodies at runtime, not only via TypeScript assertions. It accepts readiness 503 as a reachable backend with unavailable dependencies. Other HTTP failures become normalized `ApiError` values, retaining status/code/request ID while suppressing raw error messages. Network failures, deadlines and cancellation have distinct codes. Private requests use an in-memory bearer token or the same-origin `HttpOnly` session cookie.
