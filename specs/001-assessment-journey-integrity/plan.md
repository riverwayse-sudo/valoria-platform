# Implementation plan: Account and assessment journey integrity

## Context
The application source and package manifest live in `valoria-final/`. Repository-level GitHub Actions workflows validate the Cloudflare Worker, deploy eligible PR branches to isolated staging, exercise Taster save/resume/retry and audit the assessment interface.

## Approach
1. Reuse the current Jest suite, Worker contract test, Taster E2E scripts and Playwright browser audit.
2. Add a stable scenario ID to each critical lifecycle test and map it to the requirements in this spec.
3. Establish a synthetic golden scoring fixture format with version, input answers, expected PRIME points and merit tier. Do not invent expected values; load only after authoritative product-owner sign-off.
4. Add positive, negative, retry, recovery and cross-account authorization cases around the existing API contracts.
5. Run lifecycle evaluations only against isolated Cloudflare staging with synthetic fixtures and safe credentials.
6. Preserve the production promotion workflow as a separate approval boundary.

## Architecture
- No schema changes or runtime dependency additions are part of the adoption baseline.
- Tests remain in the existing Jest and Node test locations under `valoria-final/`.
- Existing Worker/API adapters and Cloudflare staging environment remain authoritative.
- Production data and real email delivery are excluded from evals.

## Risks and mitigations
- **Unverified score expectations:** treat missing approved golden values as a blocking coverage gap; never infer thresholds.
- **External auth/email dependency:** use isolated staging credentials and test-only mail sinks; fail closed when absent.
- **State contamination:** use deterministic synthetic IDs and cleanup/expiry policies.
- **Authorization leaks:** test both allowed owner access and denied cross-account access.

## Rollback
The adoption introduces documentation and evaluation definitions only. Future test additions can be reverted independently without changing runtime behaviour or data.
