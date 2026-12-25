import { describe, expect, it } from 'vitest'
import { entryText } from './EntryDot'
import type { MealPlanEntry } from '../../api/protocol'

const entry = (name: string): MealPlanEntry => ({
  id: 1,
  groupId: null,
  date: '2026-12-19',
  slotId: 3,
  meal: 'dinner',
  position: 0,
  servings: null,
  text: null,
  createdBy: 1,
  recipe: { id: 8, name, mainImage: null },
})

describe('entryText (#766)', () => {
  it('reads a tag variant in the recipe name by its name', () => {
    expect(entryText(entry('Guacamole {Vegan~fluent:1f331}'), {})).toBe('Guacamole Vegan')
    expect(entryText(entry('Guacamole {Unbekannt}'), {})).toBe('Guacamole Unbekannt')
  })
})
