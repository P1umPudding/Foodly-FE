import {
  roleOf,
  myRole,
  collaborationState,
  visibleRating,
  formatRating,
  formatAverageRating,
  canViewRecipe,
  scaleAmount,
  isScalableAmount,
  ingredientParts,
  hasPortions,
  formatMinutes,
  formatRecipeTimes,
  groupMemberIds,
  amountValue,
} from './views'
import type { Recipe } from './protocol'

const base: Recipe = {
  id: 1,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'X',
  tags: [],
  source: null,
  rating: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
}
const r = (over: Partial<Recipe>): Recipe => ({ ...base, ...over })

describe('roleOf / myRole', () => {
  it('classifies owner, editor, viewer, other', () => {
    const rec = r({ owner: 1, editors: [2], viewers: [3] })
    expect(roleOf(rec, 1)).toBe('owner')
    expect(roleOf(rec, 2)).toBe('editor')
    expect(roleOf(rec, 3)).toBe('viewer')
    expect(roleOf(rec, 9)).toBe('other')
  })
  it('owner wins over editor/viewer membership', () => {
    expect(roleOf(r({ owner: 1, editors: [1], viewers: [1] }), 1)).toBe('owner')
  })
  it('myRole returns other for null user', () => {
    expect(myRole(r({ owner: 1 }), null)).toBe('other')
  })
  // #600
  it('takes the server’s myRole over the lists', () => {
    expect(myRole(r({ owner: 2, viewerGroups: [4], myRole: 'viewer' }), 1)).toBe('viewer')
    expect(myRole(r({ owner: 2, viewers: [1], editorGroups: [4], myRole: 'editor' }), 1)).toBe('editor')
  })
  it('falls back to the lists for offline copies without myRole', () => {
    expect(myRole(r({ owner: 1 }), 1)).toBe('owner')
    expect(myRole(r({ owner: 2, editors: [1] }), 1)).toBe('editor')
    expect(myRole(r({ owner: 2, viewers: [1] }), 1)).toBe('viewer')
    expect(myRole(r({ owner: 2 }), 1)).toBe('other')
  })
})

describe('canViewRecipe', () => {
  it('hides another user private recipe (no access)', () => {
    expect(canViewRecipe(r({ owner: 3, editors: [], viewers: [] }), 1)).toBe(false)
  })
  it('shows recipes where the user is owner, editor, or viewer', () => {
    expect(canViewRecipe(r({ owner: 1 }), 1)).toBe(true)
    expect(canViewRecipe(r({ owner: 2, editors: [1] }), 1)).toBe(true)
    expect(canViewRecipe(r({ owner: 2, viewers: [1] }), 1)).toBe(true)
  })
  it('hides a recipe shared only with other users', () => {
    expect(canViewRecipe(r({ owner: 2, viewers: [3], editors: [] }), 1)).toBe(false)
  })
  it('shows a recipe shared only with a group of mine (#600)', () => {
    expect(canViewRecipe(r({ owner: 2, viewerGroups: [4], myRole: 'viewer' }), 1)).toBe(true)
  })
  it('hides everything when there is no current user', () => {
    expect(canViewRecipe(r({ owner: 1 }), null)).toBe(false)
  })
})

describe('collaborationState', () => {
  it('private when no viewers and no editors', () => {
    expect(collaborationState(r({ viewers: [], editors: [] }))).toBe('private')
  })
  it('shared when viewers but no editors', () => {
    expect(collaborationState(r({ viewers: [2], editors: [] }))).toBe('shared')
  })
  it('collaborative when any editor', () => {
    expect(collaborationState(r({ viewers: [], editors: [2] }))).toBe('collaborative')
    expect(collaborationState(r({ viewers: [3], editors: [2] }))).toBe('collaborative')
  })
  it('counts what shared categories pass on (#877)', () => {
    expect(collaborationState(r({ categoryShare: 'viewer' }))).toBe('shared')
    expect(collaborationState(r({ categoryShare: 'editor' }))).toBe('collaborative')
    expect(collaborationState(r({ viewers: [2], categoryShare: 'editor' }))).toBe('collaborative')
    expect(collaborationState(r({ categoryShare: null }))).toBe('private')
    const rating = [
      { user: 1, rating: 5 },
      { user: 2, rating: 4 },
    ]
    expect(visibleRating(r({ rating, categoryShare: 'editor' }), 1)).toBe(4.5)
    expect(visibleRating(r({ rating, categoryShare: 'viewer' }), 1)).toBe(5)
  })
})

