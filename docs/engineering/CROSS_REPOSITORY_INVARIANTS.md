# Valoria Cross-Repository Invariants

**VALORIA_GOVERNANCE_VERSION: 1.0.0**  
**Status:** Shared protected contract  
**Owners:** `valoria-site` and `valoria-platform`

This file is the byte-identical contract checked between the two repositories. Repository-specific governance documents remain authoritative within their respective boundaries and are not required to be identical.

## Assessment and identity
- The 9-question Taster and the separate 58-question full assessment are distinct. Taster responses never count toward, replace, or get subtracted from full-assessment responses.
- The full assessment consists of 54 scored questions plus 4 validity anchors.
- Taster and full-assessment progress, answers and completion states remain independent.
- Full-assessment progress must persist and resume without loss.
- Account identity, assessment ownership and confirmation handoffs must be verified server-side and remain idempotent.

## VALU and marketplace
- VALU results are expressed in authoritative PRIME points, not percentages.
- PRIME remains five clusters and 17 canonical skills.
- One account has one canonical professional profile, with multiple capabilities represented on that profile.
- Assessment completion, eligibility, consent and public listing are distinct states.
- Taster completion must not be represented as full-assessment completion or certification.
- Public visibility requires explicit participant-entered consent. Never fabricate profiles, scores, credentials, testimonials or marketplace supply.

## Security and release
- Automated tests use synthetic identities and data. Never use production participant records as test fixtures.
- Cross-account access must be denied. Private assessment answers, credentials and personal data must not leak through public payloads or logs.
- Cloudflare is the approved Valoria production deployment target. Vercel is not an approved production target for Valoria.
- A passing build alone is not production acceptance. Required tests, isolated staging verification, reviewed release evidence and production smoke checks must pass before promotion.
- Production data, schema and account changes require explicit authorization and a reviewed migration or operational plan.
