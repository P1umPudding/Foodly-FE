import { describe, expect, it } from 'vitest'
import {
  addImage,
  appendIngredients,
  draftLineParts,
  emptyDraft,
  move,
  newIngredient,
  replaceTag,
  sizeNumberError,
  toCreateRecipe,
  toDraft,
} from './draft'
import type { Recipe } from '../api/protocol'
import { ref } from '../test/images'

function recipe(over: Partial<Recipe> = {}): Recipe {
  return {
    id: 1,
    owner: 1,
    editors: [],
    viewers: [],
    createdAt: null,
    updatedAt: null,
    myAccessSince: null,
    rating: [],
    name: 'Pasta',
    tags: ['Vegan'],
    source: 'Oma',
    workMinutes: 20,
    overallMinutes: 45,
    sizeNumber: 4,
    sizeText: '{Portionen}',
    sizeNote: null,
    notes: ['Kalt besser.'],
    mainImage: ref(1),
    images: [ref(2), ref(3)],
    sections: [
      {
        id: 10,
        name: 'Sugo',
        ingredients: [
          {
            id: 100,
            ingredient: { id: 5, name: 'Zwiebel' },
            text: null,
            amount: '1',
            amountPrefix: null,
            displayName: null,
            unit: null,
          },
          {
            id: 101,
            ingredient: null,
            text: 'Salz',
            amount: '1',
            amountPrefix: 'ca.',
            displayName: null,
            unit: 'Prise',
          },
        ],
        steps: ['Hacken.', 'Braten.'],
      },
    ],
    ...over,
  }
}

describe('toDraft', () => {
  it('assigns client keys and drops server ids', () => {
    const draft = toDraft(recipe())
    const keys = draft.sections[0].ingredients.map((i) => i.key)
    expect(new Set(keys).size).toBe(2)
    expect(keys).not.toContain(100)
  })

  it('reads a catalog ingredient as an id and a free-text one as text', () => {
    const [first, second] = toDraft(recipe()).sections[0].ingredients
    expect(first.ingredient).toBe(5)
    expect(first.text).toBe('')
    expect(second.ingredient).toBeNull()
    expect(second.text).toBe('Salz')
  })

  it('derives sizeMode from sizeNumber', () => {
    expect(toDraft(recipe()).sizeMode).toBe('portions')
    expect(toDraft(recipe({ sizeNumber: null, sizeText: '28 cm {Springform}' })).sizeMode).toBe('text')
  })
})

