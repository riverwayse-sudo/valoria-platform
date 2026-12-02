# Repository agent instructions — Valoria platform

Before modifying application code:
1. Read `.specify/memory/constitution.md`.
2. Read the active feature specification, plan, tasks and evaluation matrix under `specs/` and `evals/`.
3. If a task has no specification, create one before implementation. Record current behaviour, acceptance criteria and non-goals.
4. Follow the Spec Kit sequence: Specify → Clarify → Plan → Tasks → Analyze → Implement → Converge. Use the repository-managed Codex skills `$speckit-constitution`, `$speckit-specify`, `$speckit-clarify`, `$speckit-plan`, `$speckit-tasks`, `$speckit-analyze` and `$speckit-implement` when available. For other agents, follow the same workflow using `.specify/templates/` and the active artefacts in `specs/`. Do not claim the upstream `specify` CLI is installed unless `specify --version` and `specify check` pass.
5. Update scenario status and traceability only after executable tests and evidence exist.

## Platform-specific invariants
- Application root is `valoria-final/`.
- Preserve signup → Taster → email confirmation → authenticated dashboard → separate full assessment → official VALU Index.
- Keep the 9-question Taster separate from the 58-question full assessment.
- Preserve full-assessment progress and secure resume.
- VALU scoring is authoritative PRIME points; never invent expected points or percentage scores.
- Keep eligibility separate from public listing and one canonical professional identity per account.
- Use synthetic identities only. No production accounts, real emails, secrets or live user answers in evaluations.
- Cloudflare is the approved Valoria production runtime; do not route Valoria production through Vercel.

## Required checks
From `valoria-final/`, run:
```bash
npm ci
npm test -- --runInBand
node --test ./worker-tests/cloudflare-worker.node.mjs
npm run build
npx --yes wrangler@4.156.0 deploy --dry-run --config wrangler.jsonc --outdir .wrangler-dry-run
```
For lifecycle changes, also run the applicable isolated Cloudflare staging E2E and browser evaluations. Never promote production as part of a test run.
