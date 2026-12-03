import { verifyValuHandoffTokenEdge } from "../lib/valu-handoff-token-edge.js";
import { QUESTIONS } from "../src/questions.js";
import { withEdgeCors } from "./_cors.js";

export const config = { runtime: "edge" };

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;

function getDashboardUrl() {
  const configured = String(process.env.VALU_SITE_ORIGIN || '').trim()
  const origin = configured || (process.env.VERCEL_ENV === 'production' ? 'https://valoriainstitute.com' : '')
  if (!origin) return null
  try {
    const url = new URL(origin)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    if (process.env.VERCEL_ENV === 'preview' && ['valoriainstitute.com', 'www.valoriainstitute.com'].includes(url.hostname)) return null
    return new URL('/login?returnTo=%2Fdashboard', url.origin).toString()
  } catch {
    return null
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function headers() {
  return {
    apikey: SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };
}

function norm(value) { return String(value || '').trim().toLowerCase().replace(/\s+/g, ' '); }

function validEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

async function supabase(path, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: { ...headers(), ...(options.headers || {}) },
    cache: "no-store",
  });
}

async function resolveTasterIdentity(tasterId) {
  if (!tasterId) return { error: "A completed snapshot reference is required." };
  const params = new URLSearchParams({ id: `eq.${tasterId}`, select: "id,user_id,name,role,completed_at", limit: "1" });
  const tasterRes = await supabase(`taster_sessions?${params}`);
  if (!tasterRes.ok) return { error: "Could not verify the VALU Index Taster." };
  const taster = (await tasterRes.json())?.[0];
  if (!taster) return { error: "VALU Index Taster record not found." };
  if (!taster.completed_at) return { error: "Complete the VALU Index Taster before saving full VALU Index progress." };
  if (!taster.user_id) return { error: "Link the VALU Index Taster to a confirmed Valoria account before saving full VALU Index progress." };
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${taster.user_id}`, { headers: headers(), cache: "no-store" });
  if (!userRes.ok) return { error: "Could not verify the Valoria account." };
  const user = await userRes.json();
  if (!user.email_confirmed_at) return { error: "Confirm your Valoria account email before saving full-assessment progress." };
  return { user_id: taster.user_id, email: user.email || null, taster };
}

async function getProgressBySession(sessionId) {
  const params = new URLSearchParams({
    session_id: `eq.${sessionId}`,
    select: "id,session_id,resume_token,taster_id,user_id,identity_hash,name,role,experience,email,current_question,total_questions,answers,timings,session_seed,status,last_activity_at,completed_at,abandoned_at",
    limit: "1",
  });
  const res = await supabase(`valu_assessment_progress?${params}`);
  if (!res.ok) throw new Error("Could not retrieve assessment progress.");
  return (await res.json())?.[0] || null;
}

async function getProgressByResumeToken(token) {
  const params = new URLSearchParams({
    resume_token: `eq.${token}`,
    select: "id,session_id,resume_token,name,role,experience,email,current_question,total_questions,answers,timings,session_seed,status,last_activity_at",
    limit: "1",
  });
  const res = await supabase(`valu_assessment_progress?${params}`);
  if (!res.ok) throw new Error("Could not retrieve assessment progress.");
  return (await res.json())?.[0] || null;
}

async function getProgressByTasterId(tasterId) {
  // Find legacy progress by its verified snapshot first. Older sessions may
  // predate account linking and therefore have user_id = null.
  const params = new URLSearchParams({
    taster_id: `eq.${tasterId}`,
    status: "in.(in_progress,abandoned)",
    select: "id,session_id,resume_token,taster_id,user_id,identity_hash,name,role,experience,email,current_question,total_questions,answers,timings,session_seed,status,last_activity_at",
    order: "last_activity_at.desc",
    limit: "1",
  });
  const res = await supabase(`valu_assessment_progress?${params}`);
  if (!res.ok) throw new Error("Could not retrieve the saved VALU Index.");
  return (await res.json())?.[0] || null;
}

async function sendReminder(row, reminderNumber) {
  if (!RESEND_API_KEY || !validEmail(row.email)) return { sent: false, reason: "email unavailable" };

  const dashboardUrl = getDashboardUrl();
  if (!dashboardUrl) return false;
  const subject = reminderNumber === 1
    ? "Your VALU Index is waiting for you"
    : "Continue your VALU Index";

  const html = `<!doctype html><html><body style="margin:0;background:#1A1A2E;color:#F7F4EE;font-family:Arial,sans-serif">
  <div style="max-width:620px;margin:0 auto;padding:48px 28px">
    <div style="font-size:11px;letter-spacing:.18em;color:#C9A84C;font-weight:700">VALORIA INSTITUTE · VALU</div>
    <h1 style="font-weight:400;font-size:34px;line-height:1.15;margin:26px 0 16px">You can continue where you stopped.</h1>
    <p style="color:rgba(247,244,238,.7);font-size:15px;line-height:1.8">
      ${row.name || "Your"} VALU Index is still in progress. Your answers have been saved, so you do not need to start again.
    </p>
    <div style="margin:28px 0;padding:20px;border:1px solid rgba(201,168,76,.22);background:rgba(201,168,76,.06);border-radius:8px">
      <div style="font-size:11px;letter-spacing:.14em;color:#C9A84C;font-weight:700">YOUR PROGRESS</div>
      <div style="font-size:16px;line-height:1.6;margin-top:8px">Your responses are saved. Continue where you left off when you return.</div>
    </div>
    <a href="${dashboardUrl}" style="display:inline-block;background:#C9A84C;color:#1A1A2E;text-decoration:none;font-weight:700;letter-spacing:.1em;font-size:12px;padding:16px 24px;border-radius:999px">RETURN TO MY VALORIA DASHBOARD →</a>
    <p style="color:rgba(247,244,238,.35);font-size:11px;line-height:1.7;margin-top:34px">Your progress is retained as part of your Valoria journey. Sign in to your account to see the next step. If you have already completed the assessment, no further action is required.</p>
  </div></body></html>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "Valoria Institute <info@valoriainstitute.com>",
      to: [row.email],
      subject,
      html,
    }),
  });
  if (!res.ok) return { sent: false, status: res.status, detail: (await res.text()).slice(0, 300) };
  return { sent: true };
}

