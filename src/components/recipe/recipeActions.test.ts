import { describe, expect, it } from 'vitest'
import { recipeMenuActions } from './recipeActions'

const bools = [false, true]
const combos = bools.flatMap((isDesktop) =>
  bools.flatMap((owner) =>
    bools.flatMap((offlineEnabled) =>
      bools.map((wakeSupported) => ({ isDesktop, owner, offlineEnabled, wakeSupported })),
    ),
  ),
)

const expected = (c: (typeof combos)[number]) =>
  [
    !c.isDesktop && 'check',
    !c.isDesktop && c.wakeSupported && 'wake',
    c.offlineEnabled && 'offline',
    c.owner && 'delete',
  ].filter(Boolean)

describe('recipeMenuActions', () => {
  it.each(combos)('lists the actions for %o', (c) => {
    expect(recipeMenuActions(c)).toEqual(expected(c))
  })

  it.each([
    [{ isDesktop: true, owner: true, offlineEnabled: false, wakeSupported: true }, ['delete']],
    [{ isDesktop: true, owner: false, offlineEnabled: true, wakeSupported: true }, ['offline']],
    [{ isDesktop: false, owner: false, offlineEnabled: false, wakeSupported: false }, ['check']],
    [{ isDesktop: true, owner: false, offlineEnabled: false, wakeSupported: true }, []],
  ])('leaves a single action (or none) for %o', (c, actions) => {
    expect(recipeMenuActions(c)).toEqual(actions)
  })
})
