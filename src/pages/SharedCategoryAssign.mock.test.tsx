// Putting recipes into shared categories and taking them out (#885), in the real app in mock mode. Mock data: user 1 edits
// „Familienrezepte“ (5, Mara's: 15 is hers, 12 was added by user 1), only sees „Läuferküche“ (6, Jonas') and owns „Für
// Gäste“ (7), shared with Mara and Jonas, where 15 is only theirs to see.
import 'fake-indexeddb/auto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setViewport } from '../test/viewport'
import { lazyPageLoaded } from '../test/lazyRoutes'

let App: typeof import('../App').default
let api: typeof import('../api')
let mocks: typeof import('../mocks')
let online = true

beforeEach(async () => {
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  mocks = await import('../mocks')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const WAIT = { timeout: 5000 }
const SLOW = { timeout: 20_000 }
const FAMILY = 5
const GUESTS = 7

async function renderAt(path: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  await screen.findByRole('main', {}, WAIT)
  await lazyPageLoaded()
}

const main = () => within(screen.getByRole('main'))
const stored = (id: number) => mocks.mockData.categories.find((c) => c.id === id)!

async function openPanel(recipe: number) {
  await renderAt(`/recipes/${recipe}`)
  fireEvent.click(await screen.findByRole('button', { name: /^(Kategorien|Zu Kategorie hinzufügen)$/ }, WAIT))
  return within(await screen.findByRole('dialog', { name: 'Kategorien' }, WAIT))
}
const box = (panel: ReturnType<typeof main>, name: RegExp) => panel.getByRole<HTMLInputElement>('checkbox', { name })
const noteOf = (input: HTMLElement) =>
  document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent ?? null

describe('on the recipe', () => {
  it('an editor adds an own recipe and takes it out again, told first who will see it', SLOW, async () => {
    const panel = await openPanel(1)
    const family = box(panel, /^Familienrezepte\s*von Mara/)
    await waitFor(() => expect(noteOf(family)).toBe('Sehen dann auch: Mara, Familie'), WAIT)
    // Only for shared ones.
    expect(noteOf(box(panel, /^Schnelle Küche/))).toBeNull()

    fireEvent.click(family)
    await waitFor(() => expect(family.checked).toBe(true), WAIT)
    expect(stored(FAMILY).recipes).toEqual([15, 12, 1])
    expect(noteOf(family)).toBeNull()
    fireEvent.click(family)
    await waitFor(() => expect(family.checked).toBe(false), WAIT)
    expect(stored(FAMILY).recipes).toEqual([15, 12])
  })

  it('an editor can’t take out what someone else added', SLOW, async () => {
    const remove = vi.spyOn(api.foodly, 'removeFromCategory')
    const family = box(await openPanel(15), /^Familienrezepte/)
    expect(family.checked).toBe(true)
    expect(family.getAttribute('aria-disabled')).toBe('true')
    expect(noteOf(family)).toBe('Entfernen kann das nur der Besitzer oder wer es hinzugefügt hat')
    fireEvent.click(family)
    expect(family.checked).toBe(true)
    expect(remove).not.toHaveBeenCalled()
  })

  it('the owner takes out what an editor added', SLOW, async () => {
    Object.assign(stored(GUESTS), { recipes: [10, 14], addedBy: { 14: 3 } })
    const guests = box(await openPanel(14), /^Für Gäste/)
    expect(guests.checked).toBe(true)
    fireEvent.click(guests)
    await waitFor(() => expect(stored(GUESTS).recipes).toEqual([10]), WAIT)
  })

  it('a viewer sees the category without a box', SLOW, async () => {
    const panel = await openPanel(16)
    main().getByRole('link', { name: /Läuferküche/, hidden: true })
    expect(panel.queryByRole('checkbox', { name: /Läuferküche/ })).toBeNull()
  })

  it('says why a recipe seen only through a category can’t be passed on', SLOW, async () => {
    const family = box(await openPanel(16), /^Familienrezepte/)
    fireEvent.click(family)
    await screen.findByText(/Du siehst dieses Rezept selbst nur über eine geteilte Kategorie/, {}, WAIT)
    expect(family.checked).toBe(false)
  })

  it('tells the owner when only they will see it', SLOW, async () => {
    fireEvent.click(box(await openPanel(16), /^Für Gäste/))
    await screen.findByText('Nur für dich sichtbar', {}, WAIT)
    expect(stored(GUESTS).recipes).toContain(16)
  })

  it('stops at a full category and says so', SLOW, async () => {
    const add = vi
      .spyOn(api.foodly, 'addToCategory')
      .mockRejectedValue(new api.ApiError('a category holds at most 500 recipes', 422, 'UNPROCESSABLE', true))
    await renderAt(`/categories/${FAMILY}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Rezepte hinzufügen' }, WAIT))
    const dialog = within(await screen.findByRole('dialog', { name: /^Rezepte zu/ }, WAIT))
    fireEvent.click(await dialog.findByRole('checkbox', { name: 'Guacamole' }, WAIT))
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Ofengemüse' }))
    fireEvent.click(dialog.getByRole('button', { name: '2 Rezepte hinzufügen' }))
    expect((await dialog.findByRole('alert', {}, WAIT)).textContent).toMatch(/^2 von 2 .*Die Kategorie ist voll/)
    expect(add).toHaveBeenCalledTimes(1)
  })

  it.each([
    [true, 'Sehen dann auch: Mara, Jonas und alle mit dem öffentlichen Link'],
    [false, 'Sehen dann auch: alle mit dem öffentlichen Link'],
  ])('names the public link (shared with people: %s)', SLOW, async (shared, text) => {
    const list = await api.foodly.listCategories()
    vi.spyOn(api.foodly, 'listCategories').mockResolvedValue(
      list.map((c) => (c.id === GUESTS ? { ...c, shared, hasPublicLink: true } : c)),
    )
    const guests = box(await openPanel(1), /^Für Gäste/)
    await waitFor(() => expect(noteOf(guests)).toBe(text), WAIT)
  })
})

describe('in the editor', () => {
  it('has a ✕ only where the recipe may be taken out', SLOW, async () => {
    await renderAt('/recipes/15/edit')
    const field = within(await screen.findByRole('group', { name: 'Kategorien' }, WAIT))
    await field.findByText('Familienrezepte', {}, WAIT)
    expect(field.queryByRole('button', { name: 'Familienrezepte entfernen' })).toBeNull()
    field.getByRole('button', { name: 'Für Gäste entfernen' })
  })
})

describe('on the category’s page', () => {
  const dialog = () => within(screen.getByRole('dialog', { name: /^Rezepte zu/ }))
  async function openAdd(id: number) {
    await renderAt(`/categories/${id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Rezepte hinzufügen' }, WAIT))
    await dialog().findByRole('checkbox', { name: 'Guacamole' }, WAIT)
  }

  it('an editor adds several; those refused stay picked with the reason', SLOW, async () => {
    await openAdd(FAMILY)
    await dialog().findByText('Sehen dann auch: Mara, Familie', {}, WAIT)
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Guacamole' }))
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Nudelpfanne für Langläufer' }))
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Ofengemüse' }))
    fireEvent.click(dialog().getByRole('button', { name: '3 Rezepte hinzufügen' }))
    const alert = await dialog().findByRole('alert', {}, WAIT)
    expect(alert.textContent).toMatch(/^1 von 3 Rezepten nicht hinzugefügt: Du siehst dieses Rezept selbst nur/)
    dialog().getByRole('button', { name: '1 Rezept hinzufügen' })
    expect(dialog().getByRole<HTMLInputElement>('checkbox', { name: 'Nudelpfanne für Langläufer' }).checked).toBe(true)
    expect(stored(FAMILY).recipes).toHaveLength(4)
    expect(stored(FAMILY).recipes).not.toContain(16)
  })

  it('marks and explains what only the owner sees in there', SLOW, async () => {
    await renderAt(`/categories/${GUESTS}`)
    const row = await main().findByRole('link', { name: /Omas Kartoffelsalat/ }, WAIT)
    within(row).getByText('Nur für dich sichtbar')
    expect(within(main().getByRole('link', { name: /Caesar Salad/ })).queryByText('Nur für dich sichtbar')).toBeNull()
    main().getByText(/Du siehst dieses Rezept selbst nur über eine geteilte Kategorie/)
  })
})
