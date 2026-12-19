// On touch a tapped menu or select entry must not stay highlighted (#519). jsdom applies no CSS, so this guards the
// rule's shape: unlayered (postxl's focus:bg-accent lives in @layer utilities), on the touch query, for every postxl
// entry the app renders.
import { describe, expect, it } from 'vitest'
import stylesCss from './styles.css?raw'
import { TOUCH_QUERY } from '../hooks/useCoarsePointer'

const css = stylesCss.replace(/\/\*[\s\S]*?\*\//g, '')
const RULE =
  /@media (\([^)]*\)) \{\s*:is\(([^)]*)\)\.focus\\:bg-accent:focus:not\(:focus-visible\) \{\s*background-color: transparent;/

it('drops the focus fill of postxl entries on touch, outside every @layer', () => {
  const match = RULE.exec(css)
  expect(match).not.toBeNull()
  expect(match![1]).toBe(TOUCH_QUERY)
  const slots = [...match![2].matchAll(/\[data-slot='([^']+)'\]/g)].map((m) => m[1])
  expect(slots).toEqual(
    expect.arrayContaining([
      'dropdown-menu-item',
      'dropdown-menu-checkbox-item',
      'dropdown-menu-radio-item',
      'select-item',
    ]),
  )
  const before = css.slice(0, match!.index)
  expect(before.split('{').length - before.split('}').length).toBe(0)
})

it('uses the touch variant query for the pointer hook', () => {
  expect(css).toContain(`@custom-variant touch (@media ${TOUCH_QUERY});`)
})

// On touch no control shows a focus ring, not even focus-visible (#761): after typing on the on-screen keyboard the
// browser treats a focus Radix moves as keyboard focus. Text fields keep their border.
describe('touch focus ring', () => {
  const RING = /@media (\([^)]*\)) \{\s*:focus:not\(((?:[^()]|\([^()]*(?:\([^()]*\))?[^()]*\))*)\) \{([^}]*)\}/
  const match = RING.exec(css)

  it('zeroes the ring and outline of every focused element on the touch query, outside every @layer', () => {
    expect(match).not.toBeNull()
    expect(match![1]).toBe(TOUCH_QUERY)
    const body = match![3].replace(/\s+/g, ' ').trim()
    expect(body).toContain('--tw-ring-shadow: 0 0 #0000 !important;')
    expect(body).toContain('--tw-ring-offset-shadow: 0 0 #0000 !important;')
    expect(body).toContain('outline: none !important;')
    // The resting shadow (shadow-xs, shadow-sm) must survive.
    expect(body).not.toMatch(/(^|[ ;])box-shadow:|--tw-shadow:/)
    const before = css.slice(0, match!.index)
    expect(before.split('{').length - before.split('}').length).toBe(0)
  })

  it('spares text fields but not checkbox or radio', () => {
    const excluded = match![2].split(/,(?![^(]*\))/).map((s) => s.trim())
    expect(excluded).toEqual(
      expect.arrayContaining([
        "input:not([type='checkbox'], [type='radio'])",
        'textarea',
        'select',
        '[contenteditable]',
      ]),
    )
    expect(excluded).toHaveLength(4)
  })
})
