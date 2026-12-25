import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { toast, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../api'
import type { ShoppingList } from '../api/protocol'
import { toSummary } from '../shopping/lists'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useIngredients: () => ({ byId: {} }),
  useTags: () => ({ byId: {} }),
  useUser: () => undefined,
}))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const makeList = (id: number, name: string, groupId: number | null = null): ShoppingList => ({
  id,
  name,
  groupId,
  version: 3,
  createdBy: 1,
  updatedAt: '2026-12-16T18:00:00+00:00',
  items: ['Butter', 'Milch'].map((item, i) => ({
    id: id * 10 + i,
    position: i,
    name: item,
    ingredientId: null,
    category: 'sonstiges',
    amount: i === 0 ? 1.5 : null,
    unit: i === 0 ? 'kg' : null,
    note: null,
    checked: i === 1,
    checkedBy: i === 1 ? 1 : null,
    checkedAt: null,
    createdBy: 1,
    createdAt: '2026-12-16T18:00:00+00:00',
    sources: [],
  })),
})
const baumarkt = makeList(4, 'Baumarkt')
const woche = makeList(2, 'Woche', 5)
const notFound = () => new ApiError('Shopping list not found', 404, 'NOT_FOUND', true)

let server: ShoppingList[]

let goBack: () => void

function Location() {
  const navigate = useNavigate()
  goBack = () => void navigate(-1)
  return <output data-testid="path">{useLocation().pathname}</output>
}
const path = () => screen.getByTestId('path').textContent

function renderPage(at = '/shopping') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[at]}>
      <TooltipProvider>
        <Location />
        <Routes>
          <Route path="/shopping" element={<Shopping />} />
          <Route path="/shopping/:id" element={<Shopping />} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const title = (name: string) => screen.findByRole('heading', { level: 1, name })
const column = () => screen.getByRole('navigation', { name: 'Listen' })
const openMenu = (name: string) =>
  fireEvent.keyDown(screen.getByRole('button', { name: `Aktionen für „${name}“` }), { key: 'Enter' })

beforeEach(() => {
  localStorage.clear()
  setViewport(1200)
  server = [baumarkt, woche]
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([{ id: 5, name: 'WG', owner: 1, members: [2] }])
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => server.map(toSummary))
  vi.spyOn(foodly.shopping, 'get').mockImplementation((async (id: number) => {
    const found = server.find((l) => l.id === id)
    if (!found) throw notFound()
    return found
  }) as typeof foodly.shopping.get)
})
afterEach(() => {
  vi.restoreAllMocks()
  network.offline = false
  setCoarsePointer(false)
})

describe('which list opens', () => {
  it('forwards /shopping to the first list, and shows it with the column', async () => {
    renderPage()
    await title('Baumarkt')
    expect(path()).toBe('/shopping/4')
    screen.getByText('1 von 2 offen')
    expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual(['Butter', 'Milch'])
    const links = within(column()).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/shopping/4', '/shopping/2'])
    expect(links[0].getAttribute('aria-current')).toBe('page')
    await waitFor(() => expect(links[1].textContent).toBe('WocheGruppe WG1 offen'))
  })

  it('forwards to the list opened last; once it is gone, to the first', async () => {
    renderPage()
    await title('Baumarkt')
    fireEvent.click(within(column()).getByRole('link', { name: /Woche/ }))
    await title('Woche')
    // The column stays loaded while the lists switch.
    expect(foodly.shopping.lists).toHaveBeenCalledTimes(1)
    document.body.innerHTML = ''
    renderPage()
    await title('Woche')
    document.body.innerHTML = ''
    server = [baumarkt]
    renderPage()
    await title('Baumarkt')
  })
})

