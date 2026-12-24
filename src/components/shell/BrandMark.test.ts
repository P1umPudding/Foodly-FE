// The logo in the app and the favicon, the source of every icon, are drawn separately but must look the same (#839).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const colors = (file: string, pattern: RegExp) => [...readFileSync(file, 'utf8').matchAll(pattern)].map((m) => m[1])

it('the favicon and BrandMark share their colours, light and dark', () => {
  const marks = colors('src/styles/theme.css', /--brand-mark: (#\w+)/g)
  const glyphs = colors('src/styles/theme.css', /--brand-glyph: (#\w+)/g)
  expect(marks).toEqual(['#161616', '#2a2a2a'])
  expect(glyphs).toEqual(['#a6f01e', '#a6f01e'])
  expect(colors('public/favicon.svg', /\.mark \{ fill: (#\w+)/g)).toEqual(marks)
  expect(colors('public/favicon.svg', /\.glyph \{ stroke: (#\w+)/g)).toEqual(glyphs)
})