describe('ingredientParts', () => {
  it('joins a catalog name and its Zusatz with a space', () => {
    const line = {
      id: 1,
      ingredient: { id: 5, name: 'Zwiebel' },
      text: 'gehackt',
      amount: '1',
      amountPrefix: null,
      displayName: null,
      unit: null,
    }
    expect(ingredientParts(line).name).toBe('Zwiebel gehackt')
  })

  it('uses the text as the whole name for free text', () => {
    const line = {
      id: 2,
      ingredient: null,
      text: 'Salz',
      amount: null,
      amountPrefix: null,
      displayName: null,
      unit: null,
    }
    expect(ingredientParts(line).name).toBe('Salz')
  })
})

describe('ingredientParts with an alias (#608)', () => {
  const line = {
    id: 1,
    ingredient: { id: 4, name: 'Zwiebel' },
    text: 'gehackt',
    amount: '3',
    amountPrefix: null,
    unit: null,
    displayName: 'Gemüsezwiebel',
  }
  const entry = { name: 'Zwiebel', plural: 'Zwiebeln', weightPlural: true }

  it('shows it as entered, never a plural, with and without the catalog', () => {
    expect(ingredientParts(line, entry)).toMatchObject({
      ingredientName: 'Gemüsezwiebel',
      name: 'Gemüsezwiebel gehackt',
    })
    expect(ingredientParts(line).ingredientName).toBe('Gemüsezwiebel')
  })

  it('without one the catalog name and its plural', () => {
    expect(ingredientParts({ ...line, displayName: null }, entry).ingredientName).toBe('Zwiebeln')
  })
})

