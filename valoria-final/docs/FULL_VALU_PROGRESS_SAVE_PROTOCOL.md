# Full VALU Assessment Progress-Save Protocol

Scope: the independent 58-question full VALU Index assessment only. The 9-question Taster uses separate persistence and is outside this protocol.

## Required save lifecycle

1. Keep a local checkpoint of the current answers, timings, current question and session identity.
2. Send cloud checkpoints through the same-origin `/valu/assessment/api/assessment-progress` proxy when the assessment is mounted on the main Valoria site.
3. Serialize checkpoint writes. Never allow an older checkpoint to finish after a newer checkpoint.
4. At execution time, attach the latest server-issued `resume_token`. Do not capture a possibly stale token when a React effect first queues the request.
5. Treat a successful HTTP response as the persistence acknowledgement. Only then show the participant that progress is saved.
6. Retry network failures and transient HTTP statuses (408, 425, 429, 5xx) with bounded exponential backoff. Do not retry authentication, ownership, identity or validation failures.
7. Keep local answers intact when cloud persistence fails. Explain the failure and provide a manual retry.
8. Restore only the full-assessment record through the authenticated dashboard handoff. Never merge Taster answers into the 58-question answer map.
9. Completion is terminal and idempotent. A delayed autosave must not downgrade a completed record.
10. Do not alter PRIME scoring, merit tiers, assessment question count, account ownership rules or marketplace eligibility as part of a save-protocol change.

## Release gates

- Unit and deterministic journey tests pass.
- Production build succeeds.
- Verify same-origin proxy routing from `valoriainstitute.com/valu/assessment`.
- Verify first save returns a resume token and the next queued save carries that token.
- Verify transient failures retry and terminal 4xx failures do not retry.
- Verify refresh/resume restores the same saved answers.
- Verify the 9-question Taster and its records remain unchanged.
- Deploy the assessment Worker and the site proxy only through their approved Cloudflare production workflows; run post-deploy smoke tests.

## Participant-facing states

- Saving: the latest checkpoint is being written.
- Saved: the server acknowledged the latest checkpoint.
- Save issue: cloud persistence failed; local answers remain on the open device and retry is available.
