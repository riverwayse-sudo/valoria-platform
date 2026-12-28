// api/submit-assessment.js
// Server-authoritative assessment submission. The browser may submit answers
// and presentation mappings, but it may not invent score-bearing options.
// The canonical question bank remains the source of truth for scoring.

import { computeResults } from '../src/scoringEngine.js';
import { canonicalDesignationName } from './_canonicalDesignation.js';
import { QUESTIONS } from '../src/questions.js';
import { verifyValuHandoffTokenEdge } from '../lib/valu-handoff-token-edge.js';
import { createHash, createHmac, randomBytes } from 'node:crypto';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAX_NAME_LENGTH = 200;
const MAX_ROLE_LENGTH = 160;
const MAX_TIMINGS_LENGTH = QUESTIONS.length;
const FULL_ASSESSMENT_VERSION = "FULL_VALU_V2_SEPARATE_TASTER";
const MAX_SHUFFLE_KEYS = QUESTIONS.length;
const EXPERIENCE_BANDS = new Set(['0-3', '4-8', '9-15', '15+']);
function normalizeExperienceBand(value) {
  // Older account-registration forms stored 16+; the assessment contract uses 15+.
  return value === '16+' ? '15+' : value;
}
const RATE_LIMIT = 10;
const RATE_WINDOW_SECONDS = 60 * 60;

function json(res, status, data) {
  res.status(status).setHeader('Cache-Control', 'no-store');
  return res.json(data);
}
function isPlainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function optionKey(option) {
  if (!option || typeof option !== 'object') return null;
  return JSON.stringify({ text: option.text ?? option.label ?? null, score: option.score ?? null });
}
function validateShuffleMap(shuffleMap) {
  if (!isPlainObject(shuffleMap)) return false;
  for (let idx = 0; idx < QUESTIONS.length; idx += 1) {
    const question = QUESTIONS[idx], mapped = shuffleMap[idx];
    if (mapped === undefined) continue;
    if (!Array.isArray(mapped) || mapped.length !== question.options.length) return false;
    const canonical = question.options.map(optionKey).sort();
    const submitted = mapped.map(optionKey).sort();
    if (canonical.length !== submitted.length) return false;
    for (let i = 0; i < canonical.length; i += 1) if (canonical[i] !== submitted[i]) return false;
  }
  return true;
}
function validateAnswers(answers) {
  if (!isPlainObject(answers) || Object.keys(answers).length !== QUESTIONS.length) return false;
  return QUESTIONS.every((question, idx) => {
    const value = answers[idx];
    return Number.isInteger(value) && value >= 0 && value < question.options.length;
  });
}
async function consumeRateLimit(ip) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/consume_rate_limit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    body: JSON.stringify({ p_rate_key: `assessment-submit:${ip}`, p_limit: RATE_LIMIT, p_window_seconds: RATE_WINDOW_SECONDS }),
  });
  if (!response.ok) throw new Error(`rate-limit:${response.status}`);
  const result = await response.json();
  return Array.isArray(result) ? result[0] : result;
}

async function findExistingAssessment(tasterId) {
  const params = new URLSearchParams({
    taster_id: `eq.${tasterId}`,
    select: 'id,user_id,taster_id,identity_hash,assessment_version,total_score,designation,cluster_scores,skill_scores,completed_at,report_token',
    limit: '1',
  });
  const response = await fetch(`${SUPABASE_URL}/rest/v1/valu_assessments?${params}`, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  if (!response.ok) throw new Error('Could not verify an existing assessment.');
  return (await response.json())?.[0] || null;
}
function createAssessmentIdentityHash() {
  // identity_hash is a globally unique opaque assessment reference. The
  // participant's name and role are checked directly against the Taster snapshot.
  return `fp_${randomBytes(32).toString('hex')}`;
}
function existingResults(assessment) {
  const designation = canonicalDesignationName(assessment.total_score);
  return {
    valuIndex: assessment.total_score,
    // Stored labels may predate the canonical v4 bands. Recompute from the
    // authoritative points contract so an idempotent retry cannot revive them.
    desig: designation ? { name: designation } : null,
    clusterScores: assessment.cluster_scores || {},
    skillScores: assessment.skill_scores || {},
  };
}
function tasterIdFromSignedTokenCandidate(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0]) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const value = payload?.taster_id;
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
      ? value : null;
  } catch {
    return null;
  }
}

