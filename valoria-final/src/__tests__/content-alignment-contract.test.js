import fs from 'node:fs'
import path from 'node:path'

const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8')

describe('Valoria assessment content alignment contract', () => {
  test('assessment questions retain a controlled reading measure', () => {
    const css = read('src/responsive-grid.css')
    expect(css).toContain('width:min(100%, 760px)')
    expect(css).toContain('.valu-assessment-page .valu-taster-question')
    expect(css).toContain('text-align: left !important')
  })

  test('registration fields, question options and navigation share predictable edges', () => {
    const css = read('src/responsive-grid.css')
    expect(css).toContain('.valu-entry-form-grid > *')
    expect(css).toContain('.valu-taster-options')
    expect(css).toContain('.assessment-nav-inner')
    expect(css).toContain('margin-inline: auto')
  })

  test('responsive layout preserves single-column mobile form and answer flow', () => {
    const css = read('src/responsive-grid.css')
    expect(css).toContain('@media(max-width:767px)')
    expect(css).toContain('grid-template-columns:minmax(0,1fr)!important')
    expect(css).toContain('grid-column:1/-1')
  })
})
