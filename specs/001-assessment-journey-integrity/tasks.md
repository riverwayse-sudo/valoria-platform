# Tasks: Account and assessment journey integrity

- [ ] P001 Inventory current auth, Taster, full-assessment, scoring, profile and marketplace tests.
- [ ] P002 Assign stable scenario IDs and map existing test coverage to FR-001–FR-013.
- [ ] P003 Add synthetic fresh-account and confirmation lifecycle fixtures using a staging-safe mail sink.
- [ ] P004 Add existing-account routing cases for each incomplete/completed lifecycle state.
- [ ] P005 Add full-assessment save/reload/sign-in/resume assertions; prove Taster state is not merged.
- [ ] P006 Add duplicate save/completion/submission and safe-retry idempotency cases.
- [ ] P007 Add expired, replayed, malformed and mismatched handoff negative tests.
- [ ] P008 Obtain approval for scoring version and golden PRIME point/tier fixtures; do not fabricate expected values.
- [ ] P009 Add eligibility/listing boundary and canonical multi-capability identity tests.
- [ ] P010 Add cross-account authorization and privacy regression tests.
- [ ] P011 Run Jest, Worker contract, build/bundle and isolated Cloudflare staging E2E/browser audits.
- [ ] P012 Review evidence, close traceability gaps and document release/rollback readiness.

## Completion rule
A task is complete only when the named scenario is executable, has a deterministic expected outcome, and has a recorded passing run. Scoring tasks require an approved authoritative fixture.