describe('toCreateRecipe', () => {
  // Reads carry ImageRefs (Backend #19), the write body takes bare ids.
  it('sends image ids, not refs', () => {
    const wire = toCreateRecipe(toDraft(recipe({ mainImage: ref(7), images: [ref(8), ref(9)] })))

    expect(wire.mainImage).toBe(7)
    expect(wire.images).toEqual([8, 9])
  })

  it('sends a null main image when there is none', () => {
    const wire = toCreateRecipe(toDraft(recipe({ mainImage: null, images: [] })))

    expect(wire.mainImage).toBeNull()
    expect(wire.images).toEqual([])
  })

  it('round-trips a recipe unchanged', () => {
    const original = recipe()
    const wire = toCreateRecipe(toDraft(original))

    expect(wire).toEqual({
      name: 'Pasta',
      tags: ['Vegan'],
      source: 'Oma',
      workMinutes: 20,
      overallMinutes: 45,
      sizeNumber: 4,
      sizeText: '{Portionen}',
      sizeNote: null,
      notes: ['Kalt besser.'],
      mainImage: 1,
      images: [2, 3],
      sections: [
        {
          name: 'Sugo',
          ingredients: [
            { ingredient: 5, text: null, amount: '1', amountPrefix: null, displayName: null, unit: null },
            { ingredient: null, text: 'Salz', amount: '1', amountPrefix: 'ca.', displayName: null, unit: 'Prise' },
          ],
          steps: ['Hacken.', 'Braten.'],
        },
      ],
    })
  })

  it('leaves out the free-text time an older copy still has (#971)', () => {
    const old = { ...recipe({ workMinutes: null, overallMinutes: null }), time: '20 min + {Kochzeit} 25 min' }
    expect(toDraft(old)).not.toHaveProperty('time')
    expect(toCreateRecipe(toDraft(old))).not.toHaveProperty('time')
  })

  it('shows prefix and amount in one field and splits them again on save', () => {
    const draft = toDraft(recipe())
    expect(draft.sections[0].ingredients[1].amount).toBe('ca. 1')

    draft.sections[0].ingredients[1].amount = 'etwa 200'
    expect(toCreateRecipe(draft).sections[0].ingredients[1]).toMatchObject({
      amountPrefix: 'etwa',
      displayName: null,
      amount: '200',
    })
  })

  // Accepted drift of the README §3.3 rule: a legacy prefix without any number becomes the amount.
  it('saves a legacy prefix without an amount as the amount', () => {
    const legacy = recipe()
    legacy.sections[0].ingredients[1] = {
      ...legacy.sections[0].ingredients[1],
      amount: null,
      amountPrefix: 'ca.',
      displayName: null,
    }

    const wire = toCreateRecipe(toDraft(legacy))

    expect(wire.sections[0].ingredients[1]).toMatchObject({ amount: 'ca.', amountPrefix: null, displayName: null })
  })

  it('keeps the Zusatz of a catalog ingredient through draft and save', () => {
    const withZusatz = recipe()
    withZusatz.sections[0].ingredients[0] = { ...withZusatz.sections[0].ingredients[0], text: 'nach Geschmack' }

    const draft = toDraft(withZusatz)
    expect(draft.sections[0].ingredients[0]).toMatchObject({ ingredient: 5, text: 'nach Geschmack' })

    const wire = toCreateRecipe(draft)
    expect(wire.sections[0].ingredients[0]).toMatchObject({ ingredient: 5, text: 'nach Geschmack' })
  })

  it('drops ingredient rows with neither an ingredient nor text', () => {
    const draft = toDraft(recipe())
    draft.sections[0].ingredients.push(newIngredient())

    const wire = toCreateRecipe(draft)

    expect(wire.sections[0].ingredients).toHaveLength(2)
  })

  it('drops blank steps and blank notes', () => {
    const draft = toDraft(recipe())
    draft.sections[0].steps.push({ key: 900, text: '   ' })
    draft.notes.push({ key: 901, text: '' })

    const wire = toCreateRecipe(draft)

    expect(wire.sections[0].steps).toEqual(['Hacken.', 'Braten.'])
    expect(wire.notes).toEqual(['Kalt besser.'])
  })

  it('nulls sizeNumber in text mode', () => {
    const draft = toDraft(recipe())
    draft.sizeMode = 'text'
    draft.sizeText = '28 cm {Springform}'

    expect(toCreateRecipe(draft).sizeNumber).toBeNull()
  })

  it('keeps an empty section, with both keys present', () => {
    const wire = toCreateRecipe(emptyDraft())
    expect(wire.sections).toEqual([{ name: null, ingredients: [], steps: [] }])
  })

  it('trims the name but keeps an empty one (the backend rejects it)', () => {
    const draft = emptyDraft()
    draft.name = '  Neu  '
    expect(toCreateRecipe(draft).name).toBe('Neu')
  })
})

describe('move', () => {
  it('swaps a row with its neighbour', () => {
    const rows = [{ key: 1 }, { key: 2 }, { key: 3 }]
    expect(move(rows, 2, -1).map((r) => r.key)).toEqual([2, 1, 3])
    expect(move(rows, 2, 1).map((r) => r.key)).toEqual([1, 3, 2])
  })

  it('is a no-op at the edges and does not mutate the input', () => {
    const rows = [{ key: 1 }, { key: 2 }]
    expect(move(rows, 1, -1).map((r) => r.key)).toEqual([1, 2])
    expect(move(rows, 2, 1).map((r) => r.key)).toEqual([1, 2])
    expect(rows.map((r) => r.key)).toEqual([1, 2])
  })
})

describe('decimal size and its note (#635)', () => {
  it('survive the way through the draft', () => {
    const body = toCreateRecipe(toDraft(recipe({ sizeNumber: 2.5, sizeNote: '1 {Auflaufform}' })))
    expect(body).toMatchObject({ sizeNumber: 2.5, sizeNote: '1 {Auflaufform}' })
  })

  it('an empty note, or a recipe from before it, is null', () => {
    expect(toCreateRecipe({ ...toDraft(recipe()), sizeNote: '  ' }).sizeNote).toBeNull()
    expect(toCreateRecipe(toDraft(recipe())).sizeNote).toBeNull()
  })

  it('a size in words drops the note', () => {
    const draft = { ...toDraft(recipe({ sizeNote: '1 Blech' })), sizeMode: 'text' as const }
    expect(toCreateRecipe(draft)).toMatchObject({ sizeNumber: null, sizeNote: null })
  })
})

