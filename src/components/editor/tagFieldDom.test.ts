import { describe, expect, it } from 'vitest'
import { CHIP, getOffsets, isCanonical, offsetAt, pointAt, readValue, renderValue, setOffsets } from './tagFieldDom'

const field = (value: string) => {
  const root = document.createElement('div')
  root.contentEditable = 'true'
  document.body.replaceChildren(root)
  renderValue(root, value, 'chip')
  return root
}

describe('renderValue → readValue', () => {
  it.each([
    '',
    'Salz',
    '{Vegan}',
    'Mit {Vegan} und {!Vegetarisch} oder {Vegan}',
    '{unbekannt} {Ä & <b>x</b>} {!!} {a b}',
    'Zeile 1\nZeile 2 {Scharf}\n\nZeile 4',
    'Endet mit Umbruch\n',
    '\n\n',
    '{Vegan}{Scharf}',
    'Klammer { offen und } zu',
  ])('is lossless for %j', (value) => {
    const root = field(value)
    expect(readValue(root)).toBe(value)
    expect(isCanonical(root, value)).toBe(true)
  })

  it('makes every token a non-editable chip that carries the token', () => {
    const root = field('a {Vegan} b {!Scharf}')
    const chips = [...root.querySelectorAll(`[${CHIP}]`)]
    expect(chips.map((c) => c.getAttribute(CHIP))).toEqual(['{Vegan}', '{!Scharf}'])
    expect(chips.every((c) => (c as HTMLElement).contentEditable === 'false')).toBe(true)
    expect(root.lastChild?.nodeName).not.toBe('BR')
  })

  it('re-renders only the changed middle and keeps the nodes around it', () => {
    const root = field('Mit {Vegan} und {Scharf}')
    const [first, chip, , chip2] = [...root.childNodes]
    renderValue(root, 'Mit {Vegan} oder {Scharf}', 'chip')
    expect(readValue(root)).toBe('Mit {Vegan} oder {Scharf}')
    expect(root.childNodes[0]).toBe(first)
    expect(root.childNodes[1]).toBe(chip)
    expect(root.childNodes[3]).toBe(chip2)
    renderValue(root, '', 'chip')
    expect(root.childNodes).toHaveLength(0)
  })

  it('keeps an empty last line with a placeholder <br>', () => {
    const root = field('a\n')
    expect(root.lastChild?.nodeName).toBe('BR')
  })
})

describe('readValue of what the browser leaves behind', () => {
  it('reads line <div>s, inner <br>s and wrapping spans', () => {
    const root = document.createElement('div')
    root.innerHTML = `a<div>b <span ${CHIP}="{Vegan}" contenteditable="false"></span></div><div><br></div><div>c<br>d</div><br>`
    expect(readValue(root)).toBe('a\nb {Vegan}\n\nc\nd')
  })
})

describe('isCanonical', () => {
  it('flags a typed token, foreign elements and a missing placeholder', () => {
    const root = field('a ')
    root.firstChild!.textContent = 'a {Vegan}'
    expect(isCanonical(root, 'a {Vegan}')).toBe(false)

    const split = field('ab')
    split.append(document.createTextNode('c'))
    expect(isCanonical(split, 'abc')).toBe(true)

    const div = field('a')
    div.append(document.createElement('div'))
    expect(isCanonical(div, 'a')).toBe(false)

    const noBr = field('a')
    noBr.firstChild!.textContent = 'a\n'
    expect(isCanonical(noBr, 'a\n')).toBe(false)

    expect(isCanonical(field('x'), 'y')).toBe(false)

    const emptyBr = field('')
    emptyBr.append(document.createElement('br'))
    expect(isCanonical(emptyBr, '')).toBe(false)
  })
})

describe('offsets', () => {
  const value = 'ab{Vegan}{!Scharf}c\nd'
  it('maps string offsets to DOM points and back across chips', () => {
    const root = field(value)
    for (const offset of [0, 1, 2, 9, 18, 19, 20, 21]) {
      const p = pointAt(root, offset)
      expect(offsetAt(root, p.node, p.offset)).toBe(offset)
    }
  })

  it('snaps an offset inside a token, and a point inside a chip, behind the chip', () => {
    const root = field(value)
    const p = pointAt(root, 5)
    expect(offsetAt(root, p.node, p.offset)).toBe(9)
    const chip = root.querySelector(`[${CHIP}]`)!
    expect(offsetAt(root, chip, 0)).toBe(9)
  })

  it('points between two chips and behind a trailing chip', () => {
    const root = field('{Vegan}{Scharf}')
    expect(offsetAt(root, root, 1)).toBe(7)
    expect(offsetAt(root, root, 2)).toBe(15)
    expect(pointAt(root, 7)).toEqual({ node: root, offset: 1 })
  })

  it('sets and reads the selection', () => {
    const root = field(value)
    setOffsets(root, 2, 18)
    expect(getOffsets(root)).toEqual({ start: 2, end: 18 })
    setOffsets(root, 21)
    expect(getOffsets(root)).toEqual({ start: 21, end: 21 })
  })
})
