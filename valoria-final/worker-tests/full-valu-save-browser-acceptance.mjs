import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseURL = process.env.VALU_BROWSER_BASE_URL || 'http://127.0.0.1:4173';
const origin = new URL(baseURL).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname),
  'Full VALU browser acceptance must run against local Vite preview only.');

const identity = {
  taster_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Synthetic Full VALU QA',
  role: 'Automated Test Participant',
  experience: '4-8',
};
const handoffToken = 'synthetic-handoff-token-not-valid-outside-this-test';
const resumeToken = 'synthetic-resume-token-not-valid-outside-this-test';
let sessionId = null; // The application creates this UUID when the first progress session starts.
const saved = { answers: {}, timings: [], current_question: 0 };
const calls = { exchange: 0, verify: 0, restore: 0, save: 0, complete: 0, score: 0, link: 0, report: 0 };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });

const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
const failedRequests = [];
const externalRequests = [];
await context.route('**/*', async route => {
  const requestURL = new URL(route.request().url());
  if (requestURL.origin !== origin) {
    externalRequests.push(requestURL.href);
    return route.abort();
  }
  return route.continue();
});
page.on('pageerror', error => pageErrors.push(error.message));
page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('requestfailed', request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText || 'unknown' }));

await page.route('**/api/**', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== origin) {
    await route.abort();
    throw new Error('Unexpected external API request: ' + url.href);
  }
  const body = route.request().method() === 'POST'
    ? (route.request().postDataJSON() || {})
    : {};
  const respond = payload => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'cache-control': 'no-store' },
    body: JSON.stringify(payload),
  });

  if (url.pathname.endsWith('/api/submit-assessment') && body.action === 'exchange-dashboard-handoff') {
    calls.exchange += 1;
    assert.equal(body.handoff_code, handoffToken);
    return respond({
      ok: true,
      session_token: handoffToken,
      identity: {
        taster_id: identity.taster_id,
        name: identity.name,
        role: identity.role,
        experience: identity.experience,
      },
    });
  }
  if (url.pathname.endsWith('/api/submit-assessment') && body.action === 'verify-handoff') {
    calls.verify += 1;
    assert.equal(body.handoff_token, handoffToken);
    return respond({
      ok: true,
      identity: {
        taster_id: identity.taster_id,
        name: identity.name,
        role: identity.role,
        experience: identity.experience,
      },
    });
  }
  if (url.pathname.endsWith('/api/assessment-progress') && body.action === 'restore') {
    calls.restore += 1;
    assert.equal(body.taster_id, identity.taster_id);
    return respond({
      ok: true,
      progress: saved.current_question > 0 ? {
        status: 'in_progress',
        session_id: sessionId,
        resume_token: resumeToken,
        answers: { ...saved.answers },
        timings: [...saved.timings],
        current_question: saved.current_question,
        experience: identity.experience,
      } : null,
      completed_assessment: null,
    });
  }
  if (url.pathname.endsWith('/api/assessment-progress') && body.action === 'save') {
    calls.save += 1;
    assert.equal(body.handoff_token, handoffToken);
    assert.equal(body.taster_id, identity.taster_id);
    assert.match(body.session_id || '', /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      'application must create a valid progress-session UUID');
    if (sessionId === null) sessionId = body.session_id;
    assert.equal(body.session_id, sessionId, 'the same progress session must be used for subsequent saves');
    assert.ok(body.answers && typeof body.answers === 'object');
    saved.answers = { ...body.answers };
    saved.timings = Array.isArray(body.timings) ? [...body.timings] : [];
    saved.current_question = body.current_question;
    return respond({ ok: true, status: 'in_progress', resume_token: resumeToken });
  }
  if (url.pathname.endsWith('/api/assessment-progress') && body.action === 'complete') {
    calls.complete += 1;
    assert.equal(Object.keys(body.answers || {}).length, saved.current_question);
    return respond({ ok: true, status: 'completed', resume_token: resumeToken });
  }
  if (url.pathname.endsWith('/api/submit-assessment') && body.answers) {
    calls.score += 1;
    assert.equal(body.taster_id, identity.taster_id);
    return respond({
      ok: true,
      identity_hash: 'synthetic-identity-hash',
      report_token: 'synthetic-report-token',
      results: { valuIndex: 72, total_score: 72, designation: 'Emerging Force', desig: { name: 'Emerging Force' } },
    });
  }
  if (url.pathname.endsWith('/api/link-assessment-to-taster')) {
    calls.link += 1;
    assert.equal(body.taster_id, identity.taster_id);
    return respond({ ok: true, linked: true });
  }
  if (url.pathname.endsWith('/api/generate-and-send-report')) {
    calls.report += 1;
    return respond({ ok: true, reportReady: true });
  }
  await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Unexpected API route/action in isolated test.' }) });
});

