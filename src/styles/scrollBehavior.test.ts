// html has `scroll-behavior: smooth`, which a scrollTo/scrollBy without `behavior` inherits: the position would
// animate instead of jump (#651). Element scrollers (scrollIntoView, the Lightbox strip) are not window calls.
import { expect, it } from 'vitest'

it('gives every window.scrollTo/scrollBy call an explicit behavior', () => {
  const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
  const offenders: string[] = []
  for (const [path, code] of Object.entries(sources)) {
    if (/\.test\.tsx?$/.test(path)) continue
    for (const m of code.matchAll(/window\.scroll(?:To|By)\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g)) {
      if (!/behavior\s*:/.test(m[1])) offenders.push(`${path}: ${m[0]}`)
    }
  }
  expect(offenders).toEqual([])
})
