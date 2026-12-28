export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET = process.env.CRON_SECRET;
const REQUEST_TIMEOUT_MS = 15000;

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function headers() {
  return { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` };
}

async function patchReport(identityHash, patch) {
  const response = await fetchWithTimeout(
    `${SUPABASE_URL}/rest/v1/valu_assessments?identity_hash=eq.${encodeURIComponent(identityHash)}&select=id`,
    {
      method: "PATCH",
      headers: { ...headers(), "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(patch),
    },
  );
  if (!response.ok) return false;
  const rows = await response.json().catch(() => null);
  // A successful HTTP status is not enough: exactly one canonical assessment
  // must acknowledge the state transition before report delivery is complete.
  return Array.isArray(rows) && rows.length === 1 && Boolean(rows[0]?.id);
}

async function claimReport(identityHash) {
  const response = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/claim_report_generation`, {
    method: "POST",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify({
      p_identity_hash: identityHash,
      p_idempotency_key: `report-${identityHash}`,
    }),
  });
  if (!response.ok) throw new Error("Report claim failed");
  const rows = await response.json();
  return rows?.[0] || null;
}

async function releaseAsFailed(identityHash, code) {
  try {
    const updated = await patchReport(identityHash, {
      report_status: "FAILED",
      report_locked_at: null,
      report_failure_code: code,
    });
    if (!updated) console.error("[finalize-report] failed to persist email failure state");
  } catch {
    console.error("[finalize-report] failed to release report claim after email failure");
  }
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET || req.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: "Server configuration error" }, 503);

  let payload;
  try { payload = await req.json(); } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  const { identity_hash } = payload;
  if (!identity_hash || typeof identity_hash !== "string" || !/^fp_[a-z0-9]{1,128}$/i.test(identity_hash)) {
    return json({ error: "Invalid identity_hash." }, 400);
  }

  const params = new URLSearchParams({
    identity_hash: `eq.${identity_hash}`,
    select: "email,ai_report,report_email_sent_at,report_status",
    limit: "1",
  });

  let row;
  try {
    const lookup = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/valu_assessments?${params}`, {
      headers: headers(),
      cache: "no-store",
    });
    if (!lookup.ok) return json({ error: "Assessment lookup failed." }, 502);
    const rows = await lookup.json();
    row = rows?.[0];
  } catch {
    return json({ error: "Assessment lookup failed." }, 502);
  }

  if (!row) return json({ error: "No assessment found." }, 404);
  if (row.report_email_sent_at || row.report_status === "SENT") return json({ ok: true, already_sent: true });
  if (!row.email) return json({ ok: true, skipped: "no_email_yet" });
  if (!row.ai_report) return json({ ok: true, skipped: "no_report_yet" });

  let claim;
  try {
    claim = await claimReport(identity_hash);
  } catch {
    return json({ error: "Report delivery claim failed." }, 502);
  }

  if (!claim?.claimed) {
    if (claim?.status === "SENT") return json({ ok: true, already_sent: true });
    return json({ ok: true, status: claim?.status || "IN_PROGRESS" }, 202);
  }

  let sendResponse;
  try {
    sendResponse = await fetchWithTimeout(`${new URL(req.url).origin}/api/send-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CRON_SECRET}` },
      body: JSON.stringify({ email: row.email, identity_hash, reportText: row.ai_report }),
    });
  } catch {
    await releaseAsFailed(identity_hash, "EMAIL_DELIVERY_FAILED");
    return json({ error: "send-email failed." }, 502);
  }

  if (!sendResponse.ok) {
    await releaseAsFailed(identity_hash, "EMAIL_DELIVERY_FAILED");
    return json({ error: "send-email failed." }, 502);
  }

  // Keep the claim lock until this state transition is persisted. If this
  // update fails, the lock expires naturally and Resend's idempotency key
  // prevents a second provider-side send on retry.
  try {
    const updated = await patchReport(identity_hash, {
      report_email_sent_at: new Date().toISOString(),
      report_status: "SENT",
      report_locked_at: null,
      report_failure_code: null,
    });
    if (!updated) return json({ error: "Failed to mark report sent." }, 502);
  } catch {
    return json({ error: "Failed to mark report sent." }, 502);
  }

  return json({ ok: true, sent: true });
}
