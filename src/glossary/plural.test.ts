import { describe, expect, it } from 'vitest'
import { catalogName } from './plural'
import { amountUpper, scaleAmount } from '../api/views'

const zwiebel = { name: 'Zwiebel', plural: 'Zwiebeln', weightPlural: true }
const champignon = { name: 'Champignon', plural: 'Champignons', weightPlural: true }
const brust = { name: 'Hähnchenbrust', plural: 'Hähnchenbrüste', weightPlural: false }
const tomate = { name: 'Tomate', plural: 'Tomaten', weightPlural: true }
const gurke = { name: 'Gurke', plural: 'Gurken', weightPlural: false }
const mehl = { name: 'Mehl', plural: null, weightPlural: null }

const name = (entry: Parameters<typeof catalogName>[0], amount: string | null, unit: string | null = null) =>
  catalogName(entry, amountUpper(amount), unit)

describe('catalogName', () => {
  it.each([
    ['1', 'Zwiebel'],
    ['½', 'Zwiebel'],
    ['¾', 'Zwiebel'],
    ['3', 'Zwiebeln'],
    ['1 ½', 'Zwiebeln'],
    ['2–3', 'Zwiebeln'],
    ['1-2', 'Zwiebeln'],
    ['etwas', 'Zwiebel'],
    [null, 'Zwiebel'],
  ])('without a unit: %j → %s', (amount, expected) => {
    expect(name(zwiebel, amount)).toBe(expected)
  })

  it.each(['Stück', 'stück', 'St.', 'Stk.', 'Stücke'])('treats %s like no unit', (unit) => {
    expect(name(zwiebel, '3', unit)).toBe('Zwiebeln')
    expect(name(zwiebel, '1', unit)).toBe('Zwiebel')
  })

  it('follows weightPlural with a weight or volume unit, whatever the amount', () => {
    expect(name(champignon, '250', 'g')).toBe('Champignons')
    expect(name(champignon, '1', 'kg')).toBe('Champignons')
    expect(name(brust, '300', 'g')).toBe('Hähnchenbrust')
    expect(name(brust, '2', 'EL')).toBe('Hähnchenbrust')
    expect(name(champignon, '2', 'el')).toBe('Champignons')
    expect(name(champignon, '2', 'Esslöffel')).toBe('Champignons')
  })

  it.each([
    ['Dose', '1'],
    ['Dosen', '2'],
    ['Ds.', '1'],
    ['Bund', '1'],
    ['Bd.', '2'],
    ['Bunde', '2'],
    ['Packung', '1'],
    ['Pck.', '1'],
    ['Päckchen', '2'],
    ['Glas', '1'],
    ['Schale', '1'],
  ])('follows weightPlural with a container or amount unit: %s', (unit, amount) => {
    expect(name(tomate, amount, unit)).toBe('Tomaten')
    expect(name(gurke, amount, unit)).toBe('Gurke')
  })

  it.each(['Zehe', 'Zehen', 'zehen', 'Scheibe', 'Scheiben', 'Stange', 'Blätter', 'Prise', 'Pr.', 'Würfel'])(
    'keeps the singular with a part unit, the unit carries the amount: %s',
    (unit) => {
      expect(name(tomate, '3', unit)).toBe('Tomate')
    },
  )

  it('treats an unknown unit like a container', () => {
    expect(name(tomate, '1', 'Kiste')).toBe('Tomaten')
    expect(name(gurke, '2', 'Kiste')).toBe('Gurke')
  })

  it('always uses the name for an uncountable entry', () => {
    expect(name(mehl, '3')).toBe('Mehl')
    expect(name(mehl, '500', 'g')).toBe('Mehl')
  })

  it('decides on the scaled amount', () => {
    expect(name(zwiebel, scaleAmount('1', 2))).toBe('Zwiebeln')
    expect(name(zwiebel, scaleAmount('2', 0.5))).toBe('Zwiebel')
  })
})
