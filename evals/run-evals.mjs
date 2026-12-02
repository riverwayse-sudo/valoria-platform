import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const command = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const scenarios = [
  { id: 'PLATFORM-AUTH-001', requirement: 'FR-001, FR-002', path: 'src/__tests__/10_create_account_existing_email.test.js' },
  { id: 'PLATFORM-TASTER-002', requirement: 'FR-003', path: 'src/__tests__/05_taster_separation.test.js' },
  { id: 'PLATFORM-TASTER-003', requirement: 'FR-003, FR-005', path: 'src/__tests__/13_nine_question_taster_submission_contract.test.js' },
  { id: 'PLATFORM-RESUME-004', requirement: 'FR-004, FR-006', path: 'src/__tests__/48_submit_assessment_recovery.test.js' },
  { id: 'PLATFORM-SCORING-005', requirement: 'FR-007, FR-008', path: 'src/__tests__/01_scoring_engine.test.js' },
  { id: 'PLATFORM-MARKETPLACE-006', requirement: 'FR-009, FR-010', path: 'src/__tests__/07_marketplace_lifecycle.test.js' },
  { id: 'PLATFORM-SECURITY-007', requirement: 'FR-011, FR-012', path: 'src/__tests__/05_api_security_contract.test.js' },
]

const startedAt = new Date().toISOString()
const results = []
for (const scenario of scenarios) {
  const args = ['test', '--', '--runInBand', '--runTestsByPath', scenario.path]
  const run = spawnSync(command, args, { cwd: process.cwd(), encoding: 'utf8', shell: process.platform === 'win32' })
  results.push({
    ...scenario,
    status: run.status === 0 ? 'passed' : 'failed',
    exitCode: run.status ?? 1,
    stdout: run.stdout || '',
    stderr: run.stderr || '',
  })
}
const workerArgs = ['--test', './worker-tests/cloudflare-worker.node.mjs']
const worker = spawnSync(process.execPath, workerArgs, { cwd: process.cwd(), encoding: 'utf8' })
results.push({
  id: 'PLATFORM-WORKER-008',
  requirement: 'FR-001, FR-011, FR-013',
  path: 'worker-tests/cloudflare-worker.node.mjs',
  status: worker.status === 0 ? 'passed' : 'failed',
  exitCode: worker.status ?? 1,
  stdout: worker.stdout || '',
  stderr: worker.stderr || '',
})
const report = {
  suite: 'Valoria assessment lifecycle deterministic evaluations',
  startedAt,
  completedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || process.env.GIT_COMMIT || 'local-unrecorded',
  scenarios: results,
  passed: results.filter(item => item.status === 'passed').length,
  failed: results.filter(item => item.status !== 'passed').length,
}
const output = resolve('artifacts/evals/platform-evals.json')
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
for (const item of results) {
  process.stdout.write(`[${item.status.toUpperCase()}] ${item.id} — ${item.requirement}\n`)
  if (item.status !== 'passed') process.stderr.write(item.stderr || item.stdout)
}
process.stdout.write(`\nEvaluation report: ${output}\n`)
process.exitCode = report.failed ? 1 : 0
