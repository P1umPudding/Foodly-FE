// design.md §2: text tokens reach AA (4.5:1) on every surface they sit on, including the hover fills; input
// borders and border-strong (dashed add buttons, checkbox outlines) reach 3:1 (WCAG 1.4.11), both themes (#528).
import { describe, it, expect } from 'vitest'
import { contrastRatio } from '../lib/categoryColor'
import { block, token } from '../test/themeTokens'

const TEXT = ['foreground', 'muted-foreground']
const TEXT_SURFACES = ['background', 'card', 'popover', 'muted', 'accent', 'hover', 'sidebar', 'sidebar-accent']
const CONTROL_LINES = ['input', 'border-strong']
const CONTROL_SURFACES = ['background', 'card', 'popover']

const pairs = (fgs: string[], bgs: string[]) => fgs.flatMap((fg) => bgs.map((bg) => [fg, bg]))

describe.each([':root', '.dark'] as const)('theme contrast %s', (selector) => {
  const css = block(selector)
  const ratio = (fg: string, bg: string) => {
    const [f, b] = [token(css, fg), token(css, bg)]
    expect([f.alpha, b.alpha]).toEqual([1, 1])
    return contrastRatio(f.hex, b.hex)
  }

  it.each(pairs(TEXT, TEXT_SURFACES))('--%s on %s ≥ 4.5:1', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(pairs(CONTROL_LINES, CONTROL_SURFACES))('--%s on %s ≥ 3:1', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(3)
  })
})
