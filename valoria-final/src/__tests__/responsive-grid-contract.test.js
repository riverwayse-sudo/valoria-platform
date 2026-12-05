import fs from 'node:fs'
import path from 'node:path'

const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8')

describe('Valoria assessment responsive grid contract', () => {
  test('assessment app loads the shared grid stylesheet', () => {
    expect(read('src/main.jsx')).toContain("import './responsive-grid.css'")
  })

  test('grid uses 12, 8 and 4 columns with measured gutters and margins', () => {
    const css = read('src/responsive-grid.css')
    expect(css).toContain('--vi-grid-max-width:1320px')
    expect(css).toContain('--vi-grid-columns:12')
    expect(css).toContain('--vi-grid-columns:8')
    expect(css).toContain('--vi-grid-columns:4')
    expect(css).toContain('--vi-grid-margin:40px')
    expect(css).toContain('--vi-grid-gutter:24px')
  })

  test('Taster forms use responsive field columns while assessment reading width stays controlled', () => {
    const css = read('src/responsive-grid.css')
    const gate = read('src/VALUIndexV4GateNext.jsx')
    const audit = read('scripts/assessment-design-browser-audit.mjs')
    expect(css).toContain('grid-template-columns:repeat(12,minmax(0,1fr))!important')
    expect(css).toContain('grid-column:span 6')
    expect(css).toContain('width:min(100%,760px)')
    expect(css).toContain('.assessment-nav-inner{')
    expect(gate).toContain('maxWidth:1320')
    expect(gate).toContain('var(--vi-grid-margin,40px)')
    expect(audit).toContain("process.env.STAGING_ASSESSMENT_URL || 'https://assessment-staging.valoriainstitute.com'")
    expect(audit).toContain('Assessment design audit is staging-only.')
    expect(audit).toContain("environment: 'Cloudflare staging only'")
  })
})
