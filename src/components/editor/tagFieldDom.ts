// The DOM of TagTextField's editable field (#570): the value is a string with `{tag}`/`{!tag}` tokens (TAG_TOKEN), the
// field shows each token as a chip. Positions are string offsets: a text character counts 1, a chip its token's length,
// so the caller edits the string and never the DOM. The browser types into the text nodes itself (IME, autocorrect);
// whatever it leaves behind (split text, `<br>`, a `<div>` per line, wrapping spans) is read back by `readValue` and
// then rendered anew. A `\n` in a single-line value stays (old data): showing a value never changes it.
import { TAG_TOKEN } from '../../lib/tagTokens'

export const CHIP = 'data-token'

export type Segment = { kind: 'text'; text: string } | { kind: 'token'; token: string; bang: boolean; id: string }

export function segments(value: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of value.matchAll(TAG_TOKEN)) {
    const start = m.index ?? 0
    if (start > last) out.push({ kind: 'text', text: value.slice(last, start) })
    out.push({ kind: 'token', token: m[0], bang: m[1] === '!', id: m[2] })
    last = start + m[0].length
  }
  if (last < value.length) out.push({ kind: 'text', text: value.slice(last) })
  return out
}

export const isChip = (node: Node | null): node is HTMLElement => node instanceof HTMLElement && node.hasAttribute(CHIP)

// Brings the field's content in line with `value`. A chip is an empty, non-editable span; TagTextField fills it (portal).
// A trailing `<br>` keeps an empty last line (value ending in `\n`) visible and reachable for the caret. Nodes that
// already match at the start and the end stay: only the middle is replaced, so a phone keyboard keeps its state for the
// text around the edit.
export function renderValue(root: HTMLElement, value: string, chipClass: string) {
  const doc = root.ownerDocument
  const wanted: Array<{ text: string } | { token: string } | { br: true }> = segments(value).map((s) =>
    s.kind === 'text' ? { text: s.text } : { token: s.token },
  )
  if (value.endsWith('\n')) wanted.push({ br: true })
  const same = (node: Node, w: (typeof wanted)[number]) =>
    'text' in w
      ? node.nodeType === Node.TEXT_NODE && (node as Text).data === w.text
      : 'token' in w
        ? isChip(node) && node.getAttribute(CHIP) === w.token
        : node.nodeName === 'BR'
  const have = [...root.childNodes]
  let head = 0
  while (head < have.length && head < wanted.length && same(have[head], wanted[head])) head++
  let tail = 0
  while (
    tail < have.length - head &&
    tail < wanted.length - head &&
    same(have[have.length - 1 - tail], wanted[wanted.length - 1 - tail])
  )
    tail++
  const build = (w: (typeof wanted)[number]): Node => {
    if ('text' in w) return doc.createTextNode(w.text)
    if ('br' in w) return doc.createElement('br')
    const chip = doc.createElement('span')
    chip.setAttribute(CHIP, w.token)
    chip.contentEditable = 'false'
    chip.className = chipClass
    return chip
  }
  const before = have[have.length - tail] ?? null
  have.slice(head, have.length - tail).forEach((n) => n.remove())
  for (const w of wanted.slice(head, wanted.length - tail)) root.insertBefore(build(w), before)
}

const BLOCK = new Set(['DIV', 'P', 'LI'])

// The field's content in document order, each piece with the string it stands for: text as is, a chip its token, a
// line break `\n`. A `<br>` that only holds an empty line open (the last child of the field or of a line `<div>`)
// stands for nothing; a line `<div>` after content starts with `\n`.
type Piece = { node: Node; text: string; start: number }

function pieces(root: HTMLElement): Piece[] {
  const out: Piece[] = []
  let length = 0
  const push = (node: Node, text: string) => {
    out.push({ node, text, start: length })
    length += text.length
  }
  const walk = (parent: Node) => {
    parent.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) push(node, (node as Text).data)
      else if (isChip(node)) push(node, node.getAttribute(CHIP) ?? '')
      else if (node.nodeName === 'BR') {
        const placeholder = node === parent.lastChild && (parent === root || BLOCK.has(parent.nodeName))
        push(node, placeholder ? '' : '\n')
      } else if (node instanceof HTMLElement) {
        if (BLOCK.has(node.nodeName) && length > 0 && !out[out.length - 1].text.endsWith('\n')) push(node, '\n')
        walk(node)
      }
    })
  }
  walk(root)
  return out
}