describe('states', () => {
  it('shows skeletons while loading', () => {
    vi.mocked(foodly.shopping.lists).mockReturnValue(new Promise(() => {}))
    renderPage()
    screen.getByTestId('shopping-list-skeleton')
    screen.getByTestId('shopping-lists-skeleton')
  })

  it('retries the lists after an error', async () => {
    vi.mocked(foodly.shopping.lists).mockRejectedValueOnce(new Error('kaputt'))
    renderPage()
    await screen.findByText('Listen konnten nicht geladen werden')
    screen.getByText('kaputt')
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await title('Baumarkt')
  })

  it('retries one list after an error', async () => {
    vi.mocked(foodly.shopping.get).mockRejectedValueOnce(new ApiError('HTTP 500', 500))
    renderPage('/shopping/2')
    await screen.findByText('Liste konnte nicht geladen werden')
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await title('Woche')
  })

  it('offers „Neue Liste“ without any list', async () => {
    server = []
    renderPage()
    await screen.findByText('Noch keine Einkaufsliste')
    expect(screen.queryByRole('navigation', { name: 'Listen' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Neue Liste' }))
    await screen.findByRole('dialog', { name: 'Neue Liste' })
  })

  it('says a list is gone (404) and leads back to the lists', async () => {
    vi.mocked(foodly.shopping.lists).mockResolvedValue([toSummary(makeList(1, 'Alt')), toSummary(baumarkt)])
    renderPage('/shopping/1')
    await screen.findByText('Diese Liste gibt es nicht mehr')
    // Dropped from the column too, or /shopping would lead straight back here.
    await waitFor(() => expect(within(column()).queryByRole('link', { name: /Alt/ })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Zu den Listen' }))
    await title('Baumarkt')
  })

  it('treats an id that is no number like a missing list', async () => {
    renderPage('/shopping/abc')
    await screen.findByText('Diese Liste gibt es nicht mehr')
    expect(foodly.shopping.get).not.toHaveBeenCalled()
  })

  it('disables creating, renaming and deleting offline, with the hint', async () => {
    network.offline = true
    renderPage()
    await title('Baumarkt')
    const hint = screen.getByText(/^Offline kannst du hier nichts abhaken\./)
    const add = screen.getByRole('button', { name: 'Neue Liste' })
    expect(add.getAttribute('aria-disabled')).toBe('true')
    expect(add.getAttribute('aria-describedby')).toBe(hint.id)
    fireEvent.click(add)
    expect(screen.queryByRole('dialog')).toBeNull()
    openMenu('Baumarkt')
    for (const name of ['Umbenennen', 'Kategorien sortieren', 'Löschen'])
      expect((await screen.findByRole('menuitem', { name })).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('managing lists', () => {
  const openNew = async () => {
    renderPage()
    await title('Baumarkt')
    fireEvent.click(screen.getByRole('button', { name: 'Neue Liste' }))
    return within(await screen.findByRole('dialog', { name: 'Neue Liste' }))
  }

  it('creates a personal list and opens it', async () => {
    const created = { ...makeList(9, 'Drogerie'), items: [] }
    const create = vi.spyOn(foodly.shopping, 'create').mockImplementation(async () => {
      server = [...server, created]
      return created
    })
    const dialog = await openNew()
    const name = dialog.getByRole('textbox', { name: 'Name' })
    expect(document.activeElement).toBe(name)
    fireEvent.change(name, { target: { value: ' Drogerie ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Anlegen' }))
    await title('Drogerie')
    expect(create).toHaveBeenCalledWith({ name: 'Drogerie' })
    expect(path()).toBe('/shopping/9')
    screen.getByText('Noch keine Artikel')
    expect(
      within(column())
        .getAllByRole('link')
        .map((l) => l.getAttribute('href')),
    ).toEqual(['/shopping/4', '/shopping/9', '/shopping/2'])
  })

  it('creates a list for a group', async () => {
    const create = vi.spyOn(foodly.shopping, 'create').mockResolvedValue(woche)
    const dialog = await openNew()
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Woche' } })
    fireEvent.click(await dialog.findByRole('radio', { name: 'WG' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Anlegen' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'Woche', groupId: 5 }))
  })

  it('does not save a name of 0 or more than 60 characters', async () => {
    const create = vi.spyOn(foodly.shopping, 'create')
    const dialog = await openNew()
    const name = dialog.getByRole('textbox', { name: 'Name' })
    const save = dialog.getByRole('button', { name: 'Anlegen' })
    fireEvent.click(save)
    dialog.getByText('Gib der Liste einen Namen.')
    fireEvent.change(name, { target: { value: 'x'.repeat(61) } })
    dialog.getByText('Höchstens 60 Zeichen.')
    fireEvent.click(save)
    expect(create).not.toHaveBeenCalled()
    fireEvent.change(name, { target: { value: 'x'.repeat(60) } })
    expect(save.getAttribute('aria-disabled')).toBeNull()
  })

  it('keeps the dialog open with the message when saving fails', async () => {
    vi.spyOn(foodly.shopping, 'create').mockRejectedValue(new Error('ging nicht'))
    const dialog = await openNew()
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'X' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Anlegen' }))
    expect((await dialog.findByRole('alert')).textContent).toBe('ging nicht')
  })

  const openAction = async (action: string) => {
    renderPage('/shopping/2')
    await title('Woche')
    openMenu('Woche')
    fireEvent.click(await screen.findByRole('menuitem', { name: action }))
  }

  it('renames a list, here and in the column', async () => {
    const rename = vi.spyOn(foodly.shopping, 'rename').mockResolvedValue({ ...woche, name: 'Samstag', version: 4 })
    await openAction('Umbenennen')
    const dialog = within(await screen.findByRole('dialog', { name: 'Liste umbenennen' }))
    // Whose list it is can't change later.
    expect(dialog.queryByRole('group', { name: 'Für' })).toBeNull()
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Samstag' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await title('Samstag')
    expect(rename).toHaveBeenCalledWith(2, 'Samstag')
    within(column()).getByRole('link', { name: /Samstag/ })
  })

  it('shows the gone state when the list to rename no longer exists', async () => {
    vi.spyOn(foodly.shopping, 'rename').mockRejectedValue(notFound())
    await openAction('Umbenennen')
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Samstag' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await screen.findByText('Diese Liste gibt es nicht mehr')
  })

  it('closes a dialog about the list that Back leaves', async () => {
    renderPage()
    await title('Baumarkt')
    fireEvent.click(within(column()).getByRole('link', { name: /Woche/ }))
    await title('Woche')
    openMenu('Woche')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
    await screen.findByRole('alertdialog')
    act(() => goBack())
    await title('Baumarkt')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('reports a delete that fails after Back closed its dialog', async () => {
    const toastError = vi.spyOn(toast, 'error')
    let fail: (e: Error) => void = () => {}
    vi.spyOn(foodly.shopping, 'remove').mockReturnValue(new Promise((_, reject) => (fail = reject)))
    renderPage()
    await title('Baumarkt')
    fireEvent.click(within(column()).getByRole('link', { name: /Woche/ }))
    await title('Woche')
    openMenu('Woche')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
    act(() => goBack())
    await title('Baumarkt')
    await act(async () => fail(new Error('kaputt')))
    expect(toastError).toHaveBeenCalledWith('„Woche“ wurde nicht gelöscht: kaputt')
  })

  it('says when the groups failed, and offers them after a retry', async () => {
    vi.mocked(foodly.listGroups).mockRejectedValueOnce(new Error('kaputt'))
    const dialog = await openNew()
    await dialog.findByText(/Gruppen konnten nicht geladen werden/)
    fireEvent.click(dialog.getByRole('button', { name: 'Erneut versuchen' }))
    await dialog.findByRole('radio', { name: 'WG' })
  })

  it('puts focus on „Neue Liste“ after deleting, though the next list is still loading', async () => {
    vi.spyOn(foodly.shopping, 'remove').mockResolvedValue(undefined)
    await openAction('Löschen')
    vi.mocked(foodly.shopping.get).mockReturnValue(new Promise(() => {}))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Neue Liste' })))
    expect(path()).toBe('/shopping/4')
  })

  it.each([
    ['deleted here', () => Promise.resolve()],
    ['already deleted by someone else (404)', () => Promise.reject(notFound())],
  ])('deletes a list after asking, then opens another: %s', async (_, answer) => {
    const remove = vi.spyOn(foodly.shopping, 'remove').mockImplementation(answer)
    await openAction('Löschen')
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Liste löschen?' }))
    dialog.getByText('„Woche“ wird mit allen Artikeln gelöscht, für alle in der Gruppe.')
    expect(remove).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))
    await title('Baumarkt')
    expect(remove).toHaveBeenCalledWith(2)
    expect(within(column()).getAllByRole('link')).toHaveLength(1)
  })
})

describe('on the phone', () => {
  beforeEach(() => {
    setViewport(390)
    setCoarsePointer(true)
  })

  it('switches lists from the title', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Baumarkt, Liste wechseln' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Einkaufslisten' }))
    fireEvent.click(sheet.getByRole('link', { name: /Woche/ }))
    await screen.findByRole('button', { name: 'Woche, Liste wechseln' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('opens „Neue Liste“ from the sheet without the keyboard', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Baumarkt, Liste wechseln' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Einkaufslisten' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Neue Liste' }))
    const dialog = await screen.findByRole('dialog', { name: 'Neue Liste' })
    await act(async () => {})
    expect(document.activeElement).not.toBe(within(dialog).getByRole('textbox', { name: 'Name' }))
  })

  const openSwitcher = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `${name}, Liste wechseln` }))
    return within(await screen.findByRole('dialog', { name: 'Einkaufslisten' }))
  }

  it('reports failed lists in the sheet and retries them', async () => {
    vi.mocked(foodly.shopping.lists).mockRejectedValueOnce(new Error('kaputt'))
    renderPage('/shopping/4')
    const sheet = await openSwitcher('Baumarkt')
    await sheet.findByText('Listen konnten nicht geladen werden')
    fireEvent.click(sheet.getByRole('button', { name: 'Erneut versuchen' }))
    await sheet.findByRole('link', { name: /Woche/ })
  })

  it('still switches when the open list fails, keeping focus on the title', async () => {
    vi.mocked(foodly.shopping.get).mockRejectedValueOnce(new ApiError('HTTP 500', 500))
    renderPage('/shopping/4')
    await screen.findByText('Liste konnte nicht geladen werden')
    const sheet = await openSwitcher('Baumarkt')
    vi.mocked(foodly.shopping.get).mockReturnValueOnce(new Promise(() => {}))
    fireEvent.click(sheet.getByRole('link', { name: /Woche/ }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Woche, Liste wechseln' })),
    )
    screen.getByTestId('shopping-list-skeleton')
  })

  it('offers the other lists from a list that is gone', async () => {
    renderPage('/shopping/99')
    await screen.findByText('Diese Liste gibt es nicht mehr')
    const sheet = await openSwitcher('Einkaufslisten')
    sheet.getByRole('link', { name: /Baumarkt/ })
  })

  it('returns focus to the title after cancelling „Neue Liste“', async () => {
    renderPage('/shopping/4')
    const sheet = await openSwitcher('Baumarkt')
    fireEvent.click(sheet.getByRole('button', { name: 'Neue Liste' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Neue Liste' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Baumarkt, Liste wechseln' })),
    )
  })
})