async function createNotification(row) {
  if (!row.user_id) return;
  const body = "Your VALU Index is still in progress. Sign in to your Valoria dashboard to see your progress and continue securely.";
  const payload = {
    user_id: row.user_id,
    type: "assessment_abandoned",
    title: "Your VALU Index is waiting",
    body,
    action_label: "Open dashboard",
    action_url: '/dashboard',
  };
  await supabase("notifications?on_conflict=user_id,type,title", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

async function runReminderSweep(req) {
  const auth = req?.headers?.get?.("authorization") || "";
  if (!CRON_SECRET || auth !== `Bearer ${CRON_SECRET}`) return json({ error: "Unauthorized" }, 401);

  const now = Date.now();
  const rowsRes = await supabase("valu_assessment_progress?status=in.(in_progress,abandoned)&completed_at=is.null&email=not.is.null&select=*&limit=100");
  if (!rowsRes.ok) return json({ error: "Could not load assessment progress." }, 502);
  const rows = await rowsRes.json();

  const results = [];
  for (const row of rows) {
    // Completion timestamp is authoritative. A stale/incorrect status must
    // never trigger reminders or rewrite a completed assessment as abandoned.
    if (row.completed_at) continue;
    const ageHours = (now - new Date(row.last_activity_at).getTime()) / 3600000;
    let reminderNumber = 0;
    if (ageHours >= 72 && (row.reminder_count || 0) < 2) reminderNumber = 2;
    else if (ageHours >= 24 && (row.reminder_count || 0) < 1) reminderNumber = 1;

    if (reminderNumber) {
      if (!row.taster_id || !row.user_id) {
        results.push({ id: row.id, reminderNumber, sent: false, skipped: "verified account-owned snapshot required" });
        continue;
      }
      const identity = await resolveTasterIdentity(row.taster_id);
      if (identity.error || identity.user_id !== row.user_id
        || !validEmail(identity.email)
        || identity.email.trim().toLowerCase() !== String(row.email || "").trim().toLowerCase()
        || String(identity.taster?.name || "").trim().toLowerCase() !== String(row.name || "").trim().toLowerCase()
        || String(identity.taster?.role || "").trim().toLowerCase() !== String(row.role || "").trim().toLowerCase()) {
        results.push({ id: row.id, reminderNumber, sent: false, skipped: "snapshot/account identity did not verify" });
        continue;
      }
      const send = await sendReminder({ ...row, email: identity.email }, reminderNumber);
      if (send.sent) {
        const patch = await supabase(`valu_assessment_progress?id=eq.${row.id}&completed_at=is.null&status=in.(in_progress,abandoned)`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ reminder_count: reminderNumber, last_reminder_at: new Date().toISOString(), status: "abandoned", abandoned_at: new Date().toISOString() }),
        });
        if (row.user_id) await createNotification(row);
        results.push({ id: row.id, reminderNumber, sent: true, patched: patch.ok });
      } else {
        results.push({ id: row.id, reminderNumber, sent: false, reason: send.reason || send.status });
      }
    } else if (ageHours >= 168) {
      const patch = await supabase(`valu_assessment_progress?id=eq.${row.id}&completed_at=is.null&status=in.(in_progress,abandoned)`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "abandoned", abandoned_at: new Date().toISOString() }),
      });
      results.push({ id: row.id, abandoned: patch.ok });
    }
  }

  return json({ ok: true, processed: rows.length, results });
}