export function readValue(root: HTMLElement): string {
  return pieces(root)
    .map((p) => p.text)
    .join('')
}

// Whether the DOM is exactly what renderValue builds for `value`: then it can stay (re-rendering under the browser's
// feet would drop the caret, the spell-check marks and an IME's composition).
export function isCanonical(root: HTMLElement, value: string): boolean {
  const expected = segments(value)
  const children = [...root.childNodes]
  let i = 0
  for (const seg of expected) {
    if (seg.kind === 'token') {
      const node = children[i++]
      if (!isChip(node) || node.getAttribute(CHIP) !== seg.token || node.parentNode !== root) return false
      continue
    }
    // Text may sit in several adjacent text nodes (the browser splits them); together they must be this segment.
    let text = ''
    while (i < children.length && children[i].nodeType === Node.TEXT_NODE) text += (children[i++] as Text).data
    if (text !== seg.text) return false
  }
  while (i < children.length && children[i].nodeType === Node.TEXT_NODE && (children[i] as Text).data === '') i++
  const rest = children.slice(i)
  if (rest.length === 0) return !value.endsWith('\n')
  // A browser's `<br>` behind the last text is harmless, except in an empty field: it would hide the placeholder.
  return rest.length === 1 && rest[0].nodeName === 'BR' && value !== ''
}

// A DOM point as a string offset. A point inside a chip counts as behind it.
export function offsetAt(root: HTMLElement, node: Node, offset: number): number {
  const all = pieces(root)
  const chip = node instanceof Element || node instanceof Text ? closestChip(root, node) : null
  if (chip) {
    const piece = all.find((p) => p.node === chip)
    if (piece) return piece.start + piece.text.length
  }
  const point = root.ownerDocument.createRange()
  point.setStart(node, offset)
  for (const p of all) {
    if (p.node === node && node.nodeType === Node.TEXT_NODE) return p.start + Math.min(offset, p.text.length)
    if (point.comparePoint(p.node, 0) > 0) return p.start
  }
  return all.reduce((n, p) => n + p.text.length, 0)
}

function closestChip(root: HTMLElement, node: Node): HTMLElement | null {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode) if (isChip(n)) return n
  return null
}

// A string offset as a DOM point, preferring a text node (the caret shows best there). An offset inside a chip's token
// lands behind the chip.
export function pointAt(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const all = pieces(root)
  for (const p of all) {
    if (p.node.nodeType === Node.TEXT_NODE && offset >= p.start && offset <= p.start + p.text.length)
      return { node: p.node, offset: offset - p.start }
  }
  for (const p of all) {
    const parent = p.node.parentNode
    if (!parent) continue
    const index = [...parent.childNodes].indexOf(p.node as ChildNode)
    if (offset <= p.start) return { node: parent, offset: index }
    if (offset < p.start + p.text.length) return { node: parent, offset: index + 1 }
  }
  const last = root.lastChild
  // In front of the placeholder `<br>`, not behind it (there the caret would sit on a line that doesn't exist).
  if (last?.nodeName === 'BR') return { node: root, offset: root.childNodes.length - 1 }
  return { node: root, offset: root.childNodes.length }
}

export type Offsets = { start: number; end: number }

export function getOffsets(root: HTMLElement): Offsets | null {
  const sel = root.ownerDocument.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const start = offsetAt(root, range.startContainer, range.startOffset)
  const end = offsetAt(root, range.endContainer, range.endOffset)
  return { start: Math.min(start, end), end: Math.max(start, end) }
}

export function setOffsets(root: HTMLElement, start: number, end = start) {
  const sel = root.ownerDocument.getSelection()
  if (!sel) return
  const a = pointAt(root, start)
  const b = end === start ? a : pointAt(root, end)
  sel.setBaseAndExtent(a.node, a.offset, b.node, b.offset)
}
