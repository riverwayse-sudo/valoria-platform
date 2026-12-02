# Platform evaluation suite

Application root: `valoria-final/`

This evaluation suite formalizes and connects the checks already present in the repository. It does not replace the current Jest, Worker, staging E2E or Playwright audits.

## Deterministic scenario evaluations

Run `npm run evals:run` from `valoria-final/` to execute the traceable account, Taster separation, resume, scoring, marketplace, security and Worker contract scenarios individually. The runner writes `valoria-final/artifacts/evals/platform-evals.json`; CI uploads it. The runner does not use production identities or write production data.

## Full deterministic local/CI gates

From `valoria-final/`:

```bash
npm ci
npm test -- --runInBand
node --test ./worker-tests/cloudflare-worker.node.mjs
npm run build
npx --yes wrangler@4.156.0 deploy --dry-run --config wrangler.jsonc --outdir .wrangler-dry-run
```

## Existing isolated-staging evaluations
Repository-level workflows:
- `.github/workflows/cloudflare-assessment-staging-pr-deploy.yml` — isolated Cloudflare staging deployment, unit tests, Worker contract, Taster save/resume/completion/retry E2E, CORS/runtime probes and assessment design browser audit.
- `.github/workflows/cloudflare-assessment-worker.yml` — deterministic Worker contract, Vite build and Worker dry-run bundle.
- `.github/workflows/cloudflare-assessment-production-deploy.yml` — production release workflow; never use it as an evaluation target.

## Required eval categories
- Identity: new signup, existing account, unconfirmed account, confirmation replay/expiry and secure session.
- Journey routing: determine the correct next step for every supported account state.
- State continuity: Taster/full-assessment isolation, persistence, resume and ownership.
- Idempotency: repeated save, completion, submission and retry.
- Scoring: approved golden input/output fixtures for each PRIME dimension, total points and merit tier.
- Marketplace: canonical identity, capability projections, eligibility/listing distinction and no fabricated profiles.
- Authorization/privacy: cross-account access denied; no secrets/private data in browser payloads or logs.

## Golden fixture policy
Store only synthetic inputs. Expected PRIME points and tier boundaries must be copied from an approved authoritative scoring contract or explicitly approved by the product owner. Never reverse-engineer or guess expected scores from production records. Include the scoring version in each fixture.

## Evidence
Each run should preserve commit SHA, workflow run, staging environment, scenario ID, expected/actual result and safe diagnostic output. Do not log passwords, confirmation tokens, access tokens, emails or raw personal assessment answers.

## Release interpretation
A passing unit suite does not prove the whole participant journey. Journey, recovery, authorization and scoring evaluations must be green before promoting a change that affects those domains. Production deployment remains a separate controlled action.