describe('sizeNumberError', () => {
  const error = 'Bitte eine Zahl von 0,25 bis 999 eingeben.'
  it.each([
    [null, null],
    [0.25, null],
    [1.5, null],
    [999, null],
    [0.2, error],
    [0, error],
    [-2, error],
    [999.5, error],
    [NaN, error],
  ])('checks %s in portions mode', (sizeNumber, expected) => {
    expect(sizeNumberError({ sizeMode: 'portions', sizeNumber })).toBe(expected)
  })

  it('keeps the own count of a recipe above the limit valid', () => {
    const draft = toDraft(recipe({ sizeNumber: 1200 }))
    expect(sizeNumberError(draft)).toBeNull()
    expect(sizeNumberError({ ...draft, sizeNumber: 1201 })).toBe(error)
  })

  it('needs a count for a note', () => {
    expect(sizeNumberError({ sizeMode: 'portions', sizeNumber: null, sizeNote: '1 Blech' })).toBe(
      'Zur Form gehört eine Anzahl Portionen.',
    )
    expect(sizeNumberError({ sizeMode: 'text', sizeNumber: null, sizeNote: '1 Blech' })).toBeNull()
  })

  it('ignores the number in text mode', () => {
    expect(sizeNumberError({ sizeMode: 'text', sizeNumber: 0 })).toBeNull()
  })
})

describe('addImage', () => {
  it('makes the first image the main one', () => {
    expect(addImage({ mainImage: null, images: [] }, ref(5))).toEqual({ mainImage: ref(5), images: [] })
  })

  it('keeps the order without a main image: the first one becomes main, the new one goes last', () => {
    expect(addImage({ mainImage: null, images: [ref(2)] }, ref(5))).toEqual({ mainImage: ref(2), images: [ref(5)] })
  })

  it('appends to the gallery once there is a main image', () => {
    expect(addImage({ mainImage: ref(1), images: [ref(2)] }, ref(5))).toEqual({
      mainImage: ref(1),
      images: [ref(2), ref(5)],
    })
  })
})

describe('appendIngredients', () => {
  const pasted = [
    { ingredient: 4, text: 'nach Geschmack', amount: '', unit: '', displayName: null },
    { ingredient: null, text: 'Hackfleisch', amount: '500', unit: 'g', displayName: null },
  ]

  it('replaces trailing empty rows and appends with fresh keys', () => {
    const filled = { ...newIngredient(), text: 'Zwiebel' }
    const rows = appendIngredients([filled, newIngredient(), { ...newIngredient(), text: ' ' }], pasted)
    expect(rows.map(({ key: _key, ...rest }) => rest)).toEqual([
      { ingredient: null, text: 'Zwiebel', amount: '', unit: '', displayName: null },
      ...pasted,
    ])
    expect(rows[0]).toBe(filled)
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
  })

  it('keeps an empty row between filled ones', () => {
    const gap = newIngredient()
    const rows = appendIngredients(
      [{ ...newIngredient(), amount: '1' }, gap, { ...newIngredient(), unit: 'g' }],
      pasted,
    )
    expect(rows).toHaveLength(5)
    expect(rows[1]).toBe(gap)
  })
})

