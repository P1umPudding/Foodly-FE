import { describe, expect, it } from 'vitest'
import {
  leadingUnit,
  matchCatalog,
  parseIngredientLine,
  parseIngredientList,
  stripLeadingAmount,
} from './ingredientLine'

const catalog = [
  { id: 1, name: 'Hackfleisch (Rind)' },
  { id: 2, name: 'Tomaten' },
  { id: 3, name: 'Tomaten (gehackt)' },
  { id: 4, name: 'Salz' },
  { id: 5, name: 'Olivenöl' },
  { id: 6, name: 'Zucker' },
  { id: 7, name: 'Mehl' },
  { id: 8, name: 'Zwiebel', plural: 'Zwiebeln', aliases: ['Gemüsezwiebel'] },
  { id: 9, name: 'Hähnchenbrustfilet', aliases: ['Hähnchenbrust'] },
  { id: 10, name: 'Hähnchenbrust' },
]

const parse = (line: string) => parseIngredientLine(line, catalog)

// For a catalog row `text` is the Zusatz; for a free-text row (`ingredient: null`) it is the name.
describe('parseIngredientLine', () => {
  it('finds an entry by its plural and its aliases, case-insensitive', () => {
    expect(parse('3 Zwiebeln')).toEqual({ amount: '3', unit: '', ingredient: 8, text: '', displayName: null })
    expect(parse('2 zwiebeln, gewürfelt')).toEqual({
      amount: '2',
      unit: '',
      ingredient: 8,
      text: 'gewürfelt',
      displayName: null,
    })
    expect(parse('1 Gemüsezwiebel')).toEqual({
      amount: '1',
      unit: '',
      ingredient: 8,
      text: '',
      displayName: 'Gemüsezwiebel',
    })
    expect(parse('1 ZWIEBEL')).toEqual({ amount: '1', unit: '', ingredient: 8, text: '', displayName: null })
    // The name wins over another entry's alias, whatever the catalog order.
    expect(parse('300 g Hähnchenbrust')).toEqual({
      amount: '300',
      unit: 'g',
      ingredient: 10,
      text: '',
      displayName: null,
    })
  })

  it('splits the issue examples', () => {
    expect(parse('500 g Hackfleisch')).toEqual({
      amount: '500',
      unit: 'g',
      ingredient: null,
      text: 'Hackfleisch',
      displayName: null,
    })
    expect(parse('ca. 800 g Tomaten (gehackt)')).toEqual({
      amount: 'ca. 800',
      unit: 'g',
      ingredient: 3,
      text: '',
      displayName: null,
    })
    expect(parse('Salz nach Geschmack')).toEqual({
      amount: '',
      unit: '',
      ingredient: 4,
      text: 'nach Geschmack',
      displayName: null,
    })
    expect(parse('2 EL Olivenöl')).toEqual({ amount: '2', unit: 'EL', ingredient: 5, text: '', displayName: null })
  })

  it.each([
    ['1 ½ TL Zucker', '1 ½', 'TL'],
    ['½ TL Zucker', '½', 'TL'],
    ['1/2 TL Zucker', '1/2', 'TL'],
    ['1-2 EL Zucker', '1-2', 'EL'],
    ['1 – 2 EL Zucker', '1 – 2', 'EL'],
    ['1 bis 2 EL Zucker', '1 bis 2', 'EL'],
    ['- 500 g Zucker', '500', 'g'],
    ['• 2 EL Zucker', '2', 'EL'],
    ['1. 2 EL Zucker', '2', 'EL'],
    ['3) 2 EL Zucker', '2', 'EL'],
    ['* 1. 2 EL Zucker', '2', 'EL'],
    ['1 1/2 TL Zucker', '1 1/2', 'TL'],
    ['1 Bis 2 EL Zucker', '1 Bis 2', 'EL'],
    ['2 EL. Zucker', '2', 'EL'],
    ['0,5 kg Zucker', '0,5', 'kg'],
    ['500g Zucker', '500', 'g'],
    ['2 el Zucker', '2', 'EL'],
    ['ca.800 g Zucker', 'ca. 800', 'g'],
    ['Etwa 200 g Zucker', 'Etwa 200', 'g'],
    ['Ca. 200 g Zucker', 'Ca. 200', 'g'],
    ['~200 g Zucker', '~ 200', 'g'],
  ])('reads amount and unit of „%s“', (line, amount, unit) => {
    expect(parse(line)).toEqual({ amount, unit, ingredient: 6, text: '', displayName: null })
  })

  it('takes units from the list only, whole words', () => {
    expect(parse('2 Stück Eier')).toEqual({
      amount: '2',
      unit: 'Stück',
      ingredient: null,
      text: 'Eier',
      displayName: null,
    })
    expect(parse('2 Prisen Salz')).toEqual({
      amount: '2',
      unit: '',
      ingredient: null,
      text: 'Prisen Salz',
      displayName: null,
    })
    expect(parse('2 Gläser Zucker')).toEqual({
      amount: '2',
      unit: '',
      ingredient: null,
      text: 'Gläser Zucker',
      displayName: null,
    })
  })

  it('keeps a capitalised word before a number as the name', () => {
    expect(parse('Knoblauch 2 Zehen')).toEqual({
      amount: '',
      unit: '',
      ingredient: null,
      text: 'Knoblauch 2 Zehen',
      displayName: null,
    })
    expect(parse('Salz 1 Prise')).toEqual({ amount: '', unit: '', ingredient: 4, text: '1 Prise', displayName: null })
  })

  it('links a catalog name the rest starts with, word by word', () => {
    expect(parse('Salz, nach Geschmack')).toEqual({
      amount: '',
      unit: '',
      ingredient: 4,
      text: 'nach Geschmack',
      displayName: null,
    })
    expect(parse('400 g Tomaten aus der Dose')).toMatchObject({ ingredient: 2, text: 'aus der Dose' })
    expect(parse('Salzbutter')).toMatchObject({ ingredient: null, text: 'Salzbutter' })
    expect(parse('Tomaten  (gehackt)')).toMatchObject({ ingredient: 3, text: '' })
    expect(parse('olivenöl')).toMatchObject({ ingredient: 5, text: '' })
    expect(parse('* Salz')).toMatchObject({ ingredient: 4, text: '' })
    expect(parse('2 g, Salz')).toEqual({ amount: '2', unit: 'g', ingredient: 4, text: '', displayName: null })
  })

  it('reads numbering before a line without amount', () => {
    expect(parse('1) Salz nach Geschmack')).toEqual({
      amount: '',
      unit: '',
      ingredient: 4,
      text: 'nach Geschmack',
      displayName: null,
    })
    expect(parse('2. Eier')).toEqual({ amount: '2', unit: '', ingredient: null, text: 'Eier', displayName: null })
  })

  it('keeps a line without a name as a nameless row', () => {
    expect(parse('500 g')).toEqual({ amount: '500', unit: 'g', ingredient: null, text: '', displayName: null })
  })
})

