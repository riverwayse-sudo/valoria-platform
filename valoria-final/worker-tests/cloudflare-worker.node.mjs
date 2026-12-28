import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.VALU_PREVIEW_SITE_ORIGIN = "https://staging.valoriainstitute.com";
process.env.VALU_PREVIEW_ASSESSMENT_ORIGIN = "https://assessment-staging.valoriainstitute.com";
process.env.SUPABASE_URL = "https://staging-db.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-service-role-key";
process.env.CRON_SECRET = "test-only-cron-secret";
process.env.ANTHROPIC_API_KEY = "test-only-anthropic-key";
const { default: worker } = await import("../worker.js");

function makeEnv() {
  const seen = [];
  return {
    seen,
    VALU_RUNTIME_ENV: "staging",
    VALU_EXPECTED_SUPABASE_PROJECT_REF: "yccxgjdqworgcbircnvn",
    VALU_PRODUCTION_SUPABASE_PROJECT_REF: "sbkgpisgkuhbalsxqkdr",
    VALU_STAGING_SUPABASE_PROJECT_REF: "yccxgjdqworgcbircnvn",
    SUPABASE_URL: "https://yccxgjdqworgcbircnvn.supabase.co",
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        seen.push({ pathname: url.pathname, method: request.method });
        return new Response(url.pathname, { status: 200 });
      },
    },
  };
}

test("workers.dev browser links redirect to the branded assessment hostname", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request(
    "https://valoria-assessment.riverwayse.workers.dev/?full=1",
    { headers: { Accept: "text/html" } },
  ), env);
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), "https://assessment.valoriainstitute.com/?full=1");
  assert.deepEqual(env.seen, []);
});

test("workers.dev API requests are not redirected", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request(
    "https://valoria-assessment.riverwayse.workers.dev/api/assessment-progress",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
  ), env);
  assert.notEqual(response.status, 308);
});

test("assessment shell URL resolves to the Vite index document", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/valu/assessment/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "/index.html");
  assert.deepEqual(env.seen, [{ pathname: "/index.html", method: "GET" }]);
});

test("Vite asset URLs retain their filename after the assessment prefix is removed", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/valu/assessment/assets/app-123.js"),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "/assets/app-123.js");
});

test("known API paths execute their handler instead of falling through to static assets", async () => {
  const env = makeEnv();
  for (const pathname of ["/api/taster-progress", "/api/taster-first-progress"]) {
    const response = await worker.fetch(
      new Request("https://assessment.example" + pathname, { method: "GET" }),
      env,
    );
    assert.equal(response.status, 405, pathname);
    assert.ok((response.headers.get("content-type") || "").includes("application/json"), pathname);
  }
  assert.deepEqual(env.seen, []);
});

test("unknown API paths return JSON 404 and never fall through to the SPA", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/api/not-real"), env);
  assert.equal(response.status, 404);
  assert.deepEqual(env.seen, []);
});

test("assessment API preflight allows the production site and exact preview origins", async () => {
  const env = makeEnv();
  for (const origin of [
    "https://www.valoriainstitute.com",
    "https://staging.valoriainstitute.com",
    "https://assessment-staging.valoriainstitute.com",
  ]) {
    for (const pathname of ["/api/taster-progress", "/api/taster-first-progress"]) {
      const response = await worker.fetch(new Request("https://assessment.example" + pathname, {
        method: "OPTIONS",
        headers: { Origin: origin },
      }), env);
      assert.equal(response.status, 204, pathname + " " + origin);
      assert.equal(response.headers.get("access-control-allow-origin"), origin);
    }
  }
});

test("assessment API preflight rejects unconfigured preview origins", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/api/taster-progress", {
    method: "OPTIONS",
    headers: { Origin: "https://untrusted-preview.example" },
  }), env);
  assert.equal(response.status, 403);
});

test("full assessment preflight allows only the deployed assessment Worker origin", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/api/submit-assessment", {
    method: "OPTIONS",
    headers: {
      Origin: "https://valoria-assessment.riverwayse.workers.dev",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://valoria-assessment.riverwayse.workers.dev");
  assert.equal(response.headers.get("access-control-allow-methods"), "POST, OPTIONS");
  assert.match(response.headers.get("access-control-allow-headers") || "", /Content-Type/i);
});

test("full assessment preflight rejects an untrusted Worker origin", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/api/submit-assessment", {
    method: "OPTIONS",
    headers: {
      Origin: "https://untrusted-worker.example",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type",
    },
  }), env);
  assert.equal(response.status, 403);
});


test("the direct remaining-assessment URL resolves to the same authenticated assessment shell", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/remaining?full=1&site_origin=https%3A%2F%2Fvaloriainstitute.com#handoff_code=one-time"),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "/index.html");
  assert.deepEqual(env.seen, [{ pathname: "/index.html", method: "GET" }]);
});

