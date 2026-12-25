import { describe, expect, it } from 'vitest'
import {
  TAG_ICON_REF,
  TAG_MAX_LENGTH,
  canonicalTagName,
  findTag,
  hasTagSymbol,
  normalizeTagName,
  parseTagId,
  sameTag,
  tagIconRef,
  tagIdFor,
  tagLength,
  tagName,
} from './tags'

describe('free tag names (#568)', () => {
  it('normalises like the backend', () => {
    expect(normalizeTagName('  Meal   Prep ')).toBe('Meal Prep')
    expect(normalizeTagName(' #Vegan ')).toBe('Vegan')
    expect(normalizeTagName('#  Low\tCarb')).toBe('Low Carb')
    expect(normalizeTagName('##x')).toBe('#x')
    expect(normalizeTagName(' # ')).toBe('')
  })

  it('finds a tag case-insensitively, also one stored before normalising', () => {
    const tags = [{ id: 'Vegan' }, { id: 'Low  Carb' }]
    expect(findTag(tags, ' #VEGAN')?.id).toBe('Vegan')
    expect(findTag(tags, 'low carb')?.id).toBe('Low  Carb')
    expect(findTag(tags, 'Vega')).toBeUndefined()
  })

  it('counts characters, not UTF-16 units', () => {
    expect(tagLength('🌶️x')).toBe(3)
  })
})

// The same cases as the backend's canonical_tag_name test (#714, Stortox/foodly-backend src/services/validation.rs).
describe('canonical tag spelling (#714)', () => {
  it.each([
    ['vegan', 'Vegan'],
    ['VEGAN', 'Vegan'],
    [' Vegan ', 'Vegan'],
    ['low carb', 'Low carb'],
    ['Low Carb', 'Low carb'],
    ['LOW CARB', 'Low carb'],
    ['bbq', 'Bbq'],
    ['BBQ', 'Bbq'],
    ['BBQ sauce', 'Bbq sauce'],
    ['grill XXL', 'Grill xxl'],
    ['REIS', 'Reis'],
    ['schnell & einfach', 'Schnell & einfach'],
    ['ÄPFEL', 'Äpfel'],
    ['äpfel', 'Äpfel'],
    ['SÜSS', 'Süss'],
    ['süß', 'Süß'],
    ['LOW-CARB', 'Low-carb'],
    ['5MIN', '5min'],
    ['5 minuten', '5 Minuten'],
    ['(vegan)', '(Vegan)'],
    ['x BBQ', 'X bbq'],
    ['ßa', 'ßa'],
    ['ßa b', 'ßa b'],
    ['#meal  PREP', 'Meal prep'],
    ['A', 'A'],
  ])('%j → %j, and stays so', (raw, canonical) => {
    expect(canonicalTagName(raw)).toBe(canonical)
    expect(canonicalTagName(canonical)).toBe(canonical)
  })

  it('leaves nothing of a blank name', () => {
    expect(canonicalTagName('   ')).toBe('')
    expect(canonicalTagName('#')).toBe('')
  })
})

// Tags with their own symbol (#695/#765): the spec's edge cases (2026-12-18-tag-symbole-design.md, „API-Nutzung“), the
// same list the backend tests.
const HEX = 'ab'.repeat(32)

