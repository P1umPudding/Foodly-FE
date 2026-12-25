// Categories others shared with the user (#878), in the real app in mock mode. Mock data: „Familienrezepte“ (5, Mara's)
// comes through the group „Familie“ and holds one recipe of user 1, „Läuferküche“ (6, Jonas') was shared with user 1
// directly, „Für Gäste“ (7) is their own, shared with two people.
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const RUNNERS = 6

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
const sidebar = () => within(screen.getByRole('navigation', { name: 'Kategorien' }))
const stored = (id: number) => mocks.mockData.categories.find((c) => c.id === id)!

describe('the category’s page', () => {
  it.each([
    [1, '4 Rezepte · nur für dich sichtbar'],
    [7, '2 Rezepte · geteilt mit 2 Personen'],
    [5, '2 Rezepte · von Mara, du kannst bearbeiten'],
    [RUNNERS, '1 Rezept · von Jonas, du kannst ansehen'],
  ])('says who sees category %i', SLOW, async (id, text) => {
    await renderAt(`/categories/${id}`)
    await main().findByText(text, {}, WAIT)
  })

  it('counts people and groups', SLOW, async () => {
    stored(7).members!.pop()
    stored(7).groups = [{ groupId: 1, role: 'viewer', addedAt: '2026-10-06T12:00:00+00:00' }]
    await renderAt('/categories/7')
    await main().findByText('2 Rezepte · geteilt mit 1 Person und 1 Gruppe', {}, WAIT)
  })

  it.each([1200, 390])('offers only leaving in someone else’s category (%i px)', SLOW, async (width) => {
    setViewport(width)
    for (const id of [5, RUNNERS]) {
      await renderAt(`/categories/${id}`)
      await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT)
      expect(screen.queryByRole('button', { name: /bearbeiten/i })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Rezepte hinzufügen' })).toBeNull()
      cleanup()
    }
  })

  it('leaves it and ends on „Kategorien“', SLOW, async () => {
    await renderAt(`/categories/${RUNNERS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', { name: '„Läuferküche“ verlassen?' }, WAIT))
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Verlassen' }).ariaDisabled).not.toBe('true'), WAIT)
    dialog.getByText(/auch keine Rezepte, die du nur über sie siehst\.$/)
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    await screen.findByText('Meine Kategorien', {}, WAIT)
    expect(stored(RUNNERS).members).toEqual([])
    await waitFor(() => expect(sidebar().queryByRole('link', { name: /Läuferküche/ })).toBeNull(), WAIT)
  })

  it('says how many own recipes go with it', SLOW, async () => {
    stored(RUNNERS).recipes.push(1, 4, 5)
    stored(RUNNERS).addedBy = { 1: 1, 4: 1, 5: 1 }
    await renderAt(`/categories/${RUNNERS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    await screen.findByText(/Deine 3 Rezepte verschwinden aus der Kategorie\./, {}, WAIT)
  })

  it('sends someone who is in it through a group to that group', SLOW, async () => {
    const leave = vi.spyOn(api.foodly, 'leaveCategory')
    await renderAt('/categories/5')
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(/über die Gruppe ‚Familie‘ in dieser Kategorie.*musst du die Gruppe verlassen/, {}, WAIT)
    expect(dialog.queryByRole('button', { name: 'Verlassen' })).toBeNull()
    expect(dialog.getByRole('link', { name: 'Zur Gruppe' }).getAttribute('href')).toBe('/groups/2')
    expect(leave).not.toHaveBeenCalled()
  })

  it('stays in it through a group after ending the direct share', SLOW, async () => {
    stored(5).members = [{ userId: 1, role: 'viewer', addedAt: '2026-10-06T12:00:00+00:00' }]
    await renderAt('/categories/5')
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(/auch über die Gruppe ‚Familie‘ dabei/, {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(stored(5).members).toEqual([])
    main().getByRole('heading', { level: 1, name: 'Familienrezepte' })
  })

  it('names the group after the server refused to end access through it', SLOW, async () => {
    await renderAt(`/categories/${RUNNERS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(/Du siehst sie danach nicht mehr/, {}, WAIT)
    vi.spyOn(api.foodly, 'leaveCategory').mockRejectedValue(new api.ApiError('via group', 409, 'ACCESS_VIA_GROUP'))
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    await dialog.findByText(/über eine Gruppe in dieser Kategorie/, {}, WAIT)
    expect(dialog.getByRole('link', { name: 'Zu den Gruppen' }).getAttribute('href')).toBe('/groups')
  })

  it('promises nothing until it knows the ways in, and asks again after a failure', SLOW, async () => {
    const members = vi.spyOn(api.foodly, 'getCategoryMembers').mockRejectedValueOnce(new Error('down'))
    await renderAt('/categories/5')
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText('Dein Zugriff auf die Kategorie konnte nicht geprüft werden.', {}, WAIT)
    expect(dialog.queryByRole('button', { name: 'Verlassen' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Erneut versuchen' }))
    dialog.getByText('Zugriff wird geprüft …')
    await dialog.findByText(/über die Gruppe ‚Familie‘/, {}, WAIT)
    expect(members).toHaveBeenCalledTimes(2)
  })

  it('doesn’t send the owner of the group to leave it', SLOW, async () => {
    const family = mocks.mockData.groups.find((g) => g.id === 2)!
    family.members = [...family.members.filter((id) => id !== 1), family.owner]
    family.owner = 1
    await renderAt('/categories/5')
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(
      /deine eigene Gruppe ‚Familie‘.*Nur Mara kann die Freigabe für die Gruppe beenden/,
      {},
      WAIT,
    )
  })

  it('waits when the network goes while the dialog is open', SLOW, async () => {
    localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))
    const leave = vi.spyOn(api.foodly, 'leaveCategory')
    await renderAt(`/categories/${RUNNERS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(/Du siehst sie danach nicht mehr/, {}, WAIT)
    online = false
    fireEvent(window, new Event('offline'))
    await dialog.findByText('Verlassen ist offline nicht möglich.', {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    expect(leave).not.toHaveBeenCalled()
    await api.settleOfflineWrites()
  })

  it('goes from the sidebar with the group it came through', SLOW, async () => {
    await renderAt('/groups/2')
    await sidebar().findByRole('link', { name: /Familienrezepte/ }, WAIT)
    fireEvent.click(await screen.findByRole('button', { name: 'Gruppe verlassen' }, WAIT))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    await waitFor(() => expect(sidebar().queryByRole('link', { name: /Familienrezepte/ })).toBeNull(), WAIT)
  })

  it('says „nicht gefunden“ once it is gone', SLOW, async () => {
    await renderAt(`/categories/${RUNNERS}`)
    await screen.findByRole('button', { name: 'Kategorie verlassen' }, WAIT)
    stored(RUNNERS).members = []
    document.dispatchEvent(new Event('visibilitychange'))
    await main().findByRole('heading', { name: 'Kategorie nicht gefunden' }, WAIT)
  })

  it('reads offline with its stored recipes, but can’t be left', SLOW, async () => {
    localStorage.setItem('foodly.offline.settings', JSON.stringify({ enabled: true }))
    await Promise.all([
      api.foodly.me(),
      api.foodly.listTags(),
      api.foodly.listIngredients(),
      api.foodly.listCategories(),
      api.foodly.getRecipe(16),
    ])
    await api.settleOfflineWrites()
    online = false
    await renderAt(`/categories/${RUNNERS}`)
    await main().findByText('Nudelpfanne für Langläufer', {}, WAIT)
    // Without network the owner's name may be missing.
    main().getByText(/^1 Rezept · (von Jonas|mit dir geteilt), du kannst ansehen$/)
    main().getByText('Verlassen ist offline nicht möglich.')
    fireEvent.click(screen.getByRole('button', { name: 'Kategorie verlassen' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await api.settleOfflineWrites()
  })
})

describe('„Kategorien“', () => {
  const row = async (name: string) => {
    const link = await main().findByRole('link', { name }, WAIT)
    return within(link.closest('li')!)
  }
  const menuOf = async (name: string) => {
    fireEvent.keyDown((await row(name)).getByRole('button', { name: `Aktionen für „${name}“` }), { key: 'Enter' })
    return within(await screen.findByRole('menu', {}, WAIT))
  }

  it('says whose a category is and what I may do', SLOW, async () => {
    await renderAt('/categories')
    await (await row('Familienrezepte')).findByText('2 Rezepte · von Mara, du kannst bearbeiten', {}, WAIT)
    await (await row('Läuferküche')).findByText('1 Rezept · von Jonas, du kannst ansehen', {}, WAIT)
    ;(await row('Für Gäste')).getByText('2 Rezepte')
  })

  it('can sort and leave someone else’s, not change or delete it', SLOW, async () => {
    await renderAt('/categories')
    const menu = await menuOf('Läuferküche')
    expect(menu.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Nach oben', 'Kategorie verlassen'])
  })

  it('leaves from the menu', SLOW, async () => {
    await renderAt('/categories')
    fireEvent.click((await menuOf('Läuferküche')).getByRole('menuitem', { name: 'Kategorie verlassen' }))
    const dialog = within(await screen.findByRole('alertdialog', {}, WAIT))
    await dialog.findByText(/Du siehst sie danach nicht mehr/, {}, WAIT)
    fireEvent.click(dialog.getByRole('button', { name: 'Verlassen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)
    expect(stored(RUNNERS).members).toEqual([])
    await waitFor(() => expect(main().queryByRole('link', { name: 'Läuferküche' })).toBeNull(), WAIT)
    await waitFor(() => expect(document.activeElement).not.toBe(document.body), WAIT)
  })

  it('sends own and shared ids when sorting', SLOW, async () => {
    const reorder = vi.spyOn(api.foodly, 'reorderCategories')
    await renderAt('/categories')
    fireEvent.click((await menuOf('Läuferküche')).getByRole('menuitem', { name: 'Nach oben' }))
    await waitFor(() => expect(reorder).toHaveBeenCalledWith([1, 2, 3, 4, 7, RUNNERS, 5]), WAIT)
    await waitFor(() => expect(stored(RUNNERS).positions).toEqual({ 1: 5 }), WAIT)
    // Jonas' own order stays.
    expect(stored(RUNNERS).order).toBe(0)
  })
})

describe('everywhere else', () => {
  it('stands in the sidebar and among the start page’s tiles, marked as shared', SLOW, async () => {
    await renderAt('/')
    const link = await sidebar().findByRole('link', { name: /Läuferküche, von Jonas/ }, WAIT)
    expect(link.getAttribute('href')).toBe('/categories/6')
    await main().findByRole('link', { name: /Familienrezepte, von Mara, 2 Rezepte/ }, WAIT)
    // Own ones, shared or not, carry no mark.
    expect(within(sidebar().getByRole('link', { name: /Für Gäste/ })).queryByTestId('shared-category')).toBeNull()
  })

  it('is told apart in the collapsed sidebar', SLOW, async () => {
    setViewport(900)
    await renderAt('/')
    await sidebar().findByRole('link', { name: 'Läuferküche von Jonas (1)' }, WAIT)
    sidebar().getByRole('link', { name: 'Favoriten (4)' })
  })

  it('tells two categories of the same name apart in the filter', SLOW, async () => {
    stored(RUNNERS).name = 'Favoriten'
    await renderAt('/recipes?cat=6')
    const button = await screen.findByRole('button', { name: /Favoriten \(Jonas\)/ }, WAIT)
    fireEvent.click(button)
    await screen.findByRole('checkbox', { name: /^Favoriten, 4 Rezepte/ }, WAIT)
    await screen.findByRole('checkbox', { name: /^Favoriten\s*von Jonas/ }, WAIT)
  })

  it('shows on the recipe without a way to untick it', SLOW, async () => {
    await renderAt('/recipes/12')
    await main().findByRole('link', { name: /Familienrezepte, von Mara/ }, WAIT)
    fireEvent.click(main().getByRole('button', { name: 'Kategorien' }))
    const panel = within(await screen.findByRole('dialog', { name: 'Kategorien' }, WAIT))
    panel.getByRole('checkbox', { name: 'Schnelle Küche' })
    panel.getByRole('checkbox', { name: 'Für Gäste' })
    expect(panel.queryByRole('checkbox', { name: /Familienrezepte|Läuferküche/ })).toBeNull()
  })

  it('shows in the editor without ✕', SLOW, async () => {
    await renderAt('/recipes/12/edit')
    const field = within(await screen.findByRole('group', { name: 'Kategorien' }, WAIT))
    await field.findByText('Familienrezepte', {}, WAIT)
    field.getByRole('button', { name: 'Schnelle Küche entfernen' })
    expect(field.queryByRole('button', { name: /Familienrezepte/ })).toBeNull()
  })

  it('a copy goes only into the own categories of its source', SLOW, async () => {
    const setRecipes = vi.spyOn(api.foodly, 'setCategoryRecipes')
    await renderAt('/recipes/new?copyOf=12')
    fireEvent.click(await screen.findByRole('button', { name: 'Anlegen' }, WAIT))
    await waitFor(() => expect(setRecipes).toHaveBeenCalled(), WAIT)
    await screen.findByRole('button', { name: 'Kategorien' }, WAIT)
    expect(setRecipes.mock.calls.map(([id]) => id)).toEqual([2])
    expect(screen.queryByText(/konnten nicht/)).toBeNull()
  })
})
