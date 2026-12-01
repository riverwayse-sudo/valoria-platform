# Specification: Account and assessment journey integrity

Status: Adopted baseline / evaluation specification  
Date: 2026-12-01  
Application root: `valoria-final/`

## Problem
Valoria's platform coordinates authentication, email confirmation, a directional Taster, a separate authoritative full assessment, scoring and marketplace eligibility. A locally successful API or frontend build does not prove that a person can complete and resume the complete journey without identity, state or scoring corruption.

## User stories
- As a new participant, I can create an account, complete the Taster, confirm my email and continue in an authenticated session.
- As an existing participant with an incomplete journey, I can sign in and be routed to the correct next step without creating a duplicate account or assessment.
- As a participant interrupted during the full assessment, I can resume from securely saved answers.
- As a participant, I receive an official VALU Index and merit tier derived only from authoritative PRIME points.
- As a marketplace operator, I can distinguish assessment completion, eligibility and public listing without duplicate or fabricated profiles.

## Functional requirements
- FR-001: Signup and email confirmation preserve the approved account-first journey and secure session handoff.
- FR-002: Existing accounts with incomplete Taster or assessment state resume the correct step after sign-in.
- FR-003: Taster state is stored independently from full-assessment progress and answers.
- FR-004: Full-assessment progress survives reload, sign-out/sign-in and interrupted sessions, subject to valid account ownership.
- FR-005: Duplicate requests and retries are idempotent and do not create duplicate submissions, profiles or records.
- FR-006: Expired, replayed, malformed or mismatched confirmation/handoff tokens fail closed with recoverable user guidance.
- FR-007: Scoring is deterministic and versioned; approved golden fixtures assert exact PRIME points and merit tier.
- FR-008: User-facing scores use points and approved tier labels; percentage representations are prohibited.
- FR-009: Marketplace eligibility, account/profile existence and public listing are independently represented and evaluated.
- FR-010: One canonical professional identity can expose multiple capability paths without duplicating the account/profile.
- FR-011: Unauthorized users cannot read or mutate another participant's assessment, progress, report or profile-private data.
- FR-012: Staging evaluations use synthetic identities and never send live transactional email or mutate production data.
- FR-013: Every critical journey evaluation records commit, environment, outcome and diagnostic evidence.

## Required scenario matrix
1. Fresh account → confirmation → authenticated session → Taster.
2. Existing unconfirmed account → safe resend/recovery → confirmation → correct next step.
3. Existing account with completed Taster → sign-in → full-assessment entry.
4. Interrupted full assessment → sign-in → exact saved progress restored.
5. Duplicate Taster completion and duplicate full submission → one canonical result.
6. Expired or mismatched handoff → fail closed; no account/profile cross-link.
7. Golden scoring fixtures → exact PRIME points and merit tier.
8. Eligibility boundary cases → eligibility does not silently imply public listing.
9. Canonical profile with multiple capabilities → one identity, correct capability projections.
10. Cross-account access attempt → denied without data disclosure.

## Non-goals
- No change to the approved journey, question wording, instrument size, scoring algorithm, merit-tier thresholds or eligibility rules.
- No production data cleanup or account reconciliation in this adoption.
- No migration or schema change.
- No real-user email delivery or account creation during evals.

## Acceptance
The feature is reviewable only when all applicable positive, negative, recovery, idempotency, scoring and authorization evaluations pass in CI and isolated Cloudflare staging. Golden scoring fixtures require product-owner approval before being treated as authoritative. Any unverified scoring threshold remains a documented blocker, not a guessed expected value.