test("the remaining-assessment route supports a trailing slash", async () => {
  const env = makeEnv();
  const response = await worker.fetch(new Request("https://assessment.example/remaining/"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "/index.html");
});


test("Cloudflare sends the dedicated remaining route through the Worker before static asset handling", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.ok(config.assets.run_worker_first.includes("/remaining*"));
});


test("marketplace readiness queue endpoint is registered and requires cron authentication", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/api/process-readiness-queue"),
    env,
  );
  assert.equal(response.status, 401);
  assert.match(await response.text(), /Unauthorized/);
  assert.deepEqual(env.seen, []);
});

test("unsent report sweep endpoint is registered and requires cron authentication", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/api/sweep-unsent-reports", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 401);
  assert.match(await response.text(), /Unauthorized/);
  assert.deepEqual(env.seen, []);
});

test("reconciliation health endpoint is registered and requires cron authentication", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/api/reconciliation-health", { method: "GET" }),
    env,
  );
  assert.equal(response.status, 401);
  assert.match(await response.text(), /Unauthorized/);
  assert.deepEqual(env.seen, []);
});

test("system status endpoint is registered and requires cron authentication", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/api/system-status", { method: "GET" }),
    env,
  );
  assert.equal(response.status, 401);
  assert.match(await response.text(), /Unauthorized/);
  assert.deepEqual(env.seen, []);
});

test("system status route rejects unsupported methods before authentication", async () => {
  const env = makeEnv();
  const response = await worker.fetch(
    new Request("https://assessment.example/api/system-status", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 405);
  assert.match(await response.text(), /Method not allowed/);
  assert.deepEqual(env.seen, []);
});

test("staging Wrangler environment targets the existing staging Worker and staging database only", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.env.staging.name, "valoria-staging-assessment");
  assert.equal(config.env.staging.vars.SUPABASE_URL, "https://yccxgjdqworgcbircnvn.supabase.co");
  assert.equal(config.env.staging.vars.VALU_PRODUCTION_SUPABASE_URL, undefined);
  assert.equal(config.previews.vars.VALU_PRODUCTION_SUPABASE_URL, undefined);
  assert.deepEqual(
    config.env.staging.vars.VALU_PREVIEW_SITE_ORIGIN.split(","),
    [
      "https://staging.valoriainstitute.com",
    ],
  );
});

test("account confirmation redirects honor only exact allowed site request origins", async () => {
  const { getSiteOrigin } = await import("../api/_siteOrigin.js");
  process.env.VALORIA_SITE_URL = "https://staging.valoriainstitute.com";
  assert.equal(getSiteOrigin({ headers: { origin: "https://staging.valoriainstitute.com" } }), "https://staging.valoriainstitute.com");
  assert.equal(getSiteOrigin({ headers: { origin: "https://attacker.example" } }), "https://staging.valoriainstitute.com");
});

test("assessment app is never indexed and production analytics is disabled in staging builds", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /name="robots" content="noindex,nofollow"/);
  assert.doesNotMatch(html, /<script async src="https:\/\/www\.googletagmanager\.com/);
  const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  assert.match(main, /import\.meta\.env\.PROD/);
  assert.match(main, /if \(!import\.meta\.env\.PROD \|\| isPreview\) return/);
});


test("report pipeline endpoints are registered in the Cloudflare Worker", async () => {
  const env = makeEnv();
  const cases = [
    ["/api/generate-and-send-report", "POST", { Authorization: "Bearer test-only-cron-secret", "Content-Type": "application/json" }, "{}"],
    ["/api/send-email", "POST", { "Content-Type": "application/json" }, "{}"],
    ["/api/finalize-report", "POST", { "Content-Type": "application/json" }, "{}"],
    ["/api/resend-confirmation", "GET", {}, undefined],
    ["/api/send-profile-reminder", "POST", { "Content-Type": "application/json" }, "{}"],
  ];
  const expected = [400, 401, 401, 405, 401];
  for (let i = 0; i < cases.length; i += 1) {
    const [pathname, method, headers, body] = cases[i];
    const response = await worker.fetch(new Request("https://assessment.example" + pathname, {
      method, headers, ...(body === undefined ? {} : { body }),
    }), env);
    assert.equal(response.status, expected[i], pathname);
    if (response.status !== 405) {
      const payload = await response.text();
      assert.doesNotThrow(() => JSON.parse(payload), pathname);
    }
  }
  assert.deepEqual(env.seen, []);
});

test("report pipeline writes are blocked in preview before dispatch", async () => {
  const env = makeEnv();
  env.VALU_RUNTIME_ENV = "preview";
  for (const pathname of [
    "/api/generate-and-send-report",
    "/api/send-email",
    "/api/finalize-report",
    "/api/resend-confirmation",
    "/api/send-profile-reminder",
  ]) {
    const response = await worker.fetch(new Request("https://assessment.example" + pathname, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test-only-cron-secret" },
      body: "{}",
    }), env);
    assert.equal(response.status, 503, pathname);
    assert.match(await response.text(), /temporarily unavailable/i);
  }
  assert.deepEqual(env.seen, []);
});


