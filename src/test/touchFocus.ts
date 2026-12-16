import stylesCss from '../styles/styles.css?raw'

// The selector of styles.css's touch rule that drops postxl's focus fill (#519); jsdom applies no CSS, but
// element.matches() can say whether a focused entry falls under it.
export function touchNoFocusFillSelector(): string {
  const css = stylesCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const match = /@media \(pointer: coarse\) \{\s*(:is\([^)]*\)\.focus\\:bg-accent:focus:not\(:focus-visible\)) \{/.exec(
    css,
  )
  if (!match) throw new Error('touch focus rule not found in styles.css')
  return match[1].replace(/\s+/g, ' ')
}