try {
  await page.goto(baseURL + '/?full=1#handoff_code=' + encodeURIComponent(handoffToken), { waitUntil: 'domcontentloaded' });
  try {
    // The current assessment UI uses an inline "Checking your saved progress"
    // status rather than a dedicated "Verifying your account" heading.
    // Wait for the real answer controls, then assert the authentication and
    // restore requests completed against the intercepted API.
    await page.locator('.valu-option').first().waitFor({ state: 'visible', timeout: 15000 });
  } catch (error) {
    const diagnostic = {
      url: page.url(),
      body: await page.locator('body').innerText().catch(() => '<body unavailable>'),
      session: await page.evaluate(() => sessionStorage.getItem('valu-handoff-session')).catch(() => '<session unavailable>'),
      calls,
      pageErrors,
      consoleErrors,
      failedRequests,
      externalRequests,
    };
    throw new Error('Full VALU answer controls did not render. ' + JSON.stringify(diagnostic) + ' Original: ' + error.message);
  }
  assert.equal(calls.exchange, 1, 'dashboard handoff code must be exchanged for an authenticated session');
  assert.equal(calls.restore, 1, 'authenticated server progress must be restored before answering');

  // Save one response, require an explicit server acknowledgement, then reload.
  await page.locator('.valu-option').first().click();
  await page.getByRole('status').filter({ hasText: 'YOUR RESPONSES ARE SAVED TO YOUR ACCOUNT' }).waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(Object.keys(saved.answers).length, 1, 'first answer must be persisted by the mocked server');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.valu-option').first().waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(calls.verify, 1, 'refresh must revalidate the session token with the server');
  assert.equal(calls.restore, 2, 'refresh must perform an authenticated server restore');
  assert.equal(Object.keys(saved.answers).length, 1, 'resume must retain the saved answer');
  assert.equal(Number(await page.locator('[role="progressbar"]').getAttribute('aria-valuenow')) > 0, true,
    'resumed progress must be reflected in the UI');

  // Complete the remaining instrument using the real question and answer UI.
  let interactions = 0;
  while (await page.locator('.vi-submit-morph').count() === 0) {
    await page.locator('.valu-option').first().click();
    interactions += 1;
    if (interactions > 70) throw new Error('Assessment did not reach its submit state within the expected question limit.');
    await page.locator('.valu-option').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  }
  await page.getByRole('button', { name: /SUBMIT VALU INDEX/i }).waitFor({ state: 'visible' });
  assert.equal(Object.keys(saved.answers).length, 58, 'the complete Full VALU instrument must persist all 58 answers');
  await page.getByRole('status').filter({ hasText: 'YOUR RESPONSES ARE SAVED TO YOUR ACCOUNT' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByRole('button', { name: /SUBMIT VALU INDEX/i }).click();
  await page.getByRole('heading', { name: /Your VALU Index is complete/i }).waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(calls.complete, 1, 'server-confirmed completion must be called once');
  assert.equal(calls.score, 1, 'scoring endpoint must be called once');
  assert.equal(calls.link, 1, 'assessment-to-Taster linking must be confirmed before results render');
  await page.getByText(/Your VALU report is ready/i).waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(calls.report, 1, 'report generation should start after result display');
  assert.equal(pageErrors.length, 0, pageErrors.join('; '));
  assert.deepEqual(externalRequests, [], 'isolated acceptance must not make external network requests');

  console.log(JSON.stringify({
    passed: true,
    environment: 'local Vite preview with intercepted API; no external requests',
    assertions: [
      'authenticated handoff verified using synthetic identity',
      'initial save required explicit server acknowledgement',
      'refresh restored server-persisted answer',
      '58 Full VALU answers persisted independently',
      'completion, scoring and Taster linking confirmed before result display',
      'report generation initiated after result display',
    ],
    calls,
    answerCount: Object.keys(saved.answers).length,
    browserErrors: pageErrors,
    consoleErrors,
    failedRequests,
    blockedExternalRequests: externalRequests,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
