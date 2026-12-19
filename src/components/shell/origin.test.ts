import { describe, expect, it } from 'vitest'
import { parentHref, staticOriginLabel, subpageOf } from './origin'

describe('subpageOf', () => {
  it('knows the subpages', () => {
    expect(subpageOf('/recipes/7')).toBe('detail')
    expect(subpageOf('/categories/2')).toBe('category')
    expect(subpageOf('/recipes/7/edit')).toBe('editor')
    expect(subpageOf('/recipes/new')).toBe('editor')
    expect(subpageOf('/categories')).toBe('settings')
    expect(subpageOf('/glossary')).toBe('settings')
  })

  it('leaves main pages and unknown routes alone', () => {
    expect(subpageOf('/')).toBeNull()
    expect(subpageOf('/recipes')).toBeNull()
    expect(subpageOf('/recipes/7/cook')).toBeNull()
  })

  it('makes the groups subpages of the profile on the phone only (#672)', () => {
    expect(subpageOf('/groups', true)).toBe('settings')
    expect(subpageOf('/groups/4', true)).toBe('group')
    expect(subpageOf('/groups/4/x', true)).toBeNull()
    expect(subpageOf('/groups')).toBeNull()
    expect(subpageOf('/groups/4')).toBeNull()
    expect(subpageOf('/planner', true)).toBeNull()
  })
})

describe('parentHref', () => {
  it('leads the editor back to its recipe, the settings to the profile, everything else to the list', () => {
    expect(parentHref('/recipes/7/edit')).toBe('/recipes/7')
    expect(parentHref('/recipes/new')).toBe('/recipes')
    expect(parentHref('/recipes/7')).toBe('/recipes')
    expect(parentHref('/categories/2')).toBe('/recipes')
    expect(parentHref('/categories')).toBe('/profile')
    expect(parentHref('/glossary')).toBe('/profile')
  })

  it('leads /groups back to the profile and a group to /groups on the phone (#672)', () => {
    expect(parentHref('/groups', true)).toBe('/profile')
    expect(parentHref('/groups/4', true)).toBe('/groups')
    expect(parentHref('/categories', true)).toBe('/profile')
  })
})

describe('staticOriginLabel', () => {
  it('names the main pages', () => {
    expect(staticOriginLabel('/')).toBe('Start')
    expect(staticOriginLabel('/recipes')).toBe('Rezepte')
    expect(staticOriginLabel('/categories')).toBe('Kategorien')
    expect(staticOriginLabel('/profile')).toBe('Profil')
    expect(staticOriginLabel('/recipes/7')).toBeNull()
  })
})
