const fs = require('fs')
const path = require('path')

function read(relative) {
  return fs.readFileSync(path.join(process.cwd(), relative), 'utf8')
}

describe('Valoria assessment content alignment contract', () => {
  test('assessment questions retain a controlled reading measure', () => {
    const css = read('src/responsive-grid.css')
    expect(css.replaceAll(' ', '').replaceAll('\n', '')).toContain('width:min(100%,760px)')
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

  test('mobile assessment content remains single-column and fits its viewport', () => {
    const css = read('src/responsive-grid.css')
    expect(css).toContain('@media(max-width:767px)')
    expect(css).toContain('grid-template-columns:minmax(0,1fr)!important')
    expect(css).toContain('grid-column:1/-1')
    expect(css).toContain('--vi-grid-margin:20px')
  })
})
