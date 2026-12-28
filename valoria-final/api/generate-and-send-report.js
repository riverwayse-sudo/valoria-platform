import { checkRateLimit } from "./_rateLimit.js";
import { applyCors, handlePreflight } from "./_cors.js";
import { canonicalDesignationName } from "./_canonicalDesignation.js";


// Server-side report generation + email send for the sweep workflow.
// Public browser triggers are rate-limited; cron workers remain authenticated.
export const config = { runtime: "nodejs", maxDuration: 60 };

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const REQUEST_TIMEOUT_MS = 15000;
const PUBLIC_TRIGGER_LIMIT = 3;
const PUBLIC_TRIGGER_WINDOW_SECONDS = 60 * 60;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getRequestOrigin(req) {
  const getHeader = (name) => req?.headers?.get?.(name) || req?.headers?.[name.toLowerCase()] || "";
  const host = String(getHeader("host") || "").trim();
  const proto = String(getHeader("x-forwarded-proto") || "https").split(",")[0].trim() || "https";
  if (host) return `${proto}://${host}`;
  try { return new URL(process.env.VALU_ASSESSMENT_ORIGIN || "https://assessment.valoriainstitute.com").origin; }
  catch { return "https://assessment.valoriainstitute.com"; }
}

function isValidIdentityHash(value) {
  return typeof value === "string" && /^fp_[a-z0-9]{1,128}$/i.test(value);
}

function isValidReportToken(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function consumePublicTriggerRateLimit(reportToken) {
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/consume_rate_limit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    body: JSON.stringify({
      p_rate_key: `report-trigger:${reportToken}`,
      p_limit: PUBLIC_TRIGGER_LIMIT,
      p_window_seconds: PUBLIC_TRIGGER_WINDOW_SECONDS,
    }),
  });
  if (!res.ok) throw new Error("Report trigger rate limiter failed");
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] : rows;
}

async function fetchAssessment(reportToken, workerIdentityHash = null) {
  // Public requests must resolve by the opaque report token. Only a CRON-authenticated
  // worker may recover legacy records that predate report-token issuance.
  const lookup = workerIdentityHash
    ? { identity_hash: `eq.${workerIdentityHash}` }
    : { report_token: `eq.${reportToken}` };
  const params = new URLSearchParams({ ...lookup, select: "identity_hash,report_token,email,total_score,designation,cluster_scores,skill_scores,ai_report,report_email_sent_at,report_status,report_attempts", limit: "1" });
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/valu_assessments?${params}`, { headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` }, cache: "no-store" });
  if (!res.ok) throw new Error("Assessment lookup failed");
  const rows = await res.json();
  return rows?.[0] || null;
}

