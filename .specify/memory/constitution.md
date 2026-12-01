# Valoria Institute Platform Constitution

Version: 1.0.0  
Ratified: 2026-12-01  
Scope: `riverwayse-sudo/valoria-platform` (application root: `valoria-final/`)

## Mission
Protect the correctness, continuity, privacy and auditability of Valoria account, assessment, scoring and marketplace lifecycles.

## Non-negotiable principles

1. **Preserve the approved journey.** Signup → Taster → email confirmation → authenticated dashboard → separate full assessment → official VALU Index and merit tier. A change to this sequence requires an explicit product specification and approval.
2. **Keep assessment instruments separate.** The directional 9-question Taster is distinct from the authoritative 58-question full assessment. Taster answers never count as full-assessment answers and must not be subtracted from or merged into the full instrument.
3. **Preserve assessment continuity.** Full-assessment answers and progress persist securely; interrupted users can resume without losing saved work. Taster progress is stored separately.
4. **Protect scoring integrity.** VALU Index uses authoritative PRIME points and approved merit-tier rules. Do not convert points to percentages or invent score values. Scoring changes require versioned golden fixtures approved against the authoritative scoring contract.
5. **Separate eligibility from listing.** Marketplace eligibility rules are not the same as profile listing state. One account maps to one canonical professional profile with capability paths; never create duplicate identities or fabricated profiles.
6. **Never infer authorization from user-editable metadata.** Enforce ownership and privilege at the server/API boundary. Never expose service-role credentials or private records.
7. **Use synthetic test identities.** Evals must not create, modify or email real user accounts. External side effects require isolated staging credentials and explicit safe fixtures.
8. **Idempotency and recovery are mandatory.** Retry, duplicate submission, interrupted confirmation and replay paths must be safe and auditable.
9. **Minimal, reversible implementation.** Keep changes bounded, avoid unrelated migrations/refactors and provide rollback steps.
10. **Evidence before release.** Tests, worker contract checks, build/bundle, staging browser journey checks and post-deploy smoke checks are required according to risk. A green build alone is not release readiness.
11. **Traceability.** Map every critical requirement to one or more executable evaluations, with expected result and evidence location.

## Architecture and release constraints
- Application source and package manifest are under `valoria-final/`; repository-level Cloudflare workflows live under `.github/workflows/`.
- The assessment runtime is deployed through approved Cloudflare Workers workflows. Do not route Valoria production deployments through Vercel.
- Preserve the existing Cloudflare worker/API adapters, staging environment isolation and production promotion boundary.
- Use the existing Jest suite, Node worker contract tests, staging end-to-end scripts and Playwright browser audit as the evaluation foundation.
- Never put real secrets, tokens, user emails or production account identifiers into fixtures, snapshots or logs.

## Required change workflow
1. Specify the user outcome, current state, constraints and explicit non-goals.
2. Clarify product and data-lifecycle ambiguity before implementation.
3. Plan the smallest safe change and identify affected APIs, tables, jobs and routes.
4. Define positive, negative, recovery, authorization and regression evaluations before coding.
5. Implement with versioned fixtures and deterministic tests.
6. Run targeted tests, full Jest tests, Worker contract tests and build/bundle checks.
7. Validate the isolated Cloudflare staging journey with synthetic fixtures.
8. Review evidence, data integrity and rollback before any production promotion.

## Quality gates
From `valoria-final/`:
- `npm ci`
- `npm test -- --runInBand`
- `node --test ./worker-tests/cloudflare-worker.node.mjs`
- `npm run build`
- `npx --yes wrangler@4.156.0 deploy --dry-run --config wrangler.jsonc --outdir .wrangler-dry-run`
- Staging Taster recovery/retry and assessment design browser audits for affected flows.

## Governance
A change violating an invariant must be revised or rejected. Amend this constitution only through a reviewed pull request with a reason, impact assessment, migration plan and updated evaluations.
