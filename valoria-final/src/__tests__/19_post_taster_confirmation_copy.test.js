const fs = require('fs')
const path = require('path')

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

describe('account-first Taster confirmation handoff', () => {
  const gate = read('VALUIndexV4GateNext.jsx')
  const app = read('VALUIndexV4App.jsx')
  const journey = read('VALUAssessmentJourney.jsx')
  const full = read('FullVALUAssessment.jsx')

  test('new participants register before entering the Taster; legacy Taster-first remains recovery-only', () => {
    expect(app).toContain('if (legacyTasterFirst || hasSavedLegacyTaster)')
    expect(app).toContain('return <VALUIndexV4GateNext />')
    expect(gate).toContain("if(phase==='account-required')")
    expect(gate).toContain("if(phase==='registration')")
    expect(gate).toContain("if(phase==='intro')")
  })

  test('the completed Taster routes to email confirmation, not directly to the dashboard', () => {
    expect(gate).toContain('Your Valoria account is registered and your Taster is saved.')
    expect(gate).toContain('Confirm your email to activate your account')
    expect(gate).toContain('EMAIL CONFIRMATION')
    expect(gate).toContain('SAVE TASTER & CONTINUE TO EMAIL CONFIRMATION')
    expect(gate).not.toContain('Your account and email are already confirmed.')
    expect(gate).not.toContain('SAVE TASTER & CONTINUE TO DASHBOARD')
  })

  test('the visible journey orders email confirmation before dashboard and the separate full assessment', () => {
    const confirmation = journey.indexOf("{ key: 'confirmation', title: 'Confirm email'")
    const dashboard = journey.indexOf("{ key: 'dashboard', title: 'Dashboard'")
    const full = journey.indexOf("{ key: 'full', title: 'Full VALU Index'")
    expect(confirmation).toBeGreaterThan(-1)
    expect(dashboard).toBeGreaterThan(confirmation)
    expect(full).toBeGreaterThan(dashboard)
    expect(journey).toContain('TASTER COMPLETE · CONFIRM EMAIL TO CONTINUE')
  })

  test('the Taster and full assessment remain separate without exposing question-count labels', () => {
    expect(gate).toContain('TASTER')
    expect(gate).toContain('full VALU Index remains a separate next step')
    expect(app).toContain('if (full) return <FullVALUAssessment />;')
    expect(full).toContain('TOTAL_QUESTIONS')
    expect(gate).not.toMatch(/\\b(?:1|[0-9]+)\\s+of\\s+(?:9|58)\\b/i)
  })
})
