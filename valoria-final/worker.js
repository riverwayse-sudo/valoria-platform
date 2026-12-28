// Public profile and certificate visibility is enforced by consent-aware Supabase RLS.
 // The assessment Worker must not bypass the database authorization layer.
import tasterProgress from "./api/taster-progress.js";
import tasterFirstProgress from "./api/taster-first-progress.js";
import submitTaster from "./api/submit-taster.js";
import assessmentProgress from "./api/assessment-progress.js";
import submitAssessment from "./api/submit-assessment.js";
import linkAssessmentToTaster from "./api/link-assessment-to-taster.js";
import generateAndSendReport from "./api/generate-and-send-report.js";
import finalizeReport from "./api/finalize-report.js";
import sendEmail from "./api/send-email.js";
import resendConfirmation from "./api/resend-confirmation.js";
import sendProfileReminder from "./api/send-profile-reminder.js";
import { GET as processReadinessQueue } from "./api/process-readiness-queue.js";
import sweepUnsentReports from "./api/sweep-unsent-reports.js";
import reconciliationHealth from "./api/reconciliation-health.js";
import systemStatus from "./api/system-status.js";
import { blockedWrite } from "./worker-environment-guard.js";

const API_HANDLERS = new Map([
  ["/api/taster-progress", { handler: tasterProgress, nodeStyle: true }],
  ["/api/taster-first-progress", { handler: tasterFirstProgress, nodeStyle: true }],
  ["/api/submit-taster", { handler: submitTaster, nodeStyle: true }],
  ["/api/assessment-progress", { handler: assessmentProgress, nodeStyle: false }],
  ["/api/submit-assessment", { handler: submitAssessment, nodeStyle: true }],
  ["/api/link-assessment-to-taster", { handler: linkAssessmentToTaster, nodeStyle: true }],
  ["/api/generate-and-send-report", { handler: generateAndSendReport, nodeStyle: true }],
  ["/api/finalize-report", { handler: finalizeReport, nodeStyle: false }],
  ["/api/send-email", { handler: sendEmail, nodeStyle: false }],
  ["/api/resend-confirmation", { handler: resendConfirmation, nodeStyle: false }],
  ["/api/send-profile-reminder", { handler: sendProfileReminder, nodeStyle: true }],
  ["/api/process-readiness-queue", { handler: processReadinessQueue, nodeStyle: false }],
  ["/api/sweep-unsent-reports", { handler: sweepUnsentReports, nodeStyle: false }],
  ["/api/reconciliation-health", { handler: reconciliationHealth, nodeStyle: true }],
  ["/api/system-status", { handler: systemStatus, nodeStyle: true }],
]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function toNodeRequest(request) {
  let body;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const raw = await request.clone().text();
    if (raw) {
      const contentType = request.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try { body = JSON.parse(raw); }
        catch { return { error: json({ error: "Invalid JSON request body." }, 400) }; }
      } else body = raw;
    }
  }
  const headers = {};
  for (const [key, value] of request.headers.entries()) headers[key.toLowerCase()] = value;
  Object.defineProperty(headers, "get", { enumerable: false, value: (name) => request.headers.get(name) });
  const url = new URL(request.url);
  headers.host = headers.host || url.host;
  headers["x-forwarded-host"] = headers["x-forwarded-host"] || url.host;
  headers["x-forwarded-proto"] = headers["x-forwarded-proto"] || url.protocol.replace(/:$/, "");
  const forwardedFor = request.headers.get("x-forwarded-for");
  const remoteAddress = request.headers.get("cf-connecting-ip")
    || (forwardedFor ? forwardedFor.split(",")[0].trim() : "unknown");
  return {
    method: request.method, headers, body,
    query: Object.fromEntries(url.searchParams.entries()),
    url: url.pathname + url.search, originalUrl: url.pathname + url.search,
    socket: { remoteAddress }, ip: remoteAddress,
  };
}

