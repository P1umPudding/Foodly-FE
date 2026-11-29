import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetMyUnits, readMyUnits, recordMyUnits } from './myUnits'
import { setStubUser } from './stubs'
import type { Recipe } from './protocol'

vi.mock('./offline', () => ({ listCachedRecipes: vi.fn(() => Promise.reject(new Error('no IndexedDB'))) }))

function recipe(id: number, owner: number, units: string[]): Recipe {
  return {
    id,
    owner,
    sections: [
      {
        id: 1,
        name: null,
        steps: [],
        ingredients: units.map((unit, i) => ({
          id: i,
          ingredient: null,
          text: 'x',
          amount: '1',
          amountPrefix: null,
          unit,
        })),
      },
    ],
  } as unknown as Recipe
}

describe('myUnits stub', () => {
  beforeEach(() => {
    localStorage.clear()
    setStubUser(1)
  })
  afterEach(() => setStubUser(null))

  it('remembers the units of own recipes only, once each', async () => {
    recordMyUnits(recipe(10, 1, ['EL', 'g', 'EL']))
    recordMyUnits(recipe(11, 2, ['Prise']))
    recordMyUnits(recipe(12, 1, ['TL']))
    expect((await readMyUnits()).sort()).toEqual(['EL', 'TL', 'g'])
  })

  it('replaces a recipe entry when it is opened again', async () => {
    recordMyUnits(recipe(10, 1, ['EL']))
    recordMyUnits(recipe(10, 1, ['ml']))
    expect(await readMyUnits()).toEqual(['ml'])
  })

  it('forgets a deleted recipe', async () => {
    recordMyUnits(recipe(10, 1, ['EL']))
    recordMyUnits(recipe(12, 1, ['TL']))
    forgetMyUnits(10)
    expect(await readMyUnits()).toEqual(['TL'])
  })

  it('is empty without a user, and tolerates recipes without sections', async () => {
    recordMyUnits({ id: 13, owner: 1 } as unknown as Recipe)
    expect(await readMyUnits()).toEqual([])
    setStubUser(null)
    recordMyUnits(recipe(10, 1, ['EL']))
    expect(await readMyUnits()).toEqual([])
  })
})
