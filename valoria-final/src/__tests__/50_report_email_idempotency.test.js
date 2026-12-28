const REPORT_TOKEN = "11111111-1111-4111-8111-111111111111";
const IDENTITY_HASH = "fp_0123456789abcdef";
const CRON_SECRET = "cron-test-secret";

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function request(path, body) {
  return new Request(`https://assessment.valoria.test${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${CRON_SECRET}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function setEnvironment() {
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  process.env.CRON_SECRET = CRON_SECRET;
  process.env.RESEND_API_KEY = "resend-test";
}

describe("report email delivery idempotency", () => {
  beforeEach(() => {
    jest.resetModules();
    setEnvironment();
  });

  test("send-email uses a stable Resend idempotency key and report correlation tags", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url).includes("/rest/v1/valu_assessments")) {
        return jsonResponse(200, [{
          total_score: 72,
          designation: "Emerging Force",
          name: "Test Participant",
          role: "Director",
          report_token: REPORT_TOKEN,
          report_email_sent_at: null,
        }]);
      }
      if (String(url).includes("api.resend.com/emails")) {
        return jsonResponse(200, { id: "re_test_123" });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { default: handler } = require("../../api/send-email.js");
    const response = await handler(request("/api/send-email", {
      email: "participant@example.com",
      identity_hash: IDENTITY_HASH,
      reportText: "Your VALU report.",
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.email_id).toBe("re_test_123");
    const resendCall = calls.find(call => call.url.includes("api.resend.com/emails"));
    expect(resendCall.options.headers["Idempotency-Key"]).toBe(`valoria-report-${REPORT_TOKEN}`);
    const payload = JSON.parse(resendCall.options.body);
    expect(payload.tags).toEqual(expect.arrayContaining([
      { name: "valoria_email_type", value: "full_valu_report" },
      { name: "report_token", value: REPORT_TOKEN },
      { name: "identity_hash", value: IDENTITY_HASH },
    ]));
  });

  test("send-email does not send again after the assessment is marked sent", async () => {
    const calls = [];
    global.fetch = jest.fn(async url => {
      calls.push(String(url));
      return jsonResponse(200, [{
        total_score: 72,
        designation: "Emerging Force",
        name: "Test Participant",
        role: "Director",
        report_token: REPORT_TOKEN,
        report_email_sent_at: null,
        report_status: "SENT",
      }]);
    });

    const { default: handler } = require("../../api/send-email.js");
    const response = await handler(request("/api/send-email", {
      email: "participant@example.com",
      identity_hash: IDENTITY_HASH,
      reportText: "Your VALU report.",
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.already_sent).toBe(true);
    expect(calls).toHaveLength(1);
  });

  test("finalize-report claims the report before sending and releases the lock only after persistence", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "EMAIL_PENDING",
        }]);
      }
      if (target.includes("/rpc/claim_report_generation")) {
        return jsonResponse(200, [{ claimed: true, status: "PROCESSING" }]);
      }
      if (target.endsWith("/api/send-email")) return jsonResponse(200, { success: true, email_id: "re_test_123" });
      if (options.method === "PATCH") return jsonResponse(200, [{ id: "assessment-1" }]);
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.sent).toBe(true);
    const claim = calls.find(call => call.url.includes("/rpc/claim_report_generation"));
    expect(JSON.parse(claim.options.body)).toEqual({
      p_identity_hash: IDENTITY_HASH,
      p_idempotency_key: `report-${IDENTITY_HASH}`,
    });
    const update = calls.find(call => call.options.method === "PATCH");
    expect(JSON.parse(update.options.body)).toEqual(expect.objectContaining({
      report_status: "SENT",
      report_locked_at: null,
      report_failure_code: null,
    }));
    expect(JSON.parse(update.options.body).report_email_sent_at).toBeTruthy();
  });

  test("finalize-report does not report success when no assessment row confirms the sent state", async () => {
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      if (target.includes("/rest/v1/valu_assessments?")) {
        if (options.method === "PATCH") return jsonResponse(200, []);
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "EMAIL_PENDING",
        }]);
      }
      if (target.includes("/rpc/claim_report_generation")) return jsonResponse(200, [{ claimed: true, status: "PROCESSING" }]);
      if (target.endsWith("/api/send-email")) return jsonResponse(200, { success: true });
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    expect(response.status).toBe(502);
  });

  test("finalize-report does not send while another worker owns the report claim", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url).includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "PROCESSING",
        }]);
      }
      if (String(url).includes("/rpc/claim_report_generation")) {
        return jsonResponse(200, [{ claimed: false, status: "PROCESSING" }]);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(body.status).toBe("PROCESSING");
    expect(calls.some(call => call.url.endsWith("/api/send-email"))).toBe(false);
    expect(calls.some(call => call.options.method === "PATCH")).toBe(false);
  });

  test("finalize-report releases the claim when the provider send fails", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "EMAIL_PENDING",
        }]);
      }
      if (target.includes("/rpc/claim_report_generation")) return jsonResponse(200, [{ claimed: true, status: "PROCESSING" }]);
      if (target.endsWith("/api/send-email")) return jsonResponse(502, { error: "Email delivery failed." });
      if (options.method === "PATCH") return jsonResponse(200, [{ id: "assessment-1" }]);
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    expect(response.status).toBe(502);

    const failureUpdate = calls.find(call => call.options.method === "PATCH");
    expect(JSON.parse(failureUpdate.options.body)).toEqual({
      report_status: "FAILED",
      report_locked_at: null,
      report_failure_code: "EMAIL_DELIVERY_FAILED",
    });
  });

  test("profile reminder does not mark delivery when Resend is unavailable", async () => {
    delete process.env.RESEND_API_KEY;
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{ user_id: "user-1", name: "Test Participant", email: "participant@example.com", total_score: 62 }]);
      }
      if (target.includes("/rest/v1/users?")) return jsonResponse(200, [{ id: "user-1" }]);
      if (target.includes("/rest/v1/professional_profiles?")) {
        return jsonResponse(200, [{ id: "user-1", profile_complete: false, photo_url: null, display_name: "Test Participant", bio: "" }]);
      }
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/send-profile-reminder.js");
    const response = await handler(request("/api/send-profile-reminder", { identity_hash: IDENTITY_HASH }));
    expect(response.status).toBe(503);
    expect(calls.some(call => call.options.method === "PATCH")).toBe(false);
  });

  test("profile reminders use Resend with a stable report reference", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          user_id: "user-1",
          name: "Test Participant",
          email: "participant@example.com",
          total_score: 62,
          report_token: REPORT_TOKEN,
          profile_reminder_sent_at: null,
        }]);
      }
      if (target.includes("/rest/v1/users?")) return jsonResponse(200, [{ id: "user-1" }]);
      if (target.includes("/rest/v1/professional_profiles?")) {
        return jsonResponse(200, [{ id: "user-1", profile_complete: false, photo_url: null, display_name: "Test Participant", bio: "" }]);
      }
      if (target.includes("api.resend.com/emails")) return jsonResponse(200, { id: "re_profile_123" });
      if (options.method === "PATCH") return jsonResponse(200, [{ id: "assessment-1" }]);
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/send-profile-reminder.js");
    const response = await handler(request("/api/send-profile-reminder", { identity_hash: IDENTITY_HASH }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.reminded).toBe(true);

    const resendCall = calls.find(call => call.url.includes("api.resend.com/emails"));
    expect(resendCall.options.headers["Idempotency-Key"]).toBe(`valoria-profile-reminder-${REPORT_TOKEN}`);
    const payload = JSON.parse(resendCall.options.body);
    expect(payload.tags).toEqual(expect.arrayContaining([
      { name: "valoria_email_type", value: "profile_reminder" },
      { name: "report_token", value: REPORT_TOKEN },
      { name: "identity_hash", value: IDENTITY_HASH },
    ]));
  });

  test("generation path holds its report lock through email delivery", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const source = fs.readFileSync(path.join(__dirname, "../../api/generate-and-send-report.js"), "utf8");

    expect(source).toContain("async function markEmailPending(identityHash, releaseLock = false)");
    expect(source).toContain("if (releaseLock) patch.report_locked_at = null");
    expect(source).toContain("await markEmailPending(identity_hash);");
    expect(source).toContain("await markEmailPending(identity_hash, true);");
    expect(source).not.toContain('report_status: "READY", report_locked_at: null');
  });
});

    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      calls.push({ url: String(url), options });
      if (String(url).includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "PROCESSING",
        }]);
      }
      if (String(url).includes("/rpc/claim_report_generation")) {
        return jsonResponse(200, [{ claimed: false, status: "PROCESSING" }]);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(body.status).toBe("PROCESSING");
    expect(calls.some(call => call.url.endsWith("/api/send-email"))).toBe(false);
    expect(calls.some(call => call.options.method === "PATCH")).toBe(false);
  });

  test("finalize-report releases the claim when the provider send fails", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          email: "participant@example.com",
          ai_report: "Canonical VALU report.",
          report_email_sent_at: null,
          report_status: "EMAIL_PENDING",
        }]);
      }
      if (target.includes("/rpc/claim_report_generation")) return jsonResponse(200, [{ claimed: true, status: "PROCESSING" }]);
      if (target.endsWith("/api/send-email")) return jsonResponse(502, { error: "Email delivery failed." });
      if (options.method === "PATCH") return jsonResponse(200, [{ id: "assessment-1" }]);
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/finalize-report.js");
    const response = await handler(request("/api/finalize-report", { identity_hash: IDENTITY_HASH }));
    expect(response.status).toBe(502);

    const failureUpdate = calls.find(call => call.options.method === "PATCH");
    expect(JSON.parse(failureUpdate.options.body)).toEqual({
      report_status: "FAILED",
      report_locked_at: null,
      report_failure_code: "EMAIL_DELIVERY_FAILED",
    });
  });

  test("profile reminder does not mark delivery when Resend is unavailable", async () => {
    delete process.env.RESEND_API_KEY;
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{ user_id: "user-1", name: "Test Participant", email: "participant@example.com", total_score: 62 }]);
      }
      if (target.includes("/rest/v1/users?")) return jsonResponse(200, [{ id: "user-1" }]);
      if (target.includes("/rest/v1/professional_profiles?")) {
        return jsonResponse(200, [{ id: "user-1", profile_complete: false, photo_url: null, display_name: "Test Participant", bio: "" }]);
      }
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/send-profile-reminder.js");
    const response = await handler(request("/api/send-profile-reminder", { identity_hash: IDENTITY_HASH }));
    expect(response.status).toBe(503);
    expect(calls.some(call => call.options.method === "PATCH")).toBe(false);
  });

  test("profile reminders use Resend with a stable report reference", async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, options });
      if (target.includes("/rest/v1/valu_assessments?")) {
        return jsonResponse(200, [{
          user_id: "user-1",
          name: "Test Participant",
          email: "participant@example.com",
          total_score: 62,
          report_token: REPORT_TOKEN,
          profile_reminder_sent_at: null,
        }]);
      }
      if (target.includes("/rest/v1/users?")) return jsonResponse(200, [{ id: "user-1" }]);
      if (target.includes("/rest/v1/professional_profiles?")) {
        return jsonResponse(200, [{ id: "user-1", profile_complete: false, photo_url: null, display_name: "Test Participant", bio: "" }]);
      }
      if (target.includes("api.resend.com/emails")) return jsonResponse(200, { id: "re_profile_123" });
      if (options.method === "PATCH") return jsonResponse(200, [{ id: "assessment-1" }]);
      throw new Error(`Unexpected fetch: ${target}`);
    });

    const { default: handler } = require("../../api/send-profile-reminder.js");
    const response = await handler(request("/api/send-profile-reminder", { identity_hash: IDENTITY_HASH }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.reminded).toBe(true);

    const resendCall = calls.find(call => call.url.includes("api.resend.com/emails"));
    expect(resendCall.options.headers["Idempotency-Key"]).toBe(`valoria-profile-reminder-${REPORT_TOKEN}`);
    const payload = JSON.parse(resendCall.options.body);
    expect(payload.tags).toEqual(expect.arrayContaining([
      { name: "valoria_email_type", value: "profile_reminder" },
      { name: "report_token", value: REPORT_TOKEN },
      { name: "identity_hash", value: IDENTITY_HASH },
    ]));
  });

  test("generation path holds its report lock through email delivery", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const source = fs.readFileSync(path.join(__dirname, "../../api/generate-and-send-report.js"), "utf8");

    expect(source).toContain("async function markEmailPending(identityHash, releaseLock = false)");
    expect(source).toContain("if (releaseLock) patch.report_locked_at = null");
    expect(source).toContain("await markEmailPending(identity_hash);");
    expect(source).toContain("await markEmailPending(identity_hash, true);");
    expect(source).not.toContain('report_status: "READY", report_locked_at: null');
  });
});