async function claimReport(identityHash, idempotencyKey) {
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/claim_report_generation`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    body: JSON.stringify({ p_identity_hash: identityHash, p_idempotency_key: idempotencyKey })
  });
  if (!res.ok) throw new Error("Report claim failed");
  const rows = await res.json();
  return rows?.[0] || null;
}

async function patchAssessment(identityHash, body) {
  const res = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/valu_assessments?identity_hash=eq.${encodeURIComponent(identityHash)}`, { method: "PATCH", headers: { "Content-Type": "application/json", apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, Prefer: "return=minimal" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("Failed to update report state");
}

async function saveAiReport(identityHash, report) { await patchAssessment(identityHash, { ai_report: report, report_status: "READY", report_failure_code: null }); }
async function markEmailPending(identityHash, releaseLock = false) {
  const patch = { report_status: "EMAIL_PENDING", report_failure_code: null };
  if (releaseLock) patch.report_locked_at = null;
  await patchAssessment(identityHash, patch);
}
async function markEmailSent(identityHash) { await patchAssessment(identityHash, { report_email_sent_at: new Date().toISOString(), report_status: "SENT", report_locked_at: null, report_failure_code: null }); }
async function markFailed(identityHash, failureCode) {
  try { await patchAssessment(identityHash, { report_status: "FAILED", report_locked_at: null, report_failure_code: failureCode }); }
  catch { console.error("[generate-and-send-report] failed to persist failure state"); }
}

function canonicalDesignation(score) {
  const points = Number(score);
  if (!Number.isFinite(points) || points < 0 || points > 100) return "Assessment Follow-up";
  return canonicalDesignationName(points) || "No merit designation";
}

function reportMatchesCanonicalAssessment(reportText, assessment) {
  if (typeof reportText !== "string" || !reportText.trim()) return false;
  const expectedScore = Number(assessment.total_score);
  const expectedTier = canonicalDesignation(expectedScore).toUpperCase();
  const header = reportText.match(/##\s*YOUR SCORE:\s*(\d{1,3})\s*points?\s*[—-]\s*([^\r\n]+)/i);
  if (!header || Number(header[1]) !== expectedScore) return false;
  if (header[2].trim().replace(/\*+/g, "").replace(/\s+/g, " ").toUpperCase() !== expectedTier) return false;
  const afterHeader = reportText.slice(header.index + header[0].length);
  const opening = afterHeader.split(/(?:^|\n)\s*(?:---+|##\s)/m)[0];
  const claims = Array.from(opening.matchAll(/\b(\d{1,3})\s*(?:points?|\/\s*100|out of 100)\b/gi));
  const indexClaims = Array.from(opening.matchAll(/\bVALU Index(?:\s+(?:score\s+)?(?:sits at|is|of))\s*(\d{1,3})\b/gi));
  return [...claims, ...indexClaims].every(match => Number(match[1]) === expectedScore);
}
async function generateAiReport({ valuIndex, designation, clusterScores, skillScores }) {
  const sortedSkills = Object.entries(skillScores || {}).filter(([s]) => s !== "Validity").sort(([,a],[,b]) => b - a);
  const topSkills = sortedSkills.slice(0, 3), bottomSkills = sortedSkills.slice(-3).reverse();
  const prompt = `You are writing a personalised professional development report for a professional who completed the VALU Index. Use only the de-identified score profile supplied below. Do not infer or invent a person's name, employer, location or other identifying details.
YOUR WRITING RULES:
1. Write like a trusted senior colleague who tells the truth.
2. Use plain, direct language.
3. NEVER use: journey, leverage (as verb), holistic, impactful, synergy, empower, transformative, game-changer, paradigm, unlock, actionable.
4. Be specific. Name the actual skill. Name the actual consequence.
5. Short sentences. Maximum 20 words per sentence for the most important points.
6. No padding. Every sentence must earn its place.
7. Do not praise them for completing the assessment.
8. Speak directly to them as "you."
9. The heading score and designation must exactly match the supplied canonical values.
10. In the opening interpretation, never state a different aggregate VALU Index score.
11. PRIME dimension scores are not the aggregate VALU Index score. Do not confuse them.
THEIR SCORE DATA:
VALU Index: ${valuIndex} points — ${designation}
SKILL SCORES: ${Object.entries(clusterScores || {}).map(([k,v]) => `${k}: ${v} points`).join(", ")}
TOP SKILLS: ${topSkills.map(([s,sc]) => `${s} (${sc} points)`).join(", ")}
BOTTOM SKILLS: ${bottomSkills.map(([s,sc]) => `${s} (${sc} points)`).join(", ")}
WRITE THE REPORT IN THESE EXACT SECTIONS:
---
## YOUR SCORE: ${valuIndex} points — ${designation.toUpperCase()}
## WHAT YOU ARE GOOD AT
## WHERE YOU ARE LOSING GROUND
## WHAT THIS COSTS YOU IN THE NEXT 12 MONTHS
## YOUR ONE ACTION FOR THIS WEEK
## THE PROGRAMME YOU NEED RIGHT NOW
## THE QUESTION TO SIT WITH
---
Start directly with ## YOUR SCORE. No introduction before it.`;
  const response = await fetchWithTimeout("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: "claude-sonnet-4-6", max_tokens: 2500, messages: [{ role: "user", content: prompt }] }) }, 35000);
  if (!response.ok) {
    console.error("[generate-and-send-report] AI provider returned HTTP", response.status);
    throw new Error("AI_PROVIDER_REJECTED");
  }
  const data = await response.json();
  return data.content?.[0]?.text || null;
}

async function sendReportEmail(email, identityHash, reportText, requestOrigin) {
  const origin = requestOrigin || "https://assessment.valoriainstitute.com";
  const res = await fetchWithTimeout(`${origin.replace(/\/+$/, "")}/api/send-email`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${CRON_SECRET}` }, body: JSON.stringify({ email, identity_hash: identityHash, reportText }) });
  if (!res.ok) throw new Error("send-email failed");
}

export default async function handler(req, res) {
  const originAllowed = applyCors(req, res);
  if (handlePreflight(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!originAllowed && req.headers.origin) return res.status(403).json({ ok: false, error: "Origin not allowed." });
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, error: "Service unavailable" });

  const isAuthorizedWorker = Boolean(
    CRON_SECRET && req.headers.authorization === `Bearer ${CRON_SECRET}`
  );
  const { report_token, identity_hash: requestedIdentityHash } = req.body || {};
  const workerIdentityOnly = isAuthorizedWorker
    && !isValidReportToken(report_token)
    && isValidIdentityHash(requestedIdentityHash);
  if (!isValidReportToken(report_token) && !workerIdentityOnly) {
    return res.status(400).json({ ok: false, error: "Valid report token is required" });
  }

  if (!isAuthorizedWorker) {
    const ipLimit = await checkRateLimit(req, { namespace: "report-trigger-ip", limit: 10, windowSeconds: 60 * 60 });
    if (!ipLimit.allowed) return ipLimit.response;
    try {
      const limit = await consumePublicTriggerRateLimit(report_token);
      if (!limit?.allowed) {
        if (limit?.retry_after_seconds) res.setHeader("Retry-After", String(limit.retry_after_seconds));
        return res.status(429).json({ ok: false, error: "Report request limit reached. Please try again later." });
      }
    } catch (err) {
      console.error("[generate-and-send-report] public trigger limiter failed:", err.message);
      return res.status(503).json({ ok: false, error: "Report service temporarily unavailable." });
    }
  }

  let identity_hash = null;
  const requestedIdempotencyKey = req.headers["idempotency-key"];

  try {
    const assessment = await fetchAssessment(report_token, workerIdentityOnly ? requestedIdentityHash : null);
    if (!assessment) return res.status(404).json({ ok: false, error: "Assessment not found" });
    identity_hash = assessment.identity_hash;
    if (!isValidIdentityHash(identity_hash)) throw new Error("Stored assessment identity reference is invalid");
    const idempotencyKey = typeof requestedIdempotencyKey === "string" && /^[A-Za-z0-9._:-]{16,128}$/.test(requestedIdempotencyKey)
      ? requestedIdempotencyKey
      : `report-${identity_hash}`;
    if (assessment.report_email_sent_at || assessment.report_status === "SENT") return res.status(200).json({ ok: true, alreadySent: true });
    // Reports can be generated without an email so legacy/orphan assessments do not remain stuck.\n    // Delivery is deferred until a verified email identity is reconciled.

    const claim = await claimReport(identity_hash, idempotencyKey);
    if (!claim?.claimed) {
      if (claim?.status === "SENT") return res.status(200).json({ ok: true, alreadySent: true });
      return res.status(202).json({ ok: true, status: claim?.status || "IN_PROGRESS" });
    }

    let reportText = assessment.ai_report;
    if (!reportMatchesCanonicalAssessment(reportText, assessment)) {
      reportText = await generateAiReport({ valuIndex: assessment.total_score, designation: canonicalDesignation(assessment.total_score), clusterScores: assessment.cluster_scores, skillScores: assessment.skill_scores });
      if (!reportMatchesCanonicalAssessment(reportText, assessment)) {
        throw new Error("Generated report conflicts with canonical VALU score or designation");
      }
      await saveAiReport(identity_hash, reportText);
    }

    if (typeof assessment.email !== "string" || !assessment.email.trim()) {
      // Keep the canonical report available for identity reconciliation; do not
      // turn a valid report into a failed generation just because email is absent.
      await markEmailPending(identity_hash, true);
      return res.status(200).json({ ok: true, reportReady: true, emailPending: true });
    }
    // Keep the report claim lock through the provider send. markEmailSent or
    // markFailed releases it after the outcome is known.
    await markEmailPending(identity_hash);
    await sendReportEmail(assessment.email.trim(), identity_hash, reportText, getRequestOrigin(req));
    await markEmailSent(identity_hash);
    return res.status(200).json({ ok: true, sent: true });
  } catch (err) {
    const message = String(err?.message || "");
    const failureCode = err?.name === "AbortError" ? "REQUEST_TIMEOUT"
      : message === "AI_PROVIDER_REJECTED" ? "AI_PROVIDER_REJECTED"
      : message.includes("Generated report conflicts") ? "REPORT_VALIDATION_FAILED"
      : message.includes("send-email failed") ? "EMAIL_DELIVERY_FAILED"
      : message.includes("Report claim failed") ? "REPORT_CLAIM_FAILED"
      : message.includes("Assessment lookup failed") ? "ASSESSMENT_LOOKUP_FAILED"
      : "REPORT_GENERATION_FAILED";
    console.error("[generate-and-send-report] failed:", failureCode, message);
    if (identity_hash) await markFailed(identity_hash, failureCode);
    return res.status(500).json({ ok: false, error: "Report generation failed", code: failureCode });
  }
}