function createAssessmentSessionToken(userId, tasterId, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = {
    v: 1,
    typ: 'assessment_session',
    aud: 'valu-full-assessment',
    sub: userId,
    taster_id: tasterId,
    iat: nowSeconds,
    exp: nowSeconds + 4 * 60 * 60,
    jti: randomBytes(16).toString('base64url'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', SERVICE_ROLE_KEY).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

async function exchangeDashboardHandoff(body, res) {
  const code = body?.handoff_code;
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(code)) {
    return json(res, 401, { ok: false, error: 'The dashboard handoff is missing or invalid.' });
  }
  const tokenHash = createHash('sha256').update(code).digest('hex');
  const now = new Date().toISOString();
  const headers = { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
  const lookup = new URLSearchParams({
    token: `eq.${tokenHash}`,
    entry_point: 'eq.dashboard_assessment',
    target_stage: 'eq.assess',
    used_at: 'is.null',
    expires_at: `gt.${now}`,
    select: 'id,user_id,source_id,expires_at',
    limit: '1',
  });
  const linkResponse = await fetch(`${SUPABASE_URL}/rest/v1/valoria_reentry_links?${lookup}`, { headers, cache: 'no-store' });
  if (!linkResponse.ok) {
    const diagnostic = await linkResponse.text().catch(() => '');
    // Record only the upstream status and bounded error text. Never log the
    // handoff code, its hash, account ID, snapshot ID, or participant data.
    console.error('dashboard handoff lookup failed', {
      status: linkResponse.status,
      response: diagnostic.slice(0, 500),
      supabaseConfigured: Boolean(SUPABASE_URL),
      serviceRoleConfigured: Boolean(SERVICE_ROLE_KEY),
    });
    return json(res, 502, { ok: false, error: 'Could not verify dashboard access. Please return to your dashboard.' });
  }
  const link = (await linkResponse.json())?.[0];
  if (!link?.user_id || !link?.source_id) return json(res, 401, { ok: false, error: 'This dashboard handoff has expired or has already been used.' });

  const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!validUuid.test(link.source_id)) return json(res, 401, { ok: false, error: 'The dashboard handoff is invalid.' });

  const tasterParams = new URLSearchParams({
    id: `eq.${link.source_id}`,
    select: 'id,user_id,name,role,experience,completed_at',
    limit: '1',
  });
  const tasterResponse = await fetch(`${SUPABASE_URL}/rest/v1/taster_sessions?${tasterParams}`, { headers, cache: 'no-store' });
  if (!tasterResponse.ok) return json(res, 502, { ok: false, error: 'Could not verify your saved VALU Index Taster.' });
  const taster = (await tasterResponse.json())?.[0];
  if (!taster?.completed_at || taster.user_id !== link.user_id) {
    return json(res, 403, { ok: false, error: 'This snapshot is not linked to the dashboard account.' });
  }

  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${link.user_id}`, { headers, cache: 'no-store' });
  if (!userResponse.ok) return json(res, 502, { ok: false, error: 'Could not verify your Valoria account.' });
  const user = await userResponse.json();
  if (!user.email_confirmed_at) return json(res, 403, { ok: false, error: 'Confirm your Valoria account email before continuing.' });

  const existingAssessmentParams = new URLSearchParams({
    or: `(user_id.eq.${link.user_id},taster_id.eq.${taster.id})`,
    completed_at: 'not.is.null',
    assessment_version: `eq.${FULL_ASSESSMENT_VERSION}`,
    select: 'id',
    limit: '1',
  });
  const existingAssessmentResponse = await fetch(`${SUPABASE_URL}/rest/v1/valu_assessments?${existingAssessmentParams}`, { headers, cache: 'no-store' });
  if (!existingAssessmentResponse.ok) return json(res, 502, { ok: false, error: 'Could not verify your VALU Index status.' });
  if ((await existingAssessmentResponse.json())?.length) {
    return json(res, 409, { ok: false, error: 'Your full VALU Index is already complete. Return to your dashboard to view your results.' });
  }

  // Atomic compare-and-set: exactly one request can consume this handoff code.
  const consumeParams = new URLSearchParams({
    id: `eq.${link.id}`,
    used_at: 'is.null',
    expires_at: `gt.${now}`,
  });
  const consumeResponse = await fetch(`${SUPABASE_URL}/rest/v1/valoria_reentry_links?${consumeParams}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({ used_at: now }),
    cache: 'no-store',
  });
  if (!consumeResponse.ok) return json(res, 502, { ok: false, error: 'Could not securely activate this assessment session.' });
  const consumed = await consumeResponse.json();
  if (!Array.isArray(consumed) || consumed.length !== 1) {
    return json(res, 409, { ok: false, error: 'This dashboard handoff has already been used. Return to your dashboard to open a new session.' });
  }

  const sessionToken = createAssessmentSessionToken(link.user_id, taster.id);
  return json(res, 200, {
    ok: true,
    session_token: sessionToken,
    identity: { taster_id: taster.id, name: taster.name || '', role: taster.role || '', experience: taster.experience || '' },
  });
}