async function baseHandler(req) {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ error: "Server configuration error" }, 500);

  if (req.method === "GET") {
    const rawAuth = req?.headers?.authorization ?? req?.headers?.get?.("authorization") ?? "";
    const auth = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
    if (CRON_SECRET && auth === `Bearer ${CRON_SECRET}` && !new URL(req.url, "https://assessment.valoriainstitute.com").searchParams.get("resume")) {
      return runReminderSweep(req);
    }
    return json({ error: "Saved assessment progress can only be restored after a verified dashboard handoff." }, 401);
  }

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const body = await req.json().catch(() => ({}));
  if (body.action === "sweep") return runReminderSweep(req);

  const {
    action = "save",
    session_id: sessionId,
    taster_id: tasterId,
    identity_hash: identityHash,
    name,
    role,
    handoff_token: handoffToken,
    resume_token: resumeToken,
    current_question: currentQuestion,
    total_questions: totalQuestions,
    answers,
    timings,
    session_seed: sessionSeed,
  } = body;

  if (action === "restore") {
    const validTasterId = typeof tasterId === "string"
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tasterId);
    if (!validTasterId) return json({ error: "A valid VALU Index Taster is required to restore progress." }, 400);
    const handoff = await verifyValuHandoffTokenEdge(handoffToken, tasterId, reason => {
      console.warn("[assessment-progress] handoff rejected", {
        action,
        reason,
        tokenPresent: typeof handoffToken === "string" && handoffToken.length > 0,
        snapshotReferencePresent: typeof tasterId === "string" && tasterId.length > 0,
      });
    });
    if (!handoff) return json({ error: "The secure VALU handoff is missing or expired. Reopen the assessment from your Valoria account." }, 401);
    const resolvedIdentity = await resolveTasterIdentity(tasterId);
    if (resolvedIdentity.error) return json({ error: resolvedIdentity.error }, 409);
    if (resolvedIdentity.user_id !== handoff.sub) return json({ error: "This secure handoff does not match the snapshot owner." }, 403);
    try {
      // Restore only the separate full-assessment progress record.
      // The 9-question taster remains in taster_progress/taster_sessions and is
      // never read, merged or scored as part of the 58-question full VALU Index.
      // A completed official assessment is authoritative even if an older
      // reminder sweep or stale legacy row left its progress status as
      // "abandoned". Never send a completed participant back through all
      // questions or invite them to create a duplicate assessment.
      const completedParams = new URLSearchParams({
        taster_id: `eq.${tasterId}`,
        user_id: `eq.${resolvedIdentity.user_id}`,
        completed_at: "not.is.null",
        select: "total_score,designation,completed_at,expires_at",
        order: "completed_at.desc",
        limit: "1",
      });
      const completedRes = await supabase(`valu_assessments?${completedParams}`);
      if (!completedRes.ok) throw new Error("Could not verify whether your official VALU Index is already complete.");
      const completedAssessment = (await completedRes.json())?.[0] || null;
      if (completedAssessment) {
        return json({
          ok: true,
          progress: { status: "completed", completed_at: completedAssessment.completed_at },
          completed_assessment: {
            total_score: completedAssessment.total_score,
            designation: completedAssessment.designation,
            completed_at: completedAssessment.completed_at,
            expires_at: completedAssessment.expires_at,
          },
        });
      }

      const progress = await getProgressByTasterId(tasterId);
      if (!progress) return json({ ok: true, progress: null });
      if (Number(progress.total_questions) !== QUESTIONS.length) {
        return json({ error: "Your saved assessment is preserved but needs review before it can be resumed." }, 409);
      }
      if (progress.user_id && progress.user_id !== resolvedIdentity.user_id) {
        return json({ error: "This saved assessment belongs to another Valoria account." }, 403);
      }
      if (progress.identity_hash !== `valu_progress_${tasterId}`
        || norm(progress.name) !== norm(resolvedIdentity.taster.name)
        || norm(progress.role) !== norm(resolvedIdentity.taster.role)) {
        return json({ error: "Saved progress does not match this VALU Index Taster." }, 403);
      }
      // Safely attach a legacy unlinked session only after the snapshot owner,
      // snapshot ID, normalized identity, and identity hash have all matched.
      if (!progress.user_id) {
        const claim = await supabase(`valu_assessment_progress?id=eq.${progress.id}&user_id=is.null`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ user_id: resolvedIdentity.user_id }),
        });
        if (!claim.ok) throw new Error("Could not link the saved assessment to your account. Please retry.");
        progress.user_id = resolvedIdentity.user_id;
      }
      // Taster answers are stored separately. This response contains only the
      // participant's saved answers to the independent full VALU Index.
      return json({ ok: true, progress });
    } catch (err) {
      return json({ error: err.message || "Could not restore saved VALU progress." }, 502);
    }
  }

  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId) || !name || !role || !Number.isInteger(currentQuestion) || !Number.isInteger(totalQuestions)) {
    return json({ error: "Invalid assessment progress payload." }, 400);
  }
  if (!identityHash || typeof identityHash !== "string") return json({ error: "Assessment identity is required." }, 400);
  if (totalQuestions !== QUESTIONS.length || currentQuestion < 0 || currentQuestion > QUESTIONS.length) {
    return json({ error: "The formal assessment must contain all 58 questions." }, 400);
  }
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return json({ error: "Invalid formal assessment answers." }, 400);
  const answerKeys = Object.keys(answers);
  if (answerKeys.length > QUESTIONS.length || answerKeys.some(key => {
    const position = Number(key);
    const value = answers[key];
    return !Number.isInteger(position) || position < 0 || position >= QUESTIONS.length
      || !Number.isInteger(value) || value < 0 || value >= QUESTIONS[position].options.length;
  })) return json({ error: "Invalid formal assessment answer map." }, 400);
  if (timings && !Array.isArray(timings)) return json({ error: "Invalid formal assessment timings." }, 400);
  const timingValues = Array.isArray(timings) ? timings : [];
  if (timingValues.length > QUESTIONS.length || timingValues.some(value => !Number.isFinite(value) || value < 0 || value > 86_400_000)) {
    return json({ error: "Invalid formal assessment timings." }, 400);
  }
  if (typeof tasterId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tasterId)) {
    return json({ error: "A completed VALU Index Taster is required." }, 400);
  }
  if (identityHash !== `valu_progress_${tasterId}`) return json({ error: "Assessment identity does not match the verified snapshot." }, 403);
  const handoff = await verifyValuHandoffTokenEdge(handoffToken, tasterId, reason => {
      console.warn("[assessment-progress] handoff rejected", {
        action,
        reason,
        tokenPresent: typeof handoffToken === "string" && handoffToken.length > 0,
        snapshotReferencePresent: typeof tasterId === "string" && tasterId.length > 0,
      });
    });
  if (!handoff) return json({ error: "The secure VALU handoff is missing or expired. Reopen the assessment from your Valoria account." }, 401);

  const resolvedIdentity = await resolveTasterIdentity(tasterId);
  if (resolvedIdentity.error) return json({ error: resolvedIdentity.error }, 409);
  if (resolvedIdentity.user_id !== handoff.sub) return json({ error: "This secure handoff does not match the snapshot owner." }, 403);
  if (String(resolvedIdentity.taster.name || "").trim().toLowerCase() !== String(name || "").trim().toLowerCase()
    || String(resolvedIdentity.taster.role || "").trim().toLowerCase() !== String(role || "").trim().toLowerCase()) {
    return json({ error: "Assessment identity does not match the saved snapshot." }, 403);
  }
  const resolvedUserId = resolvedIdentity.user_id;
  const resolvedEmail = validEmail(resolvedIdentity.email) ? resolvedIdentity.email.trim().toLowerCase() : null;
  let existing;
  try {
    existing = await getProgressBySession(sessionId);
  } catch {
    return json({ error: "Could not verify the saved progress session. Retry without changing your answers." }, 502);
  }
  if (existing) {
    if (!resumeToken
      || existing.resume_token !== resumeToken
      || (existing.taster_id && existing.taster_id !== tasterId)
      || (existing.user_id && existing.user_id !== resolvedUserId)
      || existing.identity_hash !== identityHash
      || norm(existing.name) !== norm(resolvedIdentity.taster.name)
      || norm(existing.role) !== norm(resolvedIdentity.taster.role)) {
      return json({ error: "This saved progress session does not match the verified VALU handoff." }, 403);
    }
  }
  // A completed assessment is terminal. Delayed autosaves from an already
  // open browser tab must never downgrade it to in_progress. Explicit complete
  // retries remain idempotent and may refresh the completion checkpoint.
  if ((existing?.status === "completed" || existing?.completed_at) && action !== "complete") {
    return json({ ok: true, resume_token: existing.resume_token, status: "completed", alreadyCompleted: true });
  }

  const payload = {
    session_id: sessionId,
    identity_hash: identityHash,
    name: String(name).trim().slice(0, 200),
    role: String(role).trim().slice(0, 200),
    ...(body.experience ? { experience: String(body.experience).trim().slice(0, 100) } : {}),
    ...(resolvedEmail ? { email: resolvedEmail } : {}),
    ...(resolvedUserId ? { user_id: resolvedUserId } : {}),
    ...(tasterId ? { taster_id: tasterId } : {}),
    current_question: currentQuestion,
    total_questions: totalQuestions,
    answers: answers || {},
    timings: timings || [],
    session_seed: Number.isInteger(sessionSeed) ? sessionSeed : null,
    status: action === "complete" ? "completed" : "in_progress",
    last_activity_at: new Date().toISOString(),
    ...(action === "complete" ? { completed_at: new Date().toISOString(), abandoned_at: null } : {}),
  };

  if (existing) {
    const res = await supabase(`valu_assessment_progress?id=eq.${existing.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return json({ error: "Could not save assessment progress." }, 502);
    return json({ ok: true, resume_token: existing.resume_token, status: payload.status });
  }

  const res = await supabase("valu_assessment_progress", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return json({ error: "Could not create assessment progress." }, 502);
  const created = (await res.json())?.[0];
  return json({ ok: true, resume_token: created?.resume_token || null, status: payload.status });
}

export default withEdgeCors(baseHandler);