describe('scaleAmount', () => {
  it('scales numeric amounts and formats with a German comma', () => {
    expect(scaleAmount('500', 2)).toBe('1000')
    expect(scaleAmount('500', 0.5)).toBe('250')
    expect(scaleAmount('1', 1.5)).toBe('1,5')
  })
  it('passes through null and non-numeric amounts unchanged', () => {
    expect(scaleAmount(null, 2)).toBeNull()
    expect(scaleAmount('etwas', 2)).toBe('etwas')
    expect(scaleAmount('', 2)).toBe('')
    expect(scaleAmount('  ', 2)).toBe('  ')
  })
  it('returns the input unchanged at factor 1 (identity, no reformat)', () => {
    expect(scaleAmount('500', 1)).toBe('500')
    expect(scaleAmount('0.5', 1)).toBe('0.5')
  })
  it('accepts comma or dot as the decimal separator', () => {
    expect(scaleAmount('2.5', 2)).toBe('5')
    expect(scaleAmount('0,5', 2)).toBe('1')
  })
  it('scales by a typed factor like ×1,25', () => {
    expect(scaleAmount('½', 1.25)).toBe('0,63')
    expect(scaleAmount('2–3', 1.25)).toBe('2,5–3,75')
    expect(scaleAmount('200', 1.25)).toBe('250')
  })
  it('rounds to at most two decimals', () => {
    expect(scaleAmount('1', 1 / 3)).toBe('0,33')
  })
  it('scales Unicode, slash and mixed fractions', () => {
    expect(scaleAmount('½', 2)).toBe('1')
    expect(scaleAmount('1/2', 3)).toBe('1,5')
    expect(scaleAmount('1 / 2', 2)).toBe('1')
    expect(scaleAmount('1½', 2)).toBe('3')
    expect(scaleAmount('1 ½', 2)).toBe('3')
    expect(scaleAmount('1 1/2', 2)).toBe('3')
    expect(scaleAmount('1 1 / 2', 2)).toBe('3')
    expect(scaleAmount('⅓', 2)).toBe('0,67')
    expect(scaleAmount('¾', 2)).toBe('1,5')
  })
  it('scales both ends of a range and keeps the dash and its spacing', () => {
    expect(scaleAmount('1-2', 2)).toBe('2-4')
    expect(scaleAmount('1–2', 1.5)).toBe('1,5–3')
    expect(scaleAmount('½-1', 2)).toBe('1-2')
    expect(scaleAmount('½–1', 2)).toBe('1–2')
    expect(scaleAmount('1 - 2', 2)).toBe('2 - 4')
    expect(scaleAmount('1,5-2.5', 2)).toBe('3-5')
    expect(scaleAmount('1½-2½', 2)).toBe('3-5')
    expect(scaleAmount('1 1/2-2', 2)).toBe('3-4')
  })
  it('reads "2 -1/2" as the range 2 to ½, not a negative amount', () => {
    expect(scaleAmount('2 -1/2', 2)).toBe('4 -1')
  })
  it('keeps the decimal forms the old Number() path accepted', () => {
    expect(scaleAmount('.5', 2)).toBe('1')
    expect(scaleAmount('5.', 2)).toBe('10')
  })
  it('reads a dot followed by groups of three digits as a thousands separator', () => {
    expect(scaleAmount('1.000', 2)).toBe('2.000')
    expect(scaleAmount('1.500', 2)).toBe('3.000')
    expect(scaleAmount('1.000', 0.5)).toBe('500')
    expect(scaleAmount('12.500', 2)).toBe('25.000')
    expect(scaleAmount('1.250', 2)).toBe('2.500')
    expect(scaleAmount('1.000.000', 2)).toBe('2.000.000')
    expect(scaleAmount('1.000,5', 2)).toBe('2.001')
    expect(scaleAmount('1.000', 1)).toBe('1.000')
  })
  it('rounds before grouping and keeps the decimal comma for thousands', () => {
    expect(scaleAmount('1.000,5', 1.5)).toBe('1.500,75')
    expect(scaleAmount('1.000,5', 0.5)).toBe('500,25')
    expect(scaleAmount('1.000', 1 / 3)).toBe('333,33')
  })
  it('keeps decimal readings that are not the thousands form', () => {
    expect(scaleAmount('2.5', 2)).toBe('5')
    expect(scaleAmount('0.250', 2)).toBe('0,5')
    expect(scaleAmount('1,5', 2)).toBe('3')
    expect(scaleAmount('1.0000', 2)).toBe('2')
    expect(scaleAmount('01.000', 2)).toBe('2')
    expect(scaleAmount('1234.567', 2)).toBe('2469,13')
  })
  it('groups both ends of a range when either end uses a thousands dot', () => {
    expect(scaleAmount('1.000–1.500', 2)).toBe('2.000–3.000')
    expect(scaleAmount('1.000-1.500', 2)).toBe('2.000-3.000')
    expect(scaleAmount('1.000 - 1.500', 2)).toBe('2.000 - 3.000')
    expect(scaleAmount('500–1.000', 2)).toBe('1.000–2.000')
  })
  it('returns fractions and ranges unchanged at factor 1', () => {
    for (const amount of ['½', '1-2', '1 1/2', 'etwas']) expect(scaleAmount(amount, 1)).toBe(amount)
  })
  it('passes through amounts it does not recognise', () => {
    for (const amount of [
      '1 Dose à 400',
      '-2',
      '1-',
      '1--2',
      '1/0',
      '1e2',
      '1—2',
      '1,5½',
      '½1',
      '1⁄2',
      '1.000.',
      '1.000,',
      '1.00.000',
      '1.000.5',
    ])
      expect(scaleAmount(amount, 2)).toBe(amount)
  })
})

describe('isScalableAmount', () => {
  it('is true for numbers, fractions and ranges', () => {
    for (const amount of ['2', '2,5', '½', '1 1/2', '1-2', '½–1', '1.000.000', '1.000,5'])
      expect(isScalableAmount(amount)).toBe(true)
  })
  it('is false for empty, missing and unrecognised amounts', () => {
    for (const amount of [null, '', '  ', 'etwas', '1 Dose à 400', '-2', '1/0'])
      expect(isScalableAmount(amount)).toBe(false)
  })
})