function createTasterStartSessionToken(userId, email, displayName, role, experience, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = {
    v: 1,
    typ: 'taster_start_session',
    aud: 'valu-taster-start',
    sub: userId,
    email: String(email || '').trim().toLowerCase(),
    display_name: String(displayName || '').trim().slice(0, MAX_NAME_LENGTH),
    role: String(role || '').trim().slice(0, MAX_ROLE_LENGTH),
    experience: String(experience || '').trim(),
    privacy_acknowledged: true,
    iat: nowSeconds,
    exp: nowSeconds + 4 * 60 * 60,
    jti: randomBytes(16).toString('base64url'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', SERVICE_ROLE_KEY).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

async function exchangeTasterStartHandoff(body, res) {
  const code = body?.handoff_code;
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(code)) {
    return json(res, 401, { ok: false, error: 'The taster-start handoff is missing or invalid.' });
  }
  const tokenHash = createHash('sha256').update(code).digest('hex');
  const now = new Date().toISOString();
  const headers = { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
  const lookup = new URLSearchParams({
    token: `eq.${tokenHash}`,
    entry_point: 'eq.taster_start',
    target_stage: 'eq.taster',
    used_at: 'is.null',
    expires_at: `gt.${now}`,
    select: 'id,user_id,expires_at',
    limit: '1',
  });
  const response = await fetch(`${SUPABASE_URL}/rest/v1/valoria_reentry_links?${lookup}`, { headers, cache: 'no-store' });
  if (!response.ok) return json(res, 502, { ok: false, error: 'Could not verify your account handoff. Please return to Valoria and try again.' });
  const link = (await response.json())?.[0];
  if (!link?.id || !link?.user_id) return json(res, 401, { ok: false, error: 'This taster-start link has expired or has already been used.' });

  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${link.user_id}`, { headers, cache: 'no-store' });
  if (!userResponse.ok) return json(res, 502, { ok: false, error: 'Could not verify your Valoria account.' });
  const user = await userResponse.json();
  const accountMetadata = user.app_metadata || {};
  const role = String(accountMetadata.role || '').trim();
  const experience = normalizeExperienceBand(String(accountMetadata.experience || '').trim());
  // This handoff is intentionally Taster-scoped: the account is created at
  // registration but email confirmation is deferred until the Taster is complete.
  // Dashboard and full-assessment handoffs retain their separate confirmed-email
  // checks; do not copy this exception into those authorization paths.
  if (!user?.email || accountMetadata.valu_taster_signup !== true ||
      !role || !EXPERIENCE_BANDS.has(experience) || accountMetadata.privacy_acknowledged !== true) {
    return json(res, 403, { ok: false, error: 'Your Valoria Taster registration could not be verified.' });
  }

  const consumeParams = new URLSearchParams({
    id: `eq.${link.id}`,
    used_at: 'is.null',
    expires_at: `gt.${now}`,
  });
  const consumedResponse = await fetch(`${SUPABASE_URL}/rest/v1/valoria_reentry_links?${consumeParams}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({ used_at: now }),
    cache: 'no-store',
  });
  if (!consumedResponse.ok) return json(res, 502, { ok: false, error: 'Could not securely activate your taster session.' });
  const consumed = await consumedResponse.json();
  if (!Array.isArray(consumed) || consumed.length !== 1) {
    return json(res, 409, { ok: false, error: 'This taster-start link has already been used. Return to Valoria to open a fresh session.' });
  }

  const sessionToken = createTasterStartSessionToken(
    user.id,
    user.email,
    user.user_metadata?.display_name || user.user_metadata?.full_name || '',
    role,
    experience
  );
  return json(res, 200, {
    ok: true,
    session_token: sessionToken,
    identity: {
      email: String(user.email).trim().toLowerCase(),
      display_name: String(user.user_metadata?.display_name || user.user_metadata?.full_name || '').trim(),
      role,
      experience,
      privacy_acknowledged: true,
    },
  });
}

async function verifyHandoffRequest(body, res) {
  // The signed token is the only identity-bearing handoff value. Its payload
  // supplies an untrusted lookup key that is authenticated before data is returned.
  const token = body?.handoff_token;
  const tasterId = tasterIdFromSignedTokenCandidate(token);
  if (!tasterId) return json(res, 401, { ok: false, error: 'The secure assessment handoff is missing or invalid.' });
  if (body?.taster_id && body.taster_id !== tasterId) {
    return json(res, 403, { ok: false, error: 'The secure handoff does not match the requested snapshot.' });
  }
  const handoff = await verifyValuHandoffTokenEdge(body?.handoff_token, tasterId, reason => {
    console.warn('[submit-assessment] handoff rejected', { action: 'verify-handoff', reason });
  });
  if (!handoff) return json(res, 401, { ok: false, error: 'The secure assessment handoff is missing or expired.' });

  const headers = { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` };
  const params = new URLSearchParams({ id: `eq.${tasterId}`, select: 'id,user_id,name,role,experience,completed_at', limit: '1' });
  const tasterRes = await fetch(`${SUPABASE_URL}/rest/v1/taster_sessions?${params}`, { headers });
  if (!tasterRes.ok) return json(res, 502, { ok: false, error: 'Could not verify the VALU Index Taster.' });
  const taster = (await tasterRes.json())?.[0];
  if (!taster) return json(res, 404, { ok: false, error: 'VALU Index Taster record not found.' });
  if (!taster.completed_at) return json(res, 409, { ok: false, error: 'Complete the VALU Index Taster first.' });
  if (taster.user_id !== handoff.sub) return json(res, 403, { ok: false, error: 'This handoff does not match the snapshot owner.' });
  const normalise = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if ((body?.name && normalise(taster.name) !== normalise(body.name))
    || (body?.role && normalise(taster.role) !== normalise(body.role))) {
    return json(res, 403, { ok: false, error: 'The assessment identity does not match the saved snapshot.' });
  }

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${handoff.sub}`, { headers });
  if (!userRes.ok) return json(res, 502, { ok: false, error: 'Could not verify the Valoria account.' });
  const user = await userRes.json();
  if (!user.email_confirmed_at) return json(res, 403, { ok: false, error: 'Confirm your Valoria account email before continuing.' });
  return json(res, 200, {
    ok: true,
    expires_at: handoff.exp,
    identity: { taster_id: taster.id, name: taster.name || '', role: taster.role || '', experience: taster.experience || '' },
  });
}

const ALLOWED_ORIGINS = new Set([
  'https://valoriainstitute.com',
  'https://www.valoriainstitute.com',
  'https://staging.valoriainstitute.com',
  'https://assessment-staging.valoriainstitute.com',
  'https://assessment.valoriainstitute.com',
  'https://valoria-assessment.riverwayse.workers.dev',
]);

function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (typeof origin === 'string' && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Idempotency-Key');
    res.setHeader('Access-Control-Max-Age', '600');
    return true;
  }
  return false;
}

