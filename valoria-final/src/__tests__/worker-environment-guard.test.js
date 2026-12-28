'use strict'

const guard = require('../../worker-environment-guard.js')
const PROD = 'sbkgpisgkuhbalsxqkdr'
const STAGE = 'yccxgjdqworgcbircnvn'

function config(overrides = {}) {
  return {
    VALU_RUNTIME_ENV: 'production',
    VALU_EXPECTED_SUPABASE_PROJECT_REF: PROD,
    VALU_PRODUCTION_SUPABASE_PROJECT_REF: PROD,
    VALU_STAGING_SUPABASE_PROJECT_REF: STAGE,
    SUPABASE_URL: `https://${PROD}.supabase.co`,
    ...overrides,
  }
}

describe('assessment Worker environment write guard', () => {
  test('allows only a production runtime targeting the declared production project', () => {
    expect(guard.decideWriteAllowed(config()).allowed).toBe(true)
  })

  test('allows staging only when target and expected project are the distinct staging project', () => {
    expect(guard.decideWriteAllowed(config({
      VALU_RUNTIME_ENV: 'staging',
      VALU_EXPECTED_SUPABASE_PROJECT_REF: STAGE,
      SUPABASE_URL: `https://${STAGE}.supabase.co`,
    })).allowed).toBe(true)
  })

  test.each([
    ['unknown runtime', { VALU_RUNTIME_ENV: 'preview' }],
    ['missing production declaration', { VALU_PRODUCTION_SUPABASE_PROJECT_REF: '' }],
    ['production target mismatch', { SUPABASE_URL: `https://${STAGE}.supabase.co` }],
    ['staging expected target mismatch', {
      VALU_RUNTIME_ENV: 'staging',
      VALU_EXPECTED_SUPABASE_PROJECT_REF: PROD,
      SUPABASE_URL: `https://${PROD}.supabase.co`,
    }],
    ['unidentified runtime', { VALU_RUNTIME_ENV: '' }],
  ])('refuses %s', (_label, overrides) => {
    expect(guard.decideWriteAllowed(config(overrides)).allowed).toBe(false)
  })

  test('local write opt-in can target staging only', () => {
    const local = config({
      VALU_RUNTIME_ENV: '',
      VALU_EXPECTED_SUPABASE_PROJECT_REF: STAGE,
      SUPABASE_URL: `https://${STAGE}.supabase.co`,
      VALU_ALLOW_LOCAL_PRIVILEGED_WRITES: 'true',
    })
    expect(guard.decideWriteAllowed(local).allowed).toBe(true)
    expect(guard.decideWriteAllowed({ ...local, VALU_ALLOW_LOCAL_PRIVILEGED_WRITES: 'false' }).allowed).toBe(false)
  })

  test('guards declared write methods and scheduled GET writers but leaves read-only methods alone', () => {
    const post = guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/submit-assessment', { method: 'POST' }), config({ VALU_RUNTIME_ENV: 'preview' }))
    expect(post.status).toBe(503)
    const cron = guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/process-readiness-queue'), config({ VALU_RUNTIME_ENV: 'preview' }))
    expect(cron.status).toBe(503)
    const sweep = guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/sweep-unsent-reports', { method: 'POST' }), config({ VALU_RUNTIME_ENV: 'preview' }))
    expect(sweep.status).toBe(503)
    expect(guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/system-status'), config({ VALU_RUNTIME_ENV: 'preview' }))).toBeNull()
    expect(guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/system-status', { method: 'POST' }), config({ VALU_RUNTIME_ENV: 'preview' }))).toBeNull()
  })

  test.each([
    '/api/finalize-report',
    '/api/send-email',
    '/api/resend-confirmation',
    '/api/send-profile-reminder',
  ])('environment guard protects %s', (pathname) => {
    const result = guard.blockedWrite(
      new Request(`https://assessment.valoriainstitute.com${pathname}`, { method: 'POST' }),
      config({ VALU_RUNTIME_ENV: 'preview' }),
    )
    expect(result.status).toBe(503)
  })

  test('refusal body does not disclose database identifiers', () => {
    const result = guard.blockedWrite(new Request('https://assessment.valoriainstitute.com/api/submit-assessment', { method: 'POST' }), config({ VALU_RUNTIME_ENV: 'preview' }))
    expect(JSON.stringify(result.body)).not.toContain(PROD)
    expect(JSON.stringify(result.body)).not.toContain(STAGE)
  })
})
