# Implementation Plan: [FEATURE NAME]

**Spec:** [spec path]  
**Status:** Draft | Reviewed | Approved

## Technical context
- Application root: `valoria-final/`
- Worker/API and Supabase boundaries:
- Existing contracts to preserve:
- Cloudflare runtime and environment:

## Constitution check
Show compliance with every relevant platform invariant. Resolve conflicts before coding.

## Architecture
Describe the smallest change, affected API/UI modules, persistence and ownership checks.

## Data and migration plan
State no schema/data change or provide reviewed reversible migration steps. Never use production records as fixtures.

## Evaluation plan
Map each acceptance criterion to unit, API contract, Worker, staging E2E, browser or security checks. Include negative and retry cases.

## Deployment and rollback
Use isolated Cloudflare staging first. Production promotion is separate and reviewed. Define smoke checks and rollback.

## Risks and unresolved decisions
Record explicitly. Do not infer scoring policy.