describe('parseIngredientList', () => {
  it('parses one ingredient per non-blank line', () => {
    const rows = parseIngredientList('500 g Hackfleisch\r\n\n   \n2 EL Olivenöl\n  Salz nach Geschmack  ', catalog)
    expect(rows.map((r) => [r.ingredient, r.text])).toEqual([
      [null, 'Hackfleisch'],
      [5, ''],
      [4, 'nach Geschmack'],
    ])
  })
})

describe('stripLeadingAmount', () => {
  it('takes list marker, amount and a known unit off the start', () => {
    expect(stripLeadingAmount('- ca. 2 EL Zucker, fein')).toEqual({ amount: 'ca. 2', unit: 'EL', rest: 'Zucker, fein' })
    expect(stripLeadingAmount('3 Zwiebeln')).toEqual({ amount: '3', unit: '', rest: 'Zwiebeln' })
  })

  it('leaves a line without an amount alone, apart from spacing and a list marker', () => {
    expect(stripLeadingAmount('  •  Salz  und   Pfeffer ')).toEqual({ amount: '', unit: '', rest: 'Salz und Pfeffer' })
    expect(stripLeadingAmount('EL Zucker')).toEqual({ amount: '', unit: '', rest: 'EL Zucker' })
    expect(stripLeadingAmount('Knoblauch 2 Zehen')).toEqual({ amount: '', unit: '', rest: 'Knoblauch 2 Zehen' })
  })
})

describe('matchCatalog', () => {
  it('matches name, plural and alias exactly with an empty text', () => {
    expect(matchCatalog('zwiebeln', catalog)).toEqual({ ingredient: 8, text: '', displayName: null })
    expect(matchCatalog('Hähnchenbrust', catalog)).toEqual({ ingredient: 10, text: '', displayName: null })
  })

  it('takes the longest prefix and keeps the rest as text', () => {
    expect(matchCatalog('Tomaten (gehackt) aus der Dose', catalog)).toEqual({
      ingredient: 3,
      text: 'aus der Dose',
      displayName: null,
    })
    expect(matchCatalog('Zwiebel, rot', catalog)).toEqual({ ingredient: 8, text: 'rot', displayName: null })
  })

  it('keeps the alias it was found by, in the catalog spelling (#608)', () => {
    const flour = [{ id: 1, name: 'Weizenmehl Type 405', plural: null, aliases: ['Mehl', 'Weizenmehl'] }]
    expect(matchCatalog('mehl', flour)).toEqual({ ingredient: 1, text: '', displayName: 'Mehl' })
    expect(matchCatalog('Mehl, gesiebt', flour)).toEqual({ ingredient: 1, text: 'gesiebt', displayName: 'Mehl' })
    expect(matchCatalog('Weizenmehl Type 405', flour).displayName).toBeNull()
    expect(parseIngredientLine('200 g Mehl', flour)).toMatchObject({ amount: '200', unit: 'g', displayName: 'Mehl' })
  })

  it('leaves an unknown text as free text', () => {
    expect(matchCatalog('Tahini', catalog)).toEqual({ ingredient: null, text: 'Tahini', displayName: null })
  })
})

describe('leadingUnit', () => {
  it('finds a whole known unit at the start, in its catalog spelling', () => {
    expect(leadingUnit('el Zucker')).toEqual({ unit: 'EL', rest: ' Zucker' })
    expect(leadingUnit('Prise. Salz')).toEqual({ unit: 'Prise', rest: ' Salz' })
    expect(leadingUnit('Gouda')).toBeNull()
    expect(leadingUnit('Zucker')).toBeNull()
  })
})