describe('visibleRating', () => {
  it('private/shared: shows only the current user own rating', () => {
    const shared = r({
      owner: 1,
      viewers: [2],
      editors: [],
      rating: [
        { user: 1, rating: 5 },
        { user: 2, rating: 1 },
      ],
    })
    expect(visibleRating(shared, 1)).toBe(5) // own, not the average
    const noOwn = r({ owner: 2, viewers: [1], editors: [], rating: [{ user: 2, rating: 4 }] })
    expect(visibleRating(noOwn, 1)).toBeNull() // I have not rated
  })
  it('collaborative: shows the pooled average', () => {
    const collab = r({
      owner: 1,
      editors: [2],
      viewers: [],
      rating: [
        { user: 1, rating: 5 },
        { user: 2, rating: 3 },
      ],
    })
    expect(visibleRating(collab, 1)).toBe(4)
  })
  it('null current user: private/shared yields null', () => {
    const shared = r({ owner: 1, viewers: [2], rating: [{ user: 1, rating: 5 }] })
    expect(visibleRating(shared, null)).toBeNull()
  })
})

describe('formatRating', () => {
  it('shows one or two decimals with a comma for single ratings', () => {
    expect(formatRating(4)).toBe('4,0')
    expect(formatRating(4.25)).toBe('4,25')
    expect(formatRating(4.5)).toBe('4,5')
    expect(formatRating(4.75)).toBe('4,75')
    expect(formatRating(1)).toBe('1,0')
    expect(formatRating(5)).toBe('5,0')
    expect(formatRating(0)).toBe('0,0')
  })

  it('keeps an average rounded by averageRating at one decimal', () => {
    expect(formatRating(4.3)).toBe('4,3')
  })
})

describe('formatAverageRating', () => {
  it('always shows one decimal with a comma', () => {
    expect(formatAverageRating(4.3)).toBe('4,3')
    expect(formatAverageRating(4)).toBe('4,0')
    expect(formatAverageRating(4.25)).toBe('4,3')
    expect(formatAverageRating(3.6666)).toBe('3,7')
  })
})

describe('hasPortions', () => {
  it('needs a positive portion count', () => {
    expect(hasPortions(null)).toBe(false)
    expect(hasPortions(0)).toBe(false)
    expect(hasPortions(-2)).toBe(false)
    expect(hasPortions(0.5)).toBe(true)
    expect(hasPortions(4)).toBe(true)
  })
})

describe('formatMinutes', () => {
  it('formats total minutes like the mockup', () => {
    expect(formatMinutes(45)).toBe('45 min')
    expect(formatMinutes(60)).toBe('1 h')
    expect(formatMinutes(90)).toBe('1 h 30 min')
    expect(formatMinutes(125)).toBe('2 h 5 min')
  })
  it('shows nothing without a positive value', () => {
    expect(formatMinutes(null)).toBeNull()
    expect(formatMinutes(0)).toBeNull()
    expect(formatMinutes(-5)).toBeNull()
    expect(formatMinutes(0.4)).toBeNull()
  })
})

describe('formatRecipeTimes', () => {
  it('joins work and total time', () => {
    expect(formatRecipeTimes(15, 45)).toBe('15 min Arbeit · 45 min gesamt')
    expect(formatRecipeTimes(20, 90)).toBe('20 min Arbeit · 1 h 30 min gesamt')
  })
  it('shows only the value that is set', () => {
    expect(formatRecipeTimes(null, 45)).toBe('45 min gesamt')
    expect(formatRecipeTimes(15, null)).toBe('15 min Arbeit')
    expect(formatRecipeTimes(0, 45)).toBe('45 min gesamt')
    expect(formatRecipeTimes(15, 0)).toBe('15 min Arbeit')
  })
  it('shows nothing without minutes', () => {
    expect(formatRecipeTimes(null, null)).toBeNull()
    expect(formatRecipeTimes(0, 0)).toBeNull()
  })
})

describe('groupMemberIds', () => {
  it('puts the owner first and counts an owner listed as member once', () => {
    expect(groupMemberIds({ id: 1, name: 'G', owner: 2, members: [1, 2, 3] })).toEqual([2, 1, 3])
  })
})

describe('amountValue', () => {
  it('reads numbers, fractions and ranges (midpoint)', () => {
    expect(amountValue('250')).toBe(250)
    expect(amountValue('1,5')).toBe(1.5)
    expect(amountValue('1 1/2')).toBe(1.5)
    expect(amountValue('½')).toBe(0.5)
    expect(amountValue('2-4')).toBe(3)
  })
  it('returns null for text and missing amounts', () => {
    expect(amountValue('etwas')).toBeNull()
    expect(amountValue(null)).toBeNull()
  })
})
