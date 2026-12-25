import { describe, expect, it } from 'vitest'
import { appendSpoken, parseQuickEntry } from './quickEntry'

const entry = (id: number, name: string, plural: string | null = null, aliases: string[] = []) => ({
  id,
  name,
  plural,
  aliases,
})
const catalog = [
  entry(1, 'Mehl (Type 405)', null, ['Mehl']),
  entry(2, 'Butter'),
  entry(3, 'Ei', 'Eier'),
  entry(4, 'Kräuter und Knoblauch'),
  entry(5, 'Essig, weiß'),
  entry(6, 'Tomate', 'Tomaten'),
]
// „amount unit name (note)“
const read = (text: string) =>
  parseQuickEntry(text, catalog).map(({ input: { amount, unit, name, note } }) =>
    [amount, unit, name, note && `(${note})`].filter((part) => part !== undefined && part !== '').join(' '),
  )

describe('parseQuickEntry', () => {
  it('reads the example, linking the catalog', () => {
    expect(parseQuickEntry('500 Gramm Mehl, Butter und 3 Eier', catalog).map((i) => i.input)).toEqual([
      { name: 'Mehl (Type 405)', ingredientId: 1, amount: 500, unit: 'g' },
      { name: 'Butter', ingredientId: 2 },
      { name: 'Ei', ingredientId: 3, amount: 3 },
    ])
  })

  it.each([
    // Separating
    ['500 Gramm Mehl, Butter 3 Eier', ['500 g Mehl (Type 405)', 'Butter', '3 Ei']],
    ['500 Gramm Mehl Butter 3 Eier', ['500 g Mehl (Type 405) (Butter)', '3 Ei']],
    ['500 Gramm Reis 3 Eier', ['500 g Reis', '3 Ei']],
    ['Reis eine Packung Nudeln zwei Flaschen Wein', ['Reis', '1 Packung Nudeln', '2 Flasche Wein']],
    ['Salz und Pfeffer', ['Salz', 'Pfeffer']],
    ['Brot\n- Käse\n\n• 2 Äpfel.', ['Brot', 'Käse', '2 Äpfel']],
    ['Reis,Nudeln,, und Brot,', ['Reis', 'Nudeln', 'Brot']],
    ['Brot Wurst Käse', ['Brot Wurst Käse']],
    // Not separating
    ['2 Kräuter und Knoblauch und Salz', ['2 Kräuter und Knoblauch', 'Salz']],
    ['Essig, weiß, Salz', ['Essig, weiß', 'Salz']],
    ['Mehl (Type 405) und Salz', ['Mehl (Type 405)', 'Salz']],
    ['Obst- und Gemüsereiniger', ['Obst- und Gemüsereiniger']],
    ['Oliven (grün, 2 Sorten), Brot', ['Oliven (grün, 2 Sorten)', 'Brot']],
    ['Kaffee für eine Woche', ['Kaffee für eine Woche']],
    ['Dinkelmehl Type 630', ['Dinkelmehl Type 630']],
    ['Milch 3,5 %', ['Milch 3,5 %']],
    ['ein paar Äpfel', ['ein paar Äpfel']],
    // Numbers
    ['1,5 Liter Milch', ['1.5 l Milch']],
    ['ein und ein halb Liter Milch und Brot', ['1.5 l Milch', 'Brot']],
    ['anderthalb Kilo Kartoffeln', ['1.5 kg Kartoffeln']],
    ['zweieinhalb Kilogramm Reis', ['2.5 kg Reis']],
    ['ein halbes Brot, halber Liter Sahne', ['0.5 Brot', '0.5 l Sahne']],
    [
      'dreiviertel Liter Brühe, drei viertel Liter Wein, viertel Liter Rum',
      ['0.75 l Brühe', '0.75 l Wein', '0.25 l Rum'],
    ],
    ['Zwölf Brötchen und einen Kasten Wasser', ['12 Brötchen', '1 Kasten Wasser']],
    [
      '1 1/2 kg Reis, 1 ½ l Saft, 2-3 Zitronen, 4 bis 5 Limetten',
      ['1.5 kg Reis', '1.5 l Saft', '3 Zitronen', '5 Limetten'],
    ],
    ['500g Reis, 3x Joghurt, 2 x Quark', ['500 g Reis', '3 Joghurt', '2 Quark']],
    // Units
    ['2 Esslöffel Öl, 1 Teelöffel Zimt, 200 Milliliter Sahne', ['2 EL Öl', '1 TL Zimt', '200 ml Sahne']],
    [
      '3 Gläser Honig, 2 Becher Quark, 2 Tüten Chips, 2 Dosen Mais',
      ['3 Glas Honig', '2 Becher Quark', '2 Tüte Chips', '2 Dose Mais'],
    ],
    // The amount after its item, and about
    ['Reis 500 g, Eier 3', ['500 g Reis', '3 Ei']],
    ['ca. 800 g Tomaten gehackt', ['800 g Tomate (ca., gehackt)']],
    ['Butter 250 g Reis 1 kg', ['250 g Butter', '1 kg Reis']],
    ['Brot, Butter 250 g Reis 1 kg Eier 3 und Salz', ['Brot', '250 g Butter', '1 kg Reis', '3 Ei', 'Salz']],
    ['Milch: 2 Liter', ['2 l Milch']],
    ['2 x 1,5 l Wasser und drei mal 200 g Butter', ['3 l Wasser (2 x 1,5 l)', '600 g Butter (drei mal 200 g)']],
    ['ein Pfund Butter, 2 Pfund Mehl, ein halbes Pfund Reis', ['500 g Butter', '1000 g Mehl (Type 405)', '250 g Reis']],
    // Full stops and numbered lists
    ['Milch. Zwei Eier. Butter.', ['Milch', '2 Ei', 'Butter']],
    ['Butter, Salz und Brot. Käse.', ['Butter', 'Salz', 'Brot', 'Käse']],
    ['Dr. Oetker Pizza', ['Dr. Oetker Pizza']],
    ['Butter 250 g Mehl 1 kg. Zwei Eier', ['250 g Butter', '1 kg Mehl (Type 405)', '2 Ei']],
    ['2 EL. Zucker', ['2 EL Zucker']],
    ['1.5 l Milch, 1.5 Liter Saft', ['1.5 l Milch', '1.5 l Saft']],
    ['ca. 500 g Reis, Reis ca. 500 g', ['500 g Reis (ca.)', '500 g Reis (ca.)']],
    ['2 Pck. Backpulver, 3 Stck. Seife', ['2 Packung Backpulver', '3 Stück Seife']],
    ['200 g ger. Käse, getr. Tomaten, gefr. Beeren', ['200 g ger. Käse', 'getr. Tomaten', 'gefr. Beeren']],
    ['1.000 g Reis', ['1000 g Reis']],
    ['1. Milch\n2. Eier', ['Milch', 'Ei']],
    ['Windeln Größe 4, Milch', ['Windeln Größe 4', 'Milch']],
    // Unfinished: nothing typed gets lost.
    ['Brot, 500 Gramm', ['Brot', '500 Gramm']],
    ['ein Glas', ['ein Glas']],
    ['', []],
    [' , und ', []],
  ])('„%s“', (text, items) => {
    expect(read(text)).toEqual(items)
  })

  it('keeps the key of an item while the text around it changes', () => {
    const keys = (text: string) => parseQuickEntry(text, catalog).map((i) => i.key)
    expect(keys('Brot, Brot, Reis')).toEqual(['brot#1', 'brot#2', 'reis#1'])
    expect(keys('Salz, 2 Brot, Reis')).toEqual(['salz#1', 'brot#1', 'reis#1'])
  })

  it('cuts what the server would refuse', () => {
    const [{ input }] = parseQuickEntry(`2 ${'a'.repeat(300)}`, catalog)
    expect(input.name).toHaveLength(200)
    expect(read('0 Eier, 5000000000 Brote')).toEqual(['0 Eier', '5000000000 Brote'])
  })
})

it('puts what was said after the text before it, without joining the two (#837)', () => {
  expect(appendSpoken('', 'Milch')).toBe('Milch')
  expect(appendSpoken('2 Butter\n', '')).toBe('2 Butter')
  const text = appendSpoken('500 g Reis', '3 Eier und Milch')
  expect(read(text)).toEqual(['500 g Reis', '3 Ei', 'Milch'])
})
