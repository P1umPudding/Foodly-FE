// On touch a tapped menu or select entry must not stay highlighted (#519). jsdom applies no CSS, so this guards the
// rule's shape: unlayered (postxl's focus:bg-accent lives in @layer utilities), on the touch query, for every postxl
// entry the app renders.
import { expect, it } from 'vitest'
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
