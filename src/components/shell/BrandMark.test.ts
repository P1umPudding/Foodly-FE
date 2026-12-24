// The logo in the app and the favicon, the source of every icon, are drawn separately but must look the same (#839).
import favicon from '../../../public/favicon.svg?raw'
import theme from '../../styles/theme.css?raw'
import { expect, it } from 'vitest'

const colors = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1])

it('the favicon and BrandMark share their colours, light and dark', () => {
  const marks = colors(theme, /--brand-mark: (#\w+)/g)
  const glyphs = colors(theme, /--brand-glyph: (#\w+)/g)
  expect(marks).toEqual(['#161616', '#2a2a2a'])
  expect(glyphs).toEqual(['#a6f01e', '#a6f01e'])
  expect(colors(favicon, /\.mark \{ fill: (#\w+)/g)).toEqual(marks)
  expect(colors(favicon, /\.glyph \{ stroke: (#\w+)/g)).toEqual(glyphs)
})