describe('tag ids with a symbol (#765)', () => {
  it.each([
    ['Vegan', { name: 'Vegan', icon: null }],
    ['Vegan~fluent:1f331', { name: 'Vegan', icon: 'fluent:1f331' }],
    ['Vegan~lucide:leaf', { name: 'Vegan', icon: 'lucide:leaf' }],
    ['Salat~tabler:salad', { name: 'Salat', icon: 'tabler:salad' }],
    ['Familie~fluent:1f468-200d-1f469', { name: 'Familie', icon: 'fluent:1f468-200d-1f469' }],
    [`Portionen~svg:${HEX}`, { name: 'Portionen', icon: null }],
    // No valid ref: the whole id is the name.
    ['A~b', { name: 'A~b', icon: null }],
    ['x~lucide:', { name: 'x~lucide:', icon: null }],
    ['x~Lucide:leaf', { name: 'x~Lucide:leaf', icon: null }],
    ['x~lucide:Leaf', { name: 'x~lucide:Leaf', icon: null }],
    ['x~emoji:1f331', { name: 'x~emoji:1f331', icon: null }],
    [`x~svg:${HEX.slice(1)}`, { name: `x~svg:${HEX.slice(1)}`, icon: null }],
    [`x~svg:${HEX.toUpperCase()}`, { name: `x~svg:${HEX.toUpperCase()}`, icon: null }],
    [`x~lucide:${'a'.repeat(65)}`, { name: `x~lucide:${'a'.repeat(65)}`, icon: null }],
    ['~lucide:leaf', { name: '~lucide:leaf', icon: null }],
    // Split at the first `~`.
    ['a~b~lucide:leaf', { name: 'a~b~lucide:leaf', icon: null }],
    ['🌶~tabler:pepper', { name: '🌶', icon: 'tabler:pepper' }],
    ['{!Vegan}~lucide:leaf', { name: '{!Vegan}', icon: 'lucide:leaf' }],
  ])('parseTagId(%j)', (id, parsed) => {
    expect(parseTagId(id)).toEqual(parsed)
  })

  it('builds an id from name and symbol', () => {
    expect(tagIdFor('Vegan', null)).toBe('Vegan')
    expect(tagIdFor('Vegan', 'fluent:1f331')).toBe('Vegan~fluent:1f331')
    expect(TAG_ICON_REF.test('lucide:leaf')).toBe(true)
    expect(TAG_ICON_REF.test('leaf')).toBe(false)
    expect(TAG_ICON_REF.test(`svg:${HEX}`)).toBe(false)
  })

  it('reads name and symbol from the fields when the backend sends them, else from the id', () => {
    expect(tagName({ id: 'Vegan~lucide:leaf' })).toBe('Vegan')
    expect(tagName({ id: 'Vegan~lucide:leaf', name: 'Vegan ' })).toBe('Vegan ')
    expect(tagIconRef({ id: 'Vegan~lucide:leaf' })).toBe('lucide:leaf')
    expect(tagIconRef({ id: 'Vegan', icon: null })).toBeNull()
    expect(hasTagSymbol({ id: 'Vegan~lucide:leaf' })).toBe(true)
    expect(hasTagSymbol({ id: 'Vegan', icon: 'fluent:1f331' })).toBe(true)
    expect(hasTagSymbol({ id: 'A~b' })).toBe(false)
  })

  // The backend before #969 sends the hash in `svg` (and the ref in `icon`), the one after it a fixed null, a later one
  // no field at all (#974).
  it.each([{ svg: HEX }, { svg: null }, {}])('reads a tag the same whatever the backend sends as svg: %j', (svg) => {
    const curated = { id: 'Vegan', name: 'Vegan', icon: null, ...svg }
    expect(hasTagSymbol(curated)).toBe(false)
    const variant = { id: 'Vegan~lucide:leaf', name: 'Vegan', icon: 'lucide:leaf', ...svg }
    expect(tagIconRef(variant)).toBe('lucide:leaf')
    const old = { id: `Portionen~svg:${HEX}`, name: 'Portionen', icon: `svg:${HEX}`, ...svg }
    expect(tagIconRef(old)).toBeNull()
    expect(tagName(old)).toBe('Portionen')
    expect(sameTag(old.id, 'portionen')).toBe(true)
  })

  it('normalises and spells only the name, the ref stays; a `~` in a name goes', () => {
    expect(normalizeTagName('#vegan~fluent:1f331')).toBe('vegan~fluent:1f331')
    expect(normalizeTagName('  Low   Carb~lucide:leaf ')).toBe('Low Carb~lucide:leaf')
    expect(normalizeTagName('123~lucide:leaf')).toBe('123~lucide:leaf')
    expect(normalizeTagName('A~b')).toBe('Ab')
    expect(normalizeTagName('a~~b')).toBe('ab')
    expect(normalizeTagName(' # ~lucide:leaf')).toBe('')
    expect(canonicalTagName('#VEGAN~fluent:1f331')).toBe('Vegan~fluent:1f331')
    expect(canonicalTagName('🌶~tabler:pepper')).toBe('🌶~tabler:pepper')
    expect(findTag([{ id: 'Vegan~fluent:1f331' }], 'vegan~fluent:1f331')?.id).toBe('Vegan~fluent:1f331')
    expect(findTag([{ id: 'Vegan~fluent:1f331' }], 'Vegan')).toBeUndefined()
  })

  it('counts only the name against the limit', () => {
    expect(tagLength('Vegan~fluent:1f331')).toBe(5)
    const id = `${'x'.repeat(TAG_MAX_LENGTH)}~lucide:${'a'.repeat(64)}`
    expect(tagLength(id)).toBe(TAG_MAX_LENGTH)
    expect(tagLength(`${'x'.repeat(TAG_MAX_LENGTH + 1)}~lucide:leaf`)).toBe(TAG_MAX_LENGTH + 1)
  })
})