describe('draftLineParts', () => {
  const byId = {
    1: { name: 'Tomaten', plural: null, weightPlural: null },
    2: { name: 'Zwiebel', plural: 'Zwiebeln', weightPlural: true },
  }
  const line = (over: Partial<ReturnType<typeof newIngredient>>) => ({ ...newIngredient(), ...over })

  it('names a catalog row in singular or plural for its amount, after the prefix', () => {
    expect(draftLineParts(line({ ingredient: 2, amount: 'ca. 3' }), byId).name).toBe('Zwiebeln')
    expect(draftLineParts(line({ ingredient: 2, amount: '1' }), byId).name).toBe('Zwiebel')
  })

  it('splits a catalog row into quantity, name and Zusatz', () => {
    expect(draftLineParts(line({ ingredient: 1, amount: 'ca. 800', unit: 'g', text: 'gehackt' }), byId)).toEqual({
      quantity: 'ca. 800 g',
      name: 'Tomaten',
      extra: 'gehackt',
    })
  })

  it('takes the whole free text as the name', () => {
    expect(draftLineParts(line({ text: ' Salz nach Geschmack ' }), byId)).toEqual({
      quantity: '',
      name: 'Salz nach Geschmack',
      extra: '',
    })
  })

  it('keeps an amount without a name', () => {
    expect(draftLineParts(line({ amount: '2', unit: ' ' }), byId)).toEqual({ quantity: '2', name: '', extra: '' })
  })

  it('is empty for a blank row', () => {
    expect(draftLineParts(line({}), byId)).toEqual({ quantity: '', name: '', extra: '' })
  })
})

describe('replaceTag (#773)', () => {
  const NEW = 'Vegan~fluent:1f331'
  const all = (t: string) =>
    recipe({
      name: `Pasta {${t}}`,
      tags: ['Scharf', t],
      source: `Oma {${t}}`,
      sizeText: `1 {${t}}`,
      notes: [`{!${t}} und {Scharf}`],
      sections: [
        {
          id: 10,
          name: `{${t}}`,
          ingredients: [
            {
              id: 100,
              ingredient: null,
              text: `Salz {${t}}`,
              amount: `1 {${t}}`,
              amountPrefix: null,
              displayName: null,
              unit: `{!${t}}`,
            },
          ],
          steps: [`{!${t}} und {${t}} kochen.`],
        },
      ],
    })

  it('replaces the tag and its tokens in every text, `!` stays, other tags too', () => {
    const before = toDraft(all('Vegan'))
    const after = replaceTag(before, 'Vegan', NEW)
    expect(toCreateRecipe(after)).toEqual(toCreateRecipe(toDraft(all(NEW))))
    // Only this draft's copy: the one it came from is untouched.
    expect(toCreateRecipe(before)).toEqual(toCreateRecipe(toDraft(all('Vegan'))))
  })

  it('and back to the plain tag', () => {
    expect(toCreateRecipe(replaceTag(toDraft(all(NEW)), NEW, 'Vegan'))).toEqual(toCreateRecipe(toDraft(all('Vegan'))))
  })

  it('a variant already on the recipe is not added twice', () => {
    const draft = replaceTag(toDraft(recipe({ tags: ['Vegan', 'Scharf', NEW], name: '{Vegan}' })), 'Vegan', NEW)
    expect(draft.tags).toEqual(['Scharf', NEW])
    expect(draft.name).toBe(`{${NEW}}`)
  })

  it('a tag and its old variant (#973) become one', () => {
    const old = `Vegan~svg:${'a'.repeat(64)}`
    const draft = replaceTag(toDraft(recipe({ tags: ['Vegan', 'Scharf', old], name: `{${old}}` })), 'Vegan', NEW)
    expect(draft.tags).toEqual([NEW, 'Scharf'])
    expect(draft.name).toBe(`{${NEW}}`)
  })
})

describe('displayName (#608)', () => {
  const line = { id: 1, ingredient: { id: 7, name: 'Weizenmehl Type 405' }, text: null, amount: '200' }
  const withAlias = recipe({
    sections: [
      {
        id: 1,
        name: null,
        steps: [],
        ingredients: [{ ...line, amountPrefix: null, unit: 'g', displayName: 'Mehl' }],
      },
    ],
  })

  it('survives the draft and its save, and so a copy', () => {
    const draft = toDraft(withAlias)
    expect(
      draftLineParts(draft.sections[0].ingredients[0], {
        7: { name: 'Weizenmehl Type 405', plural: null, weightPlural: false },
      }).name,
    ).toBe('Mehl')
    expect(toCreateRecipe(draft).sections[0].ingredients[0].displayName).toBe('Mehl')
  })

  it('is null for a recipe cached before the field existed', () => {
    const old = structuredClone(withAlias)
    delete (old.sections[0].ingredients[0] as { displayName?: unknown }).displayName
    expect(toCreateRecipe(toDraft(old)).sections[0].ingredients[0].displayName).toBeNull()
  })
})
