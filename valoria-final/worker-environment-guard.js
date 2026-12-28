'use strict'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const GET_WRITE_PATHS = new Set([
  '/api/process-readiness-queue',
  '/api/sweep-unsent-reports',
  '/api/assessment-progress',
])

function value(env, key) {
  return env?.[key] ?? process.env[key]
}

export function projectRef(url) {
  if (typeof url !== 'string' || !url) return null
  try {
    const host = new URL(url).hostname
    const match = host.match(/^([a-z0-9]{20})\.supabase\.(?:co|in)$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export function decideWriteAllowed(env = {}) {
  const runtime = String(value(env, 'VALU_RUNTIME_ENV') || '').trim().toLowerCase()
  const target = projectRef(value(env, 'SUPABASE_URL') || value(env, 'VITE_SUPABASE_URL'))
  const production = String(value(env, 'VALU_PRODUCTION_SUPABASE_PROJECT_REF') || '').trim().toLowerCase()
  const staging = String(value(env, 'VALU_STAGING_SUPABASE_PROJECT_REF') || '').trim().toLowerCase()
  const expected = String(value(env, 'VALU_EXPECTED_SUPABASE_PROJECT_REF') || '').trim().toLowerCase()

  if (!production) return { allowed: false, reason: 'Production Supabase project is not declared.' }
  if (!target) return { allowed: false, reason: 'Runtime Supabase URL does not identify a valid project.' }

  if (runtime === 'production') {
    if (expected !== production || target !== production) {
      return { allowed: false, reason: 'Production runtime and Supabase target do not match the declared production project.' }
    }
    return { allowed: true, reason: 'production project verified' }
  }

  if (runtime === 'staging') {
    if (!staging || staging === production || expected !== staging || target !== staging) {
      return { allowed: false, reason: 'Staging runtime and Supabase target do not match the declared staging project.' }
    }
    return { allowed: true, reason: 'staging project verified' }
  }

  if (!runtime && value(env, 'VALU_ALLOW_LOCAL_PRIVILEGED_WRITES') === 'true') {
    if (!staging || staging === production || expected !== staging || target !== staging) {
      return { allowed: false, reason: 'Local privileged writes require explicit opt-in and the declared staging project.' }
    }
    return { allowed: true, reason: 'local staging project explicitly enabled' }
  }

  return { allowed: false, reason: 'Unrecognized or non-write-enabled runtime; privileged writes are disabled.' }
}

export function blockedWrite(request, env = {}) {
  const method = String(request?.method || 'GET').toUpperCase()
  const pathname = new URL(request.url).pathname
  const writes = MUTATING_METHODS.has(method) || (method === 'GET' && GET_WRITE_PATHS.has(pathname))
  if (!writes) return null

  const decision = decideWriteAllowed(env)
  if (decision.allowed) return null
  return {
    status: 503,
    body: { error: 'This operation is temporarily unavailable in the current environment.' },
    reason: decision.reason,
  }
}

export { GET_WRITE_PATHS }
export default { blockedWrite, decideWriteAllowed, projectRef, GET_WRITE_PATHS }
