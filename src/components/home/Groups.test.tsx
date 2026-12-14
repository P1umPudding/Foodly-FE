// The groups section of the start page (#481): real groups from the API, „Neue Gruppe“, empty and error states.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { setViewport } from '../../test/viewport'
import { Groups } from './Groups'
import { HomeSectionsProvider, NothingToShow } from './HomeSections'

vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useUserLookup: () => ({ user: { id: 1, name: 'Kolja', profilePicture: null }, unknown: false }),
  useUsersSettled: () => ({ users: [], settled: true }),
}))

function renderTile() {
  return render(
    <MemoryRouter useTransitions={false} initialEntries={['/']}>
      <TooltipProvider>
        <Routes>
          <Route
            path="/"
            element={
              <HomeSectionsProvider>
                <Groups />
                <NothingToShow />
              </HomeSectionsProvider>
            }
          />
          <Route path="/groups/:id" element={<p>Gruppenseite</p>} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const group = { id: 1, name: 'WG Küche', owner: 1, members: [1, 2] }

beforeEach(() => setViewport(1200))
afterEach(() => vi.restoreAllMocks())

describe('Groups', () => {
  it('lists the groups from GET /groups by name; there is no „Gruppen kommen bald“ any more', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([
      { ...group, id: 2, name: 'Zelt', owner: 3, members: [3, 4] },
      group,
    ])
    renderTile()
    const region = await screen.findByRole('region', { name: 'Gruppen' })
    const list = await within(region).findByRole('list', { name: 'Meine Gruppen' })
    const links = within(list).getAllByRole('link')
    // The owner counts once although also listed as member. Mine say so; another owner's name shows once known.
    expect(links.map((l) => l.textContent)).toEqual(['WG Küche2 Mitglieder · Von dir', 'Zelt2 Mitglieder · von Kolja'])
    expect(links[0].getAttribute('href')).toBe('/groups/1')
    expect(within(region).getByRole('link', { name: 'Alle Gruppen' }).getAttribute('href')).toBe('/groups')
    within(region).getByRole('button', { name: 'Neue Gruppe' })
    expect(screen.queryByText('Gruppen kommen bald.')).toBeNull()
    expect(screen.queryByText('Noch nichts zu sehen')).toBeNull()
  })

  it('offers the first group when there is none', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
    renderTile()
    const region = await screen.findByRole('region', { name: 'Gruppen' })
    await within(region).findByText('Noch keine Gruppen')
    within(region).getByText('Mit einer Gruppe teilst du Rezepte mit mehreren Leuten auf einmal.')
    // One „Neue Gruppe“: the empty card's, not a second one in the head.
    expect(within(region).getAllByRole('button', { name: 'Neue Gruppe' })).toHaveLength(1)
  })

  it('shows an error with retry, and retrying loads again', async () => {
    const list = vi
      .spyOn(foodly, 'listGroups')
      .mockRejectedValueOnce(new Error('Server weg'))
      .mockResolvedValueOnce([group])
    renderTile()
    const region = await screen.findByRole('region', { name: 'Gruppen' })
    fireEvent.click(await within(region).findByRole('button', { name: /erneut/i }))
    await waitFor(() =>
      expect(within(within(region).getByRole('list', { name: 'Meine Gruppen' })).getAllByRole('link')).toHaveLength(1),
    )
    expect(list).toHaveBeenCalledTimes(2)
  })

  // AC 2
  it('creates a group with name and members and opens its page; an empty name cannot be saved', async () => {
    vi.spyOn(foodly, 'listGroups').mockResolvedValue([group])
    vi.spyOn(foodly, 'searchUsers').mockResolvedValue([{ id: 3, name: 'Jonas', profilePicture: null }])
    const create = vi.spyOn(foodly, 'createGroup').mockResolvedValue({ id: 9, name: 'Laufen', owner: 1, members: [3] })
    renderTile()
    fireEvent.click(await screen.findByRole('button', { name: 'Neue Gruppe' }))
    const dialog = await screen.findByRole('dialog', { name: 'Neue Gruppe' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }))
    within(dialog).getByText('Gib der Gruppe einen Namen.')
    expect(create).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: '  Laufen ' } })
    fireEvent.change(within(dialog).getByLabelText('Person hinzufügen'), { target: { value: 'jo' } })
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Jonas hinzufügen' }, { timeout: 2000 }))
    // No roles in a group.
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erstellen' }))
    await screen.findByText('Gruppenseite')
    expect(create).toHaveBeenCalledWith({ name: 'Laufen', members: [3] })
  })
})
