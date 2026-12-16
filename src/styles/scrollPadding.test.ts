// The root scroller needs scroll-padding from the shell's own variables, or a field focused by the keyboard scrolls
// under the sticky header / tab bar (#652). The variables sit on <html> (AppShell flags it), so the scroller sees them.
import { expect, it } from 'vitest'
import stylesCss from './styles.css?raw'

const rule = (selector: string) =>
  stylesCss.match(new RegExp(`${selector.replace(/[[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

it('derives the root scroll-padding from --site-nav-h and --shell-bottom, without hard-coded sizes', () => {
  const html = rule('html')
  expect(html).toMatch(/scroll-padding-top:\s*calc\(var\(--site-nav-h\)\s*\+\s*[\d.]+rem\)/)
  expect(html).toMatch(/scroll-padding-bottom:\s*var\(--shell-bottom,\s*0px\)/)
})

it('sets the phone header height and the tab bar height on <html>, where the scroller reads them', () => {
  expect(rule('html[data-shell-phone]')).toContain('--site-nav-h:')
  expect(rule('html[data-shell-tabbar]')).toContain('--shell-bottom:')
})
