import { groupQuantities, quantityCount, searchQuantities, type Quantity } from './quantities'

const q = (id: number, ingredient: string, unit: string, grams = 10): Quantity => ({ id, ingredient, unit, grams })

const ROWS = [
  q(2, 'Mehl', 'EL'),
  q(2, 'Mehl', 'TL'),
  q(5, 'Salz', 'Prise'),
  q(1, 'Zucker', 'EL'),
  q(7, 'Zucker', 'Pck.'),
  q(1, 'Zucker', 'TL'),
]

describe('groupQuantities', () => {
  it('groups by ingredient id, keeping the order of groups and units', () => {
    expect(groupQuantities(ROWS).map((g) => [g.id, g.ingredient, g.quantities.map((r) => r.unit)])).toEqual([
      [2, 'Mehl', ['EL', 'TL']],
      [5, 'Salz', ['Prise']],
      [1, 'Zucker', ['EL', 'TL']],
      [7, 'Zucker', ['Pck.']],
    ])
  })

  it('keeps only the matching units of a search', () => {
    expect(groupQuantities(searchQuantities(ROWS, 'EL')).map((g) => [g.ingredient, g.quantities.length])).toEqual([
      ['Mehl', 1],
      ['Zucker', 1],
    ])
  })

  it('is empty without rows', () => {
    expect(groupQuantities([])).toEqual([])
  })
})

describe('quantityCount', () => {
  it('words one and several', () => {
    expect(quantityCount(1)).toBe('1 Menge')
    expect(quantityCount(3)).toBe('3 Mengen')
  })
})
