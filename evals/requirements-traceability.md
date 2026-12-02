# Platform requirement traceability

| Requirement | Existing / planned evaluation | Evidence |
|---|---|---|
| FR-001 signup/confirmation | Existing staging route/confirmation checks; extend authenticated end-to-end assertion | Staging report |
| FR-002 existing-account routing | Planned scenario matrix | Scenario run report |
| FR-003 Taster/full separation | Existing assessment progress comments/contracts; add state-isolation assertions | Jest + API tests |
| FR-004 full-assessment resume | Existing assessment-progress implementation; add reload/sign-in recovery eval | Jest + staging E2E |
| FR-005 idempotency | Existing staging Taster retry audit | Retry report |
| FR-006 invalid handoffs | Planned expired/replay/mismatch cases | API test report |
| FR-007 exact PRIME scoring | Golden fixture suite pending approved expected values | Versioned fixture + test report |
| FR-008 no percentage score | Existing governance checks; add report/API assertions | Jest output |
| FR-009 eligibility/listing distinction | Planned boundary fixtures | API + marketplace test report |
| FR-010 canonical profile/capabilities | Planned identity projection assertions | API + marketplace test report |
| FR-011 authorization/privacy | Existing API ownership checks; expand cross-account regression coverage | API security tests |
| FR-012 synthetic staging only | Existing staging environment workflows; add test-data guard | Workflow logs |
| FR-013 traceable evidence | Existing GitHub Actions artifacts; standardize scenario IDs and commit metadata | Workflow artifacts |

## Executable scenario IDs

| Scenario ID | Requirement | Evaluation | Current status |
|---|---|---|---|
| PLATFORM-AUTH-001 | FR-001, FR-002 | `10_create_account_existing_email.test.js` | Executable |
| PLATFORM-TASTER-002 | FR-003 | `05_taster_separation.test.js` | Executable |
| PLATFORM-TASTER-003 | FR-003, FR-005 | `13_nine_question_taster_submission_contract.test.js` | Executable |
| PLATFORM-RESUME-004 | FR-004, FR-006 | `48_submit_assessment_recovery.test.js` | Executable |
| PLATFORM-SCORING-005 | FR-007, FR-008 | `01_scoring_engine.test.js` | Executable; approved golden fixtures still required for full acceptance |
| PLATFORM-MARKETPLACE-006 | FR-009, FR-010 | `07_marketplace_lifecycle.test.js` | Executable |
| PLATFORM-SECURITY-007 | FR-011, FR-012 | `05_api_security_contract.test.js` | Executable |
| PLATFORM-WORKER-008 | FR-001, FR-011, FR-013 | `worker-tests/cloudflare-worker.node.mjs` | Executable |

A scenario is passed only when its test process exits successfully. Golden scoring remains blocked until authoritative expected point/tier fixtures are approved.

Planned gaps are not considered passing. Golden scoring coverage cannot be closed until the product owner approves authoritative input/output fixtures.
