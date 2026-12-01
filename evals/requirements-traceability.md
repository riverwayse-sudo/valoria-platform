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

Planned gaps are not considered passing. Golden scoring coverage cannot be closed until the product owner approves authoritative input/output fixtures.
