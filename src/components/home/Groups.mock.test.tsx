// The groups tile in mock mode, with the API spied on: its empty and error states.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../catalog/CatalogProvider', () => ({ useCurrentUserId: () => 1 }))

// groupsSupported is decided when src/api loads, so both are imported fresh with VITE_MOCK=1.
let api: typeof import('../../api')
let Groups: typeof import('./Groups').Groups
let sections: typeof import('./HomeSections')

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../../api')
  ;({ Groups } = await import('./Groups'))
  sections = await import('./HomeSections')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function renderTile() {
  const { HomeSectionsProvider, NothingToShow } = sections
  return render(
    <MemoryRouter useTransitions={false}>
      <HomeSectionsProvider>
        <Groups />
        <NothingToShow />
      </HomeSectionsProvider>
    </MemoryRouter>,
  )
}

const group = { id: 1, name: 'WG Küche', owner: 1, members: [1, 2] }

describe('Groups (mock mode)', () => {
  it('hides itself without groups and counts as empty', async () => {
    vi.spyOn(api.foodly, 'listGroups').mockResolvedValue([])
    renderTile()
    await screen.findByText('Noch nichts zu sehen')
    expect(screen.queryByRole('region', { name: 'Gruppen' })).toBeNull()
  })

  it('counts the owner once although also listed as member', async () => {
    vi.spyOn(api.foodly, 'listGroups').mockResolvedValue([group])
    renderTile()
    const link = await within(await screen.findByRole('region', { name: 'Gruppen' })).findByRole('link')
    expect(link.textContent).toBe('WG Küche2 Mitglieder')
    expect(screen.queryByText('Noch nichts zu sehen')).toBeNull()
  })

  it('shows an error with retry, and retrying loads again', async () => {
    const list = vi
      .spyOn(api.foodly, 'listGroups')
      .mockRejectedValueOnce(new Error('Server weg'))
      .mockResolvedValueOnce([group])
    renderTile()
    const region = await screen.findByRole('region', { name: 'Gruppen' })
    fireEvent.click(await within(region).findByRole('button', { name: /erneut/i }))
    await waitFor(() => expect(within(region).getAllByRole('link')).toHaveLength(1))
    expect(list).toHaveBeenCalledTimes(2)
  })
})