function createNodeResponse() {
  let statusCode = 200;
  let response;
  const headers = new Headers();
  const res = {
    status(code) { statusCode = Number(code) || 200; return this; },
    setHeader(name, value) { if (value !== undefined && value !== null) headers.set(name, String(value)); return this; },
    getHeader(name) { return headers.get(name); },
    removeHeader(name) { headers.delete(name); return this; },
    json(data) {
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json; charset=utf-8");
      headers.set("Cache-Control", headers.get("Cache-Control") || "no-store");
      response = new Response(JSON.stringify(data), { status: statusCode, headers });
      return response;
    },
    send(data = "") {
      const body = typeof data === "string" || data instanceof ArrayBuffer ? data : JSON.stringify(data);
      if (typeof data !== "string" && !(data instanceof ArrayBuffer) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json; charset=utf-8");
      response = new Response(body, { status: statusCode, headers }); return response;
    },
    end(data = null) { response = new Response(data, { status: statusCode, headers }); return response; },
  };
  return { res, getResponse: () => response };
}

async function runNodeStyleHandler(handler, request) {
  const req = await toNodeRequest(request);
  if (req.error) return req.error;
  const { res, getResponse } = createNodeResponse();
  const returned = await handler(req, res);
  if (returned instanceof Response) return returned;
  return getResponse() || new Response(null, { status: 204 });
}

async function serveAssessmentAsset(request, env) {
  const url = new URL(request.url);
  let assetPath = url.pathname;
  if (assetPath === "/" || assetPath === "/remaining" || assetPath === "/remaining/"
    || assetPath === "/valu/assessment" || assetPath === "/valu/assessment/") {
    assetPath = "/index.html";
  } else if (assetPath.startsWith("/valu/assessment/")) {
    assetPath = assetPath.slice("/valu/assessment".length);
    if (!assetPath || assetPath === "/" || !/\.[a-z0-9]+$/i.test(assetPath)) assetPath = "/index.html";
  } else if (assetPath.startsWith("/assets/") && !/\.[a-z0-9]+$/i.test(assetPath)) assetPath = "/index.html";
  url.pathname = assetPath;
  return env.ASSETS.fetch(new Request(url, request));
}

export default {
  scheduled(controller, env, ctx) {
    const request = new Request("https://assessment.valoriainstitute.com/api/sweep-unsent-reports", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CRON_SECRET || process.env.CRON_SECRET || ""}` },
    });
    const refusal = blockedWrite(request, env);
    if (refusal) {
      console.error(JSON.stringify({
        event: "scheduled_report_sweep_blocked",
        cron: controller?.cron || null,
        reason: refusal.reason,
      }));
      return;
    }
    const task = (async () => {
      try {
        const response = await sweepUnsentReports(request);
        const result = await response.json().catch(() => ({}));
        const processed = Array.isArray(result.results)
          ? result.results.reduce((sum, job) => sum + (Array.isArray(job.rows) ? job.rows.length : 0), 0)
          : 0;
        console.log(JSON.stringify({
          event: "scheduled_report_sweep_finished",
          cron: controller?.cron || null,
          status: response.status,
          jobs: Array.isArray(result.results) ? result.results.length : 0,
          processed,
        }));
      } catch (error) {
        console.error("[valoria-scheduled] report sweep failed", { name: error?.name || "Error" });
      }
    })();
    if (ctx?.waitUntil) ctx.waitUntil(task);
    else return task;
  },
  async fetch(request, env) {
    const url = new URL(request.url);

    // The workers.dev hostname is an implementation endpoint, never a
    // participant-facing URL. Redirect browser document requests to the
    // branded assessment hostname while leaving API, asset and preflight
    // requests untouched.
    if (
      url.hostname === "valoria-assessment.riverwayse.workers.dev"
      && (request.method === "GET" || request.method === "HEAD")
      && (request.headers.get("accept") || "").includes("text/html")
    ) {
      const canonical = new URL(url.pathname + url.search, "https://assessment.valoriainstitute.com");
      return Response.redirect(canonical.toString(), 308);
    }

    const route = API_HANDLERS.get(url.pathname);
    if (route) {
      // Enforce runtime/database identity centrally before any privileged API
      // write. This covers every mutating method plus scheduled GET writers.
      const refusal = blockedWrite(request, env);
      if (refusal) {
        console.error(JSON.stringify({
          event: "environment_write_blocked",
          method: request.method,
          path: url.pathname,
          reason: refusal.reason,
        }));
        return json(refusal.body, refusal.status);
      }
      try {
        return route.nodeStyle ? await runNodeStyleHandler(route.handler, request) : await route.handler(request);
      } catch (error) {
        console.error("[valoria-api] handler failed", { path: url.pathname, name: error?.name || "Error" });
        return json({ error: "The Valoria service is temporarily unavailable. Please try again." }, 500);
      }
    }
    if (url.pathname === "/" || url.pathname === "/remaining" || url.pathname === "/remaining/"
      || url.pathname === "/valu/assessment" || url.pathname.startsWith("/valu/assessment/")
      || url.pathname.startsWith("/assets/")) return serveAssessmentAsset(request, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "API endpoint not found." }, 404);
    return env.ASSETS.fetch(request);
  },
};