export default async function handler(req, res) {
  const originAllowed = applyCors(req, res);
  if (req.method === 'OPTIONS') {
    if (!originAllowed) return json(res, 403, { error: 'Origin not allowed.' });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(204).end();
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!originAllowed && req.headers.origin) return json(res, 403, { error: 'Origin not allowed.' });
  if (!SERVICE_ROLE_KEY || !SUPABASE_URL) {
    console.error('submit-assessment: missing Supabase server configuration');
    return json(res, 500, { error: 'Server misconfigured.' });
  }

  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const body = req.body || {};

  // Dashboard handoffs are protected by a 256-bit random code, a 60-second
  // expiry, and an atomic single-use database consume. Keep this exchange
  // independent of the shared submission rate-limit RPC: an outage in that
  // auxiliary limiter must not prevent an authenticated participant from
  // opening saved questions. The normal assessment submission path remains
  // rate-limited below.
  if (body.action === 'exchange-taster-start-handoff') {
    try {
      return await exchangeTasterStartHandoff(body, res);
    } catch (error) {
      console.error('submit-assessment: taster-start handoff exchange failed', error?.message || error);
      return json(res, 503, { ok: false, error: 'Secure taster access is temporarily unavailable. Return to Valoria and try again.' });
    }
  }

  if (body.action === 'exchange-dashboard-handoff') {
    try {
      return await exchangeDashboardHandoff(body, res);
    } catch (error) {
      console.error('submit-assessment: dashboard handoff exchange failed', error?.message || error);
      return json(res, 503, { ok: false, error: 'Secure assessment access is temporarily unavailable. Return to your dashboard and try again.' });
    }
  }

  try {
    const limit = await consumeRateLimit(ip);
    if (!limit?.allowed) {
      if (limit?.retry_after_seconds) res.setHeader('Retry-After', String(limit.retry_after_seconds));
      return json(res, 429, { error: 'Too many assessment submissions. Please try again later.' });
    }
  } catch (err) {
    console.error('submit-assessment: shared rate limiter failed', err?.message || err);
    return json(res, 503, { error: 'The assessment service is temporarily unavailable. Please try again shortly.' });
  }
  if (body.action === 'verify-handoff') return verifyHandoffRequest(body, res);
  const { name, role, experience, answers, timings, shuffleMap, taster_id: tasterId, handoff_token: handoffToken } = body;
  if (typeof tasterId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tasterId)) {
    return json(res, 400, { error: 'Open the full VALU Index from your completed VALU Index Taster. A valid snapshot reference is required.' });
  }
  const handoff = await verifyValuHandoffTokenEdge(handoffToken, tasterId, reason => {
    console.warn('[submit-assessment] handoff rejected', { action: 'submit', reason });
  });
  if (!handoff) return json(res, 401, { error: 'Your secure VALU handoff is missing or expired. Return to your Valoria account and reopen the assessment.' });
  if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME_LENGTH) return json(res, 400, { error: 'Name is required and must be 200 characters or fewer.' });
  if (typeof role !== 'string' || !role.trim() || role.trim().length > MAX_ROLE_LENGTH) return json(res, 400, { error: 'Role is required and must be 160 characters or fewer.' });
  if (!EXPERIENCE_BANDS.has(experience)) return json(res, 400, { error: 'Select a valid experience band.' });
  // The formal instrument is independent: every submission must contain all
  // 58 formal answers. No answer is read from or copied from the taster record.
  if (!validateAnswers(answers)) {
    return json(res, 400, { error: 'Complete the full VALU Index before submitting.' });
  }
  // Each formal question has its own timing record. Timings are diagnostics,
  // never score inputs.
  if (!Array.isArray(timings) || timings.length < 1 || timings.length > MAX_TIMINGS_LENGTH || timings.some(value => !Number.isFinite(value) || value < 0 || value > 86_400_000)) return json(res, 400, { error: 'Invalid formal assessment timings.' });
  if (!validateShuffleMap(shuffleMap) || Object.keys(shuffleMap).length > MAX_SHUFFLE_KEYS) return json(res, 400, { error: 'Invalid assessment presentation mapping.' });

  const completedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

  // Resolve the teaser/account server-side. The browser never supplies ownership
  // or email; this prevents a completed assessment from becoming an orphan.
  let taster = null;
  let resolvedUserId = null;
  let resolvedEmail = null;
  const tasterParams = new URLSearchParams({ id: `eq.${tasterId}`, select: 'id,user_id,name,role,completed_at', limit: '1' });
  const tasterRes = await fetch(`${SUPABASE_URL}/rest/v1/taster_sessions?${tasterParams}`, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  if (!tasterRes.ok) return json(res, 502, { error: 'Could not verify the VALU Index.' });
  taster = (await tasterRes.json())?.[0];
  if (!taster) return json(res, 404, { error: 'VALU Index Taster record not found. Return to the VALU Index Taster and complete it first.' });
  if (!taster.completed_at) return json(res, 409, { error: 'Complete the VALU Index Taster before starting the full VALU Index.' });
  if (!taster.user_id) return json(res, 409, { error: 'Sign in to your Valoria account and link your VALU Index Taster before starting the full VALU Index.' });
  if (taster.user_id !== handoff.sub) return json(res, 403, { error: 'This secure assessment handoff does not belong to the linked account.' });
  if (String(taster.name || '').trim().toLowerCase() !== name.trim().toLowerCase() ||
      String(taster.role || '').trim().toLowerCase() !== role.trim().toLowerCase()) {
    return json(res, 403, { error: 'Your VALU Index Taster identity does not match this account.' });
  }
  resolvedUserId = taster.user_id;
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${resolvedUserId}`, {
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
  });
  if (!userRes.ok) return json(res, 502, { error: 'Could not verify the Valoria account.' });
  const user = await userRes.json();
  if (!user.email_confirmed_at) return json(res, 403, { error: 'Confirm your Valoria account email before submitting the full VALU Index.' });
  resolvedEmail = String(user.email || '').trim().toLowerCase() || null;

  // The taster record is used only to verify account ownership and journey
  // provenance. Its answer payload is deliberately never fetched or merged.
  const completeAnswers = answers;

  let results;
  try { results = computeResults(completeAnswers, timings, shuffleMap, QUESTIONS); }
  catch (err) { console.error('submit-assessment: scoring failed', err); return json(res, 400, { error: 'Could not score this submission.' }); }

  const assessmentIdentityHash = createAssessmentIdentityHash();
  const row = {
    name: name.trim(), role: role.trim(), experience,
    identity_hash: assessmentIdentityHash, total_score: results.valuIndex,
    designation: results.desig?.name || '', cluster_scores: results.clusterScores,
    skill_scores: results.skillScores, completed_at: completedAt, expires_at: expiresAt, ai_report: null,
    taster_id: tasterId, user_id: resolvedUserId, email: resolvedEmail,
    answers: completeAnswers, timings, shuffle_map: shuffleMap, assessment_version: FULL_ASSESSMENT_VERSION,
  };

  try {
    const existing = await findExistingAssessment(tasterId);
    if (existing) {
      if (existing.user_id !== resolvedUserId || existing.taster_id !== tasterId || !existing.completed_at) {
        return json(res, 409, { error: 'A full assessment already exists for this Taster snapshot, but its ownership or completion state needs manual review.' });
      }
      if (existing.assessment_version !== FULL_ASSESSMENT_VERSION) {
        return json(res, 409, { error: 'This Taster snapshot already has a full assessment under a different assessment version. Contact Valoria support before retrying.' });
      }
      return json(res, 200, { identity_hash: existing.identity_hash, report_token: existing.report_token, results: existingResults(existing), alreadyCompleted: true });
    }
  } catch (err) {
    console.error('submit-assessment: existing assessment check failed', err?.message || err);
    return json(res, 502, { error: 'Could not verify whether this assessment was already submitted.' });
  }

  // insertRes is declared outside the try because it is read after the block
  // closes: a const inside the block is not in scope at the `insertedRows` line.
  let insertRes;
  try {
    insertRes = await fetch(`${SUPABASE_URL}/rest/v1/valu_assessments?select=identity_hash,report_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, Prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    if (!insertRes.ok) {
      const err = await insertRes.text();
      console.error('submit-assessment: insert failed', insertRes.status, err);
      if (insertRes.status === 409) {
        try {
          const existing = await findExistingAssessment(tasterId);
          if (existing && existing.user_id === resolvedUserId && existing.taster_id === tasterId && existing.completed_at && existing.assessment_version === FULL_ASSESSMENT_VERSION) {
            return json(res, 200, { identity_hash: existing.identity_hash, report_token: existing.report_token, results: existingResults(existing), alreadyCompleted: true });
          }
        } catch (lookupError) {
          console.error('submit-assessment: duplicate recovery lookup failed', lookupError?.message || lookupError);
        }
        return json(res, 409, { error: 'A full assessment already exists for this Taster snapshot but could not be safely resumed. Contact Valoria support.' });
      }
      return json(res, 502, { error: 'Could not save your result. Please try again.' });
    }
  } catch (err) {
    console.error('submit-assessment: network error', err);
    return json(res, 502, { error: 'Could not save your result. Please try again.' });
  }

  const insertedRows = await insertRes.json().catch(() => []);
  const inserted = Array.isArray(insertedRows) ? insertedRows[0] : null;
  if (!inserted?.identity_hash || !/^fp_[a-z0-9]{1,128}$/i.test(inserted.identity_hash)) {
    console.error('submit-assessment: saved assessment did not return an opaque identity reference');
    return json(res, 502, { error: 'Your result was saved, but assessment access could not be confirmed. Please retry or contact support.' });
  }
  if (!inserted?.report_token) {
    console.error('submit-assessment: saved assessment did not return a report token');
    return json(res, 502, { error: 'Your result was saved, but report access could not be confirmed. Please retry or contact support.' });
  }
  return json(res, 200, { identity_hash: inserted.identity_hash, report_token: inserted.report_token, results });
}