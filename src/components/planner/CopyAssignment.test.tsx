// The assignment before a copy into a plan with other slots (#853), through „Woche kopieren“: the places it starts with,
// moving by tap, keyboard and drag, and what is sent.
import { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { ApiError } from '../../api/http'
import type { Group, MealPlanEntry, MealSlot } from '../../api/protocol'
import { mealSlots } from '../../test/mealSlots'
import { setViewport } from '../../test/viewport'
import { CopyWeekDialog } from './CopyWeekDialog'

vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
}))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => false }))

const wg: Group = { id: 4, name: 'WG', owner: 1, members: [2] }
const entry = (id: number, text: string, date: string, slotId: number | null): MealPlanEntry => ({
  id,
  groupId: null,
  date,
  slotId,
  meal: 'lunch',
  position: 0,
  servings: null,
  text,
  createdBy: 1,
  recipe: null,
})
// The WG has the standard slots 41 to 43 and no „Brunch“.
const slots: MealSlot[] = [...mealSlots, { ...mealSlots[0], id: 91, name: 'Brunch' }]
const entries = [entry(1, 'Reste', '2026-12-16', 2), entry(2, 'Waffeln', '2026-12-16', 91)]

const onClose = vi.fn()
const onCopied = vi.fn()

async function openAssignment() {
  render(
    <CopyWeekDialog
      open
      weekStart={new Date(2026, 11, 14)}
      entries={entries}
      slots={slots}
      groups={[wg]}
      plan="me"
      returnFocusTo={createRef()}
      onClose={onClose}
      onCopied={onCopied}
    />,
  )
  const target = within(screen.getAllByRole('group', { name: 'Zielplan' })[0])
  fireEvent.click(target.getByRole('radio', { name: 'WG' }))
  fireEvent.click(screen.getByRole('button', { name: 'Weiter' }))
  await screen.findByRole('region', { name: 'Nach WG, Mi 23.12.' })
  // A double tap's second press on „Weiter“ copies nothing.
  expect(button('Kopieren').getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button('Kopieren'))
  await waitFor(() => expect(button('Kopieren').hasAttribute('aria-disabled')).toBe(false))
}

const button = (name: string) => screen.getByRole('button', { name })
const zone = (name: string) => within(screen.getByRole('group', { name }))
// The second one is dnd-kit's, always empty.
const status = () => screen.getAllByRole('status')[0].textContent
const sent = (copy: { mock: { calls: unknown[][] } }) =>
  (copy.mock.calls[0][0] as { assignments: unknown[] }).assignments
// A press of Enter on a button: jsdom makes no click of the key, and a click from the keyboard has `detail` 0.
const enter = () => fireEvent.click(document.activeElement as Element, { detail: 0 })
const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key })

beforeEach(() => {
  setViewport(1200)
  onClose.mockReset()
  onCopied.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('CopyAssignment', () => {
  it('starts with the slots of the same name and „Überlegungen“, and sends every entry', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    await openAssignment()
    screen.getByRole('dialog', { name: 'Einträge zuordnen' })
    within(screen.getByRole('region', { name: 'Von Ich, Mi 16.12.' })).getByText('Brunch')
    zone('Mi 23.12., Mittag').getByRole('button', { name: 'Reste, Mi 23.12., Mittag' })
    zone('Mi 23.12., Überlegungen').getByRole('button', { name: 'Waffeln, Mi 23.12., Überlegungen' })
    expect(copy).not.toHaveBeenCalled()
    fireEvent.click(button('Kopieren'))
    await waitFor(() => expect(onCopied).toHaveBeenCalled())
    expect(copy).toHaveBeenCalledTimes(1)
    expect(sent(copy)).toEqual([
      { entryId: 1, date: '2026-12-23', slotId: 42 },
      { entryId: 2, date: '2026-12-23', slotId: null },
    ])
  })

  it('moves an entry by tapping it and then its target, and says so', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    await openAssignment()
    fireEvent.click(button('Waffeln, Mi 16.12., Brunch'), { detail: 1 })
    expect(button('Waffeln, Mi 16.12., Brunch').getAttribute('aria-pressed')).toBe('true')
    expect(status()).toBe('Waffeln ausgewählt. Jetzt das Ziel antippen.')
    fireEvent.click(button('Hier ablegen: Do 24.12., Frühstück'), { detail: 1 })
    expect(status()).toBe('Waffeln liegt bei Do 24.12., Frühstück.')
    zone('Do 24.12., Frühstück').getByText('Waffeln')
    expect(zone('Mi 23.12., Überlegungen').queryByText('Waffeln')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Hier ablegen/ })).toBeNull()
    fireEvent.click(button('Kopieren'))
    await waitFor(() => expect(copy).toHaveBeenCalled())
    expect(sent(copy)).toEqual([
      { entryId: 1, date: '2026-12-23', slotId: 42 },
      { entryId: 2, date: '2026-12-24', slotId: 41 },
    ])
  })

  it('moves an entry with Enter and the arrow keys', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
    await openAssignment()
    button('Reste, Mi 23.12., Mittag').focus()
    enter()
    expect(document.activeElement).toBe(button('Hier ablegen: Mi 23.12., Mittag'))
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown')
    expect(document.activeElement).toBe(button('Hier ablegen: Do 24.12., Frühstück'))
    press('ArrowUp')
    press('ArrowRight')
    press('ArrowRight')
    press('ArrowLeft')
    expect(document.activeElement).toBe(button('Hier ablegen: Do 24.12., Überlegungen'))
    press('ArrowUp')
    enter()
    // The focus stays with the entry at its new place.
    expect(document.activeElement).toBe(button('Reste, Do 24.12., Abend'))
    expect(status()).toBe('Reste liegt bei Do 24.12., Abend.')
    fireEvent.click(button('Kopieren'))
    await waitFor(() => expect(copy).toHaveBeenCalled())
    expect(sent(copy)).toContainEqual({ entryId: 1, date: '2026-12-24', slotId: 43 })
  })

  it('stays at the edge of the week', async () => {
    await openAssignment()
    button('Reste, Mi 23.12., Mittag').focus()
    enter()
    for (let i = 0; i < 10; i++) press('ArrowLeft')
    for (let i = 0; i < 10; i++) press('ArrowUp')
    expect(document.activeElement).toBe(button('Hier ablegen: Mo 21.12., Frühstück'))
  })

  it.each([1200, 390])('Escape takes back the choice, only the next one closes the dialog (%i px)', async (width) => {
    setViewport(width)
    await openAssignment()
    button('Reste, Mi 16.12., Mittag').focus()
    enter()
    press('Escape')
    expect(status()).toBe('Auswahl aufgehoben.')
    expect(document.activeElement).toBe(button('Reste, Mi 16.12., Mittag'))
    expect(onClose).not.toHaveBeenCalled()
    zone('Mi 23.12., Mittag').getByText('Reste')
    press('Escape')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('keeps the places when copying fails, and through „Zurück“', async () => {
    const copy = vi.spyOn(foodly.mealPlan, 'copy').mockRejectedValue(new Error('Server kaputt'))
    await openAssignment()
    fireEvent.click(button('Waffeln, Mi 16.12., Brunch'))
    fireEvent.click(button('Hier ablegen: So 27.12., Abend'))
    fireEvent.click(button('Kopieren'))
    await screen.findByRole('alert')
    expect(copy).toHaveBeenCalled()
    zone('So 27.12., Abend').getByText('Waffeln')
    fireEvent.click(button('Zurück'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(button('Weiter'))
    fireEvent.click(button('Weiter'))
    zone('So 27.12., Abend').getByText('Waffeln')
    expect(onCopied).not.toHaveBeenCalled()
  })

  it('says so when the week or the slots have changed meanwhile', async () => {
    vi.spyOn(foodly.mealPlan, 'copy').mockRejectedValue(new ApiError('entry', 422, 'UNPROCESSABLE', true))
    await openAssignment()
    fireEvent.click(button('Kopieren'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/inzwischen geändert/)
  })

  it('starts anew for another target week', async () => {
    await openAssignment()
    fireEvent.click(button('Waffeln, Mi 16.12., Brunch'))
    fireEvent.click(button('Hier ablegen: So 27.12., Abend'))
    fireEvent.click(button('Zurück'))
    fireEvent.click(screen.getByRole('radio', { name: 'Andere Woche' }))
    fireEvent.click(button('Weiter'))
    zone('Mi 30.12., Überlegungen').getByText('Waffeln')
  })

  describe('dragging', () => {
    // Whether something lies over the zones.
    let covered = false
    // jsdom has no layout: every drop zone gets a 10 px strip of its own.
    const top = (name: string) => 100 + 10 * screen.getAllByRole('group').indexOf(screen.getByRole('group', { name }))
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const at = this.getAttribute('role') === 'group' ? screen.getAllByRole('group').indexOf(this) : -1
        return new DOMRect(0, at < 0 ? 0 : 100 + 10 * at, 200, at < 0 ? 20 : 10)
      })
      covered = false
      document.elementsFromPoint = (_, y) =>
        covered ? [] : screen.getAllByRole('group').filter((g) => y >= g.getBoundingClientRect().top)
    })
    afterEach(() => {
      Reflect.deleteProperty(document, 'elementsFromPoint')
    })
    const mouse = { isPrimary: true, button: 0, pointerType: 'mouse' }
    const dragTo = async (name: string, zoneName: string) => {
      const y = top(zoneName) + 5
      fireEvent.pointerDown(button(name), { ...mouse, clientX: 5, clientY: 5 })
      fireEvent.pointerMove(document, { ...mouse, clientX: 20, clientY: 20 })
      await wait(20)
      fireEvent.pointerMove(document, { ...mouse, clientX: 20, clientY: y })
      await wait(20)
      fireEvent.pointerUp(document, { ...mouse, clientX: 20, clientY: y })
      // dnd-kit swallows clicks for 50 ms after a drag.
      await wait(60)
    }
    const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)))

    it('drops an entry on the slot under the mouse', async () => {
      const copy = vi.spyOn(foodly.mealPlan, 'copy').mockResolvedValue({ data: [], skipped: 0 })
      await openAssignment()
      await dragTo('Waffeln, Mi 16.12., Brunch', 'Fr 25.12., Abend')
      expect(status()).toBe('Waffeln liegt bei Fr 25.12., Abend.')
      fireEvent.click(button('Kopieren'))
      await waitFor(() => expect(copy).toHaveBeenCalled())
      expect(sent(copy)).toContainEqual({ entryId: 2, date: '2026-12-25', slotId: 43 })
    })

    it('drops nothing on a slot that is scrolled out of sight', async () => {
      await openAssignment()
      fireEvent.click(button('Reste, Mi 16.12., Mittag'))
      covered = true
      await dragTo('Waffeln, Mi 16.12., Brunch', 'Fr 25.12., Abend')
      zone('Mi 23.12., Überlegungen').getByText('Waffeln')
      // The drag has taken back the earlier choice, and its message with it.
      expect(status()).toBe('Eintrag ziehen oder antippen, dann das Ziel antippen.')
    })

    it('a finger that scrolls drags nothing, one that rests first does', async () => {
      setViewport(390)
      await openAssignment()
      const overlay = () => screen.getAllByText('Waffeln').length - 2
      const item = button('Waffeln, Mi 16.12., Brunch')
      const at = (clientY: number) => [{ clientX: 5, clientY }]
      const touch = (y: number) => ({ touches: at(y), changedTouches: at(y) })
      fireEvent.touchStart(item, touch(5))
      fireEvent.touchMove(item, touch(40))
      await wait(300)
      expect(overlay()).toBe(0)
      fireEvent.touchEnd(item, { changedTouches: at(40) })
      fireEvent.touchStart(item, touch(5))
      await wait(300)
      expect(overlay()).toBe(1)
      fireEvent.touchCancel(item, { changedTouches: at(5) })
      await wait(20)
      expect(overlay()).toBe(0)
    })
  })
})
