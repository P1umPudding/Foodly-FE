import { describe, expect, it } from 'vitest'
import { catalogName } from './plural'
import { amountUpper, scaleAmount } from '../api/views'

const zwiebel = { name: 'Zwiebel', plural: 'Zwiebeln', weightPlural: true }
const champignon = { name: 'Champignon', plural: 'Champignons', weightPlural: true }
const brust = { name: 'Hähnchenbrust', plural: 'Hähnchenbrüste', weightPlural: false }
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

  it('treats "Stück" like no unit', () => {
    expect(name(zwiebel, '3', 'Stück')).toBe('Zwiebeln')
    expect(name(zwiebel, '1', 'Stk.')).toBe('Zwiebel')
  })

  it('follows weightPlural with a weight or volume unit, whatever the amount', () => {
    expect(name(champignon, '250', 'g')).toBe('Champignons')
    expect(name(champignon, '1', 'kg')).toBe('Champignons')
    expect(name(brust, '300', 'g')).toBe('Hähnchenbrust')
    expect(name(brust, '2', 'EL')).toBe('Hähnchenbrust')
    expect(name(champignon, '2', 'Esslöffel')).toBe('Champignons')
  })

  it('keeps the singular when another unit carries the amount', () => {
    expect(name(zwiebel, '2', 'Zehen')).toBe('Zwiebel')
    expect(name(zwiebel, '2', 'Bund')).toBe('Zwiebel')
    expect(name(zwiebel, '2', 'Glas')).toBe('Zwiebel')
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
