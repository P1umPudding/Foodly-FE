import { normalizeText, matchesSearch } from './search'
import type { Recipe } from '../api/protocol'

const base: Recipe = {
  id: 1,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Gedeckter Apfelkuchen',
  tags: ['Backen', 'Dessert'],
  source: null,
  rating: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: ['Crème fraîche dazu'],
  mainImage: null,
  images: [],
  sections: [{ id: 1, name: 'Mürbeteig', ingredients: [], steps: ['Mehl mischen'] }],
}

describe('normalizeText', () => {
  it('lowercases and strips diacritics', () => {
    expect(normalizeText('Crème Brûlée')).toBe('creme brulee')
    expect(normalizeText('Über GRÜN')).toBe('uber grun')
  })
})

describe('matchesSearch', () => {
  it('blank query matches everything', () => {
    expect(matchesSearch(base, '')).toBe(true)
    expect(matchesSearch(base, '   ')).toBe(true)
  })
  it('matches recipe name, case/diacritic-insensitive substring', () => {
    expect(matchesSearch(base, 'apfel')).toBe(true)
    expect(matchesSearch(base, 'APFELKUCHEN')).toBe(true)
  })
  it('matches a section name', () => {
    expect(matchesSearch(base, 'murbe')).toBe(true)
  })
  it('matches a tag name', () => {
    expect(matchesSearch(base, 'dessert')).toBe(true)
  })
  it('does NOT match step text or notes', () => {
    expect(matchesSearch(base, 'mehl')).toBe(false)
    expect(matchesSearch(base, 'fraiche')).toBe(false)
  })
})

describe('matchesSearch on tag names (#766)', () => {
  const variant = {
    ...base,
    name: 'Guacamole {Vegan~fluent:1f331}',
    sections: [{ ...base.sections[0], name: '{!Vegan~lucide:leaf} Dip' }],
    tags: ['Vegan~fluent:1f331'],
  }
  it('finds a variant by its name, never by its symbol ref', () => {
    expect(matchesSearch(variant, 'veg')).toBe(true)
    expect(matchesSearch(variant, 'fluent')).toBe(false)
    expect(matchesSearch(variant, '1f331')).toBe(false)
    expect(matchesSearch(variant, 'lucide')).toBe(false)
    expect(matchesSearch({ ...variant, tags: [] }, 'vegan dip')).toBe(true)
  })
})