test("report generation sends through the same Cloudflare Worker origin", async () => {
  const env = makeEnv();
  const originalFetch = globalThis.fetch;
  const calls = [];
  const reportText = [
    "## YOUR SCORE: 58 points — DEVELOPING PROFESSIONAL",
    "",
    "## WHAT YOU ARE GOOD AT",
    "You make sound decisions under pressure.",
    "",
    "## WHERE YOU ARE LOSING GROUND",
    "You delay difficult conversations.",
    "",
    "## WHAT THIS COSTS YOU IN THE NEXT 12 MONTHS",
    "The delay creates avoidable rework.",
    "",
    "## YOUR ONE ACTION FOR THIS WEEK",
    "Address one overdue decision.",
    "",
    "## THE PROGRAMME YOU NEED RIGHT NOW",
    "A focused development plan.",
    "",
    "## THE QUESTION TO SIT WITH",
    "What are you avoiding?",
  ].join("\n");
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, method: options.method || "GET", body: options.body || null, headers: options.headers || {} });
    if (url.includes("/rest/v1/valu_assessments?identity_hash=eq.fp_test") && options.method === "PATCH") {
      return Response.json([{ id: "assessment-1" }]);
    }
    if (url.includes("/rest/v1/valu_assessments?identity_hash=eq.fp_test")) {
      return Response.json([{
        identity_hash: "fp_test",
        report_token: "11111111-2222-4333-8444-555555555555",
        email: "participant@example.com",
        total_score: 58,
        designation: "Developing Professional",
        cluster_scores: { P: 58 },
        skill_scores: { Presence: 58 },
        ai_report: reportText,
        report_email_sent_at: null,
        report_status: "READY",
        report_attempts: 0,
      }]);
    }
    if (url.includes("/rest/v1/rpc/claim_report_generation")) {
      return Response.json([{ claimed: true, status: "GENERATING" }]);
    }
    if (url === "https://assessment.example/api/send-email") {
      return Response.json({ success: true });
    }
    throw new Error("Unexpected external request in report pipeline test: " + url);
  };

  try {
    const response = await worker.fetch(new Request("https://assessment.example/api/generate-and-send-report", {
      method: "POST",
      headers: { Authorization: "Bearer test-only-cron-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ identity_hash: "fp_test" }),
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: true });
    const emailCall = calls.find(call => call.url.includes("/api/send-email"));
    assert.ok(emailCall, "report generator must call the email handler");
    assert.equal(emailCall.url, "https://assessment.example/api/send-email");
    assert.equal(emailCall.method, "POST");
    const patches = calls.filter(call => call.method === "PATCH");
    assert.equal(patches.length, 2);
    assert.ok(patches.every(call => call.headers?.Prefer === "return=representation"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("finalize-report sends through the Worker and verifies the sent marker", async () => {
  const env = makeEnv();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, method: options.method || "GET", headers: options.headers || {} });
    if (url.includes("/rest/v1/valu_assessments?identity_hash=eq.fp_finalize") && options.method === "PATCH") {
      return Response.json([{ id: "assessment-finalize" }]);
    }
    if (url.includes("/rest/v1/valu_assessments?identity_hash=eq.fp_finalize")) {
      return Response.json([{
        email: "participant@example.com",
        ai_report: "## YOUR SCORE: 58 points — DEVELOPING PROFESSIONAL",
        report_email_sent_at: null,
      }]);
    }
    if (url === "https://assessment.example/api/send-email") {
      return Response.json({ success: true });
    }
    throw new Error("Unexpected request in finalize-report test: " + url);
  };

  try {
    const response = await worker.fetch(new Request("https://assessment.example/api/finalize-report", {
      method: "POST",
      headers: { Authorization: "Bearer test-only-cron-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ identity_hash: "fp_finalize" }),
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: true });
    const emailCall = calls.find(call => call.url.includes("/api/send-email"));
    assert.equal(emailCall?.url, "https://assessment.example/api/send-email");
    const marker = calls.find(call => call.method === "PATCH");
    assert.equal(marker?.headers?.Prefer, "return=representation");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("send-profile-reminder receives a parsed Node-style request body", async () => {
  const env = makeEnv();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, options = {}) => {
    calls.push({ url: String(input), method: options.method || "GET" });
    return Response.json([]);
  };
  try {
    const response = await worker.fetch(new Request("https://assessment.example/api/send-profile-reminder", {
      method: "POST",
      headers: { Authorization: "Bearer test-only-cron-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ identity_hash: "fp_test" }),
    }), env);
    assert.equal(response.status, 404);
    assert.match(await response.text(), /No assessment\/email found/i);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes("/rest/v1/valu_assessments?identity_hash=eq.fp_test"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
