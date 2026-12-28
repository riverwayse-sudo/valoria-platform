import { canonicalDesignationName } from "./_canonicalDesignation.js";

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET = process.env.CRON_SECRET;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function getCanonicalDesignation(score) {
  const points = Number(score);
  if (!Number.isFinite(points) || points < 0 || points > 100) return "Assessment Follow-up";
  return canonicalDesignationName(points) || "No merit designation";
}

async function getStoredAssessment(identityHash) {
  if (!identityHash || !SUPABASE_URL || !SERVICE_ROLE_KEY) return null;
  try {
    const params = new URLSearchParams({ identity_hash: `eq.${identityHash}`, select: "total_score,designation,name,role,email,report_token,report_email_sent_at,report_status", limit: "1" });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/valu_assessments?${params}`, {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows?.[0] || null;
  } catch { return null; }
}

export default async function handler(req) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET || req.headers.get("authorization") !== `Bearer ${CRON_SECRET}`) {
    return json({ error: "Unauthorized" }, 401);
  }

  let payload;
  try { payload = await req.json(); } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  const { email, reportText, identity_hash } = payload;
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email || !emailRe.test(email)) return json({ error: "A valid email is required" }, 400);

  const stored = await getStoredAssessment(identity_hash);
  if (!stored) return json({ error: "No completed assessment found for this request." }, 403);
  if (stored.report_email_sent_at || stored.report_status === 'SENT') return json({ success: true, already_sent: true });
  // Staging acceptance branch: verify canonical recipient enforcement in isolation.
// The cron credential authorizes this internal route, but it must not be
  // possible to redirect a participant report to a caller-supplied address.
  const canonicalEmail = String(stored.email || "").trim().toLowerCase();
  const requestedEmail = String(email || "").trim().toLowerCase();
  if (!canonicalEmail || requestedEmail !== canonicalEmail) {
    return json({ error: "Report recipient does not match the assessment record." }, 403);
  }
  if (typeof stored.report_token !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored.report_token)) return json({ error: "A report delivery reference is unavailable." }, 409);
  if (!process.env.RESEND_API_KEY) return json({ error: "Email service is unavailable." }, 503);
  const designation = getCanonicalDesignation(stored.total_score);
  const idempotencyKey = `valoria-report-${stored.report_token}`;

  const rawReport = reportText && reportText.trim()
    ? reportText
    : `Your VALU Index is ${stored.total_score} points — ${designation}. Your full AI report will follow shortly.`;

  const reportHtml = rawReport.split("\n").map(line => {
    if (line.startsWith("## ")) return `<h2 style="font-size:18px;color:#C9A84C;margin:24px 0 8px;font-family:Georgia,serif;">${escapeHtml(line.slice(3))}</h2>`;
    if (line.startsWith("# ")) return `<h1 style="font-size:24px;color:#F7F4EE;margin:0 0 16px;font-family:Georgia,serif;">${escapeHtml(line.slice(2))}</h1>`;
    if (!line.trim()) return "<br/>";
    return `<p style="font-size:14px;line-height:1.8;color:rgba(247,244,238,0.8);margin:0 0 8px;">${escapeHtml(line)}</p>`;
  }).join("");

  const html = `
    <!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
    <body style="margin:0;padding:0;background:#1A1A2E;font-family:Georgia,serif;color:#F7F4EE;"><div style="max-width:600px;margin:0 auto;padding:48px 32px;">
      <div style="text-align:center;margin-bottom:40px;"><img src="https://valoriainstitute.com/valoria-original.png?v=20260922-4" alt="Valoria Institute" style="height:40px;"></div>
      <h1 style="font-size:28px;font-weight:300;color:#F7F4EE;margin-bottom:8px;">Welcome, ${escapeHtml(stored.name)}.</h1>
      <p style="font-size:15px;color:rgba(247,244,238,0.5);margin-bottom:32px;">Your VALU Index is complete. Here is your full AI report.</p>
      <div style="background:rgba(201,168,76,0.08);border:1px solid rgba(201,168,76,0.2);border-radius:8px;padding:24px;margin-bottom:32px;text-align:center;"><div style="font-size:52px;font-weight:700;color:#C9A84C;line-height:1;">${escapeHtml(stored.total_score)}</div><div style="font-size:11px;color:rgba(247,244,238,0.4);letter-spacing:0.12em;margin-top:6px;">VALU INDEX · POINTS</div><div style="font-size:15px;color:#F7F4EE;margin-top:8px;font-weight:600;">${escapeHtml(designation)}</div><div style="font-size:12px;color:rgba(247,244,238,0.3);margin-top:4px;">${escapeHtml(stored.role)}</div></div>
      <div style="background:#1A1A2E;border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:28px;margin-bottom:32px;">${reportHtml}</div>
      <div style="text-align:center;margin-bottom:40px;"><a href="https://valoriainstitute.com/dashboard" style="display:inline-block;padding:16px 36px;background:#C9A84C;color:#1A1A2E;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:0.16em;border-radius:9999px;">RETURN TO YOUR DASHBOARD &rarr;</a></div>
      <p style="font-size:11px;color:rgba(247,244,238,0.2);text-align:center;border-top:1px solid rgba(255,255,255,0.06);padding-top:24px;">Valoria Institute &middot; Africa's Professional Capability Index<br>Questions? info@valoriainstitute.com</p>
    </div></body></html>`;

  const resendRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ from: "Valoria Institute <hello@valoriainstitute.com>", to: email, subject: `Your VALU Index Report — ${stored.total_score} points · ${designation}`, html, tags: [{ name: "valoria_email_type", value: "full_valu_report" }, { name: "report_token", value: stored.report_token }, { name: "identity_hash", value: identity_hash }] }),
  });

  if (!resendRes.ok) return new Response(JSON.stringify({ error: "Email delivery failed." }), { status: 502 });
  const resendData = await resendRes.json().catch(() => ({}));
  return new Response(JSON.stringify({ success: true, email_id: resendData.id || null, idempotency_key: idempotencyKey }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
