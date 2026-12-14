// The /groups overview against the API (REST, the test default), with foodly spied on (#495).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { NetworkError } from '../api/http'
import type { Group } from '../api/protocol'
import { setViewport } from '../test/viewport'
import { Groups } from './Groups'

const me = vi.hoisted(() => ({ id: 1 }))
const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => me.id,
  useUsers: () => [],
  useUserLookup: (id: number) => ({ user: id === 7 ? { id: 7, name: 'Anna', profilePicture: null } : undefined }),
  useUsersSettled: () => ({ users: [], settled: true }),
}))
vi.mock('../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const mine: Group = { id: 4, name: 'WG', owner: 1, members: [2, 3] }
const theirs: Group = { id: 5, name: 'Familie', owner: 7, members: [1] }
const other: Group = { id: 6, name: 'Zelt', owner: 1, members: [] }

function renderPage() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/groups']}>
      <TooltipProvider>
        <Routes>
          <Route path="/groups" element={<Groups />} />
          <Route path="/groups/:id" element={<h1>Gruppenseite</h1>} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const rows = async () => within(await screen.findByRole('list', { name: 'Meine Gruppen' })).getAllByRole('listitem')
const openMenu = (name: string) =>
  fireEvent.pointerDown(screen.getByRole('button', { name: `Aktionen für „${name}“` }), { button: 0, ctrlKey: false })

beforeEach(() => {
  setViewport(1200)
  me.id = 1
  network.offline = false
})
afterEach(() => vi.restoreAllMocks())

describe('Groups', () => {
  it('lists every group by name, each linking to its page, with members and owner', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([other, mine, theirs])
    renderPage()
    const items = await rows()
    expect(items.map((li) => within(li).getByRole('link').textContent)).toEqual([
      'Familie2 Mitglieder · von Anna',
      'WG3 Mitglieder · von dir',
      'Zelt1 Mitglied · von dir',
    ])
    expect(within(items[0]).getByRole('link').getAttribute('href')).toBe('/groups/5')
    screen.getByRole('heading', { level: 1, name: 'Gruppen' })
  })

  it('shows the owner the actions on their groups only; members see none', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine, theirs])
    renderPage()
    await rows()
    screen.getByRole('button', { name: 'Aktionen für „WG“' })
    expect(screen.queryByRole('button', { name: 'Aktionen für „Familie“' })).toBeNull()
  })

  it('creates a group from „Neue Gruppe“ and opens its page', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine])
    const create = vi.spyOn(foodly, 'createGroup').mockResolvedValue({ ...mine, id: 9, name: 'Neu' })
    renderPage()
    await rows()
    fireEvent.click(screen.getByRole('button', { name: 'Neue Gruppe' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Neu' } })
    fireEvent.click(screen.getByRole('button', { name: 'Erstellen' }))
    await screen.findByRole('heading', { level: 1, name: 'Gruppenseite' })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Neu' }))
  })

  it('renames a group in place, without reloading the list', async () => {
    const list = vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine, other])
    vi.spyOn(foodly, 'updateGroup').mockResolvedValue({ ...mine, name: 'Abendessen' })
    renderPage()
    await rows()
    openMenu('WG')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Abendessen' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(async () =>
      expect((await rows()).map((li) => within(li).getByRole('link').textContent)).toEqual([
        'Abendessen3 Mitglieder · von dir',
        'Zelt1 Mitglied · von dir',
      ]),
    )
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('deletes a group after the confirmation and drops its row', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine, other])
    const del = vi.spyOn(foodly, 'deleteGroup').mockResolvedValue()
    renderPage()
    await rows()
    openMenu('WG')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
    expect(del).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: /^WG/ })).toBeNull())
    expect(del).toHaveBeenCalledWith(4)
    expect(await rows()).toHaveLength(1)
  })

  it('shows skeleton rows while loading', async () => {
    vi.spyOn(foodly, 'listGroups').mockReturnValue(new Promise(() => {}))
    renderPage()
    await screen.findByTestId('groups-page-skeleton')
  })

  it('offers the first group when there is none', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderPage()
    await screen.findByText('Noch keine Gruppen')
    expect(screen.getAllByRole('button', { name: 'Neue Gruppe' })).toHaveLength(1)
  })

  it('shows an error with „Erneut versuchen“, and retrying loads again', async () => {
    const list = vi.spyOn(foodly, 'listGroups').mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([mine])
    renderPage()
    await screen.findByText('Gruppen konnten nicht geladen werden')
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    expect(await rows()).toHaveLength(1)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('keeps „Neue Gruppe“ in the error state', async () => {
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new Error('down'))
    renderPage()
    await screen.findByText('Gruppen konnten nicht geladen werden')
    screen.getByRole('button', { name: 'Neue Gruppe' })
  })

  it('opened offline without a loaded list, shows the error with retry and the offline hint', async () => {
    network.offline = true
    vi.spyOn(foodly, 'listGroups').mockRejectedValue(new NetworkError(new TypeError('Failed to fetch')))
    renderPage()
    await screen.findByText('Gruppen konnten nicht geladen werden')
    screen.getByRole('button', { name: /Erneut versuchen/ })
    screen.getByText('Gruppen anlegen, bearbeiten und löschen ist offline nicht möglich.')
  })

  it("returns focus to the row's ⋯ after saving, and to „Neue Gruppe“ after deleting", async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine])
    vi.spyOn(foodly, 'updateGroup').mockResolvedValue({ ...mine, name: 'WG 2' })
    vi.spyOn(foodly, 'deleteGroup').mockResolvedValue()
    renderPage()
    await rows()
    openMenu('WG')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'WG 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „WG 2“' })),
    )
    openMenu('WG 2')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Löschen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    // The last group gone: focus lands on the empty card's „Neue Gruppe“.
    await screen.findByText('Noch keine Gruppen')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Neue Gruppe' })))
  })

  it('offline keeps a loaded list but disables creating, editing and deleting with a hint', async () => {
    network.offline = true
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([mine])
    renderPage()
    await rows()
    const hint = screen.getByText('Gruppen anlegen, bearbeiten und löschen ist offline nicht möglich.')
    const create = screen.getByRole('button', { name: 'Neue Gruppe' })
    expect(create.getAttribute('aria-disabled')).toBe('true')
    expect(create.getAttribute('aria-describedby')).toBe(hint.id)
    fireEvent.click(create)
    expect(screen.queryByRole('dialog')).toBeNull()
    openMenu('WG')
    expect((await screen.findByRole('menuitem', { name: 'Bearbeiten' })).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('menuitem', { name: 'Löschen' }).getAttribute('aria-disabled')).toBe('true')
  })
})
