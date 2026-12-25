// The group page against the API (REST, the test default), with foodly spied on (#481).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { setViewport } from '../test/viewport'
import { GroupPage } from './GroupPage'
import type { Group } from '../api/protocol'

const me = vi.hoisted(() => ({ id: 1 }))
vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => me.id,
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useRefreshCategories: () => () => {},
  useUsers: () => [],
  useUser: () => undefined,
  useUserLookup: () => ({ user: undefined, unknown: true }),
  useUsersSettled: () => ({ users: [], settled: true }),
  useTags: () => ({ byId: {}, list: [], status: 'ready', hasLocal: () => false, refresh: () => {} }),
}))

const toast = vi.hoisted(() => ({ success: vi.fn() }))
vi.mock('@postxl/ui-components', async (original) => ({
  ...(await original<typeof import('@postxl/ui-components')>()),
  toast,
}))

// A small store, so a connection dropping while a dialog is open re-renders like the real hook.
const network = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  let offline = false
  return {
    get offline() {
      return offline
    },
    set offline(next: boolean) {
      offline = next
      listeners.forEach((l) => l())
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
})
vi.mock('../hooks/useOffline', async () => {
  const { useSyncExternalStore } = await import('react')
  return { useOffline: () => useSyncExternalStore(network.subscribe, () => network.offline) }
})

const group: Group = { id: 4, name: 'WG', owner: 1, members: [2, 3] }

function renderPage(path = '/groups/4') {
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <TooltipProvider>
        <Routes>
          <Route path="/groups/:id" element={<GroupPage />} />
          <Route path="/" element={<h1>Start</h1>} />
          <Route path="/groups" element={<h1>Gruppen</h1>} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  setViewport(1200)
  me.id = 1
  network.offline = false
  toast.success.mockClear()
  vi.spyOn(foodly, 'searchRecipes').mockResolvedValue({ items: [], cursor: null })
})
afterEach(() => vi.restoreAllMocks())

describe('GroupPage', () => {
  // AC 3
  it('loads the recipes with filters.group and shows the empty hint', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    await screen.findByText('Noch keine Rezepte mit dieser Gruppe geteilt')
    screen.getByText('Teile ein Rezept über „Teilen“ → „Gruppe hinzufügen“.')
    expect(foodly.searchRecipes).toHaveBeenCalledWith(expect.objectContaining({ filters: { group: 4 } }), 1)
    await screen.findByText('3 Mitglieder · 0 Rezepte')
  })

  it('shows a member neither Bearbeiten nor Löschen', async () => {
    me.id = 2
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Gruppe löschen' })).toBeNull()
  })

  it('lets the owner rename the group', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    const update = vi.spyOn(foodly, 'updateGroup').mockResolvedValue({ ...group, name: 'WG Küche' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const name = await screen.findByLabelText('Name')
    expect((name as HTMLInputElement).value).toBe('WG')
    fireEvent.change(name, { target: { value: 'WG Küche' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await screen.findByRole('heading', { level: 1, name: 'WG Küche' })
    expect(update).toHaveBeenCalledWith(4, { name: 'WG Küche', members: [2, 3] })
  })

  it('reloads the recipes after the members changed', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    vi.spyOn(foodly, 'updateGroup').mockResolvedValue({ ...group, members: [2] })
    renderPage()
    await screen.findByText('Noch keine Rezepte mit dieser Gruppe geteilt')
    expect(foodly.searchRecipes).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Unbekannte Person entfernen' }))[1])
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await screen.findByText('2 Mitglieder · 0 Rezepte')
    expect(foodly.searchRecipes).toHaveBeenCalledTimes(2)
  })

  it('deletes after the confirmation and goes back to the start page', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    const del = vi.spyOn(foodly, 'deleteGroup').mockResolvedValue()
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    // Its own button: an ⋯ with only „Löschen“ would be a menu with one entry (#520).
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe löschen' }))
    expect(del).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    await screen.findByRole('heading', { level: 1, name: 'Start' })
    expect(del).toHaveBeenCalledWith(4)
  })

  it.each([1200, 390])('returns focus to „Gruppe löschen“ when the dialog is cancelled (width %i)', async (width) => {
    setViewport(width)
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    const button = screen.getByRole('button', { name: 'Gruppe löschen' })
    fireEvent.click(button)
    fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(button))
  })

  it('disables „Gruppe löschen“ offline, with the hint', async () => {
    network.offline = true
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
    const del = vi.spyOn(foodly, 'deleteGroup').mockResolvedValue()
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    const button = screen.getByRole('button', { name: 'Gruppe löschen' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const hint = document.getElementById(button.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toBe('Bearbeiten und Löschen sind offline nicht möglich.')
    fireEvent.click(button)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(del).not.toHaveBeenCalled()
  })

  // AC 4
  describe('Gruppe verlassen (#544)', () => {
    it('is offered to a member, not to the owner', async () => {
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      renderPage()
      await screen.findByRole('heading', { level: 1, name: 'WG' })
      expect(screen.queryByRole('button', { name: 'Gruppe verlassen' })).toBeNull()
    })

    it('leaves after the confirmation, toasts and goes to the group list', async () => {
      me.id = 2
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      const leave = vi.spyOn(foodly, 'leaveGroup').mockResolvedValue()
      renderPage()
      await screen.findByRole('heading', { level: 1, name: 'WG' })
      expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Gruppe verlassen' }))
      const dialog = await screen.findByRole('alertdialog')
      expect(dialog.textContent).toContain('Gruppe ‚WG‘ verlassen?')
      expect(dialog.textContent).toContain(
        'Du siehst sie danach nicht mehr. Rezepte, die nur über die Gruppe mit dir geteilt sind, siehst du dann auch nicht mehr.',
      )
      expect(leave).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Verlassen' }))
      await screen.findByRole('heading', { level: 1, name: 'Gruppen' })
      expect(leave).toHaveBeenCalledWith(4)
      expect(toast.success).toHaveBeenCalledWith('Gruppe verlassen')
    })

    it('does nothing on „Abbrechen“ and returns focus to the button', async () => {
      me.id = 2
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      const leave = vi.spyOn(foodly, 'leaveGroup').mockResolvedValue()
      renderPage()
      await screen.findByRole('heading', { level: 1, name: 'WG' })
      const button = screen.getByRole('button', { name: 'Gruppe verlassen' })
      fireEvent.click(button)
      fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(button))
      expect(leave).not.toHaveBeenCalled()
      screen.getByRole('heading', { level: 1, name: 'WG' })
    })

    it('keeps the dialog open with the error when leaving fails', async () => {
      me.id = 2
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      vi.spyOn(foodly, 'leaveGroup').mockRejectedValue(new Error('down'))
      renderPage()
      fireEvent.click(await screen.findByRole('button', { name: 'Gruppe verlassen' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Verlassen' }))
      await screen.findByRole('alert')
      expect(screen.getByRole('alertdialog')).toBeTruthy()
      expect(toast.success).not.toHaveBeenCalled()
    })

    it('holds the confirm of a dialog opened online once the connection drops', async () => {
      me.id = 2
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      const leave = vi.spyOn(foodly, 'leaveGroup').mockResolvedValue()
      renderPage()
      fireEvent.click(await screen.findByRole('button', { name: 'Gruppe verlassen' }))
      const confirm = await screen.findByRole('button', { name: 'Verlassen' })
      act(() => {
        network.offline = true
      })
      expect(confirm.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(confirm)
      expect(leave).not.toHaveBeenCalled()
      expect(screen.getByRole('alertdialog')).toBeTruthy()
    })

    it('is disabled offline, with the hint', async () => {
      me.id = 2
      network.offline = true
      vi.spyOn(foodly, 'getGroup').mockResolvedValue(group)
      const leave = vi.spyOn(foodly, 'leaveGroup').mockResolvedValue()
      renderPage()
      await screen.findByRole('heading', { level: 1, name: 'WG' })
      const button = screen.getByRole('button', { name: 'Gruppe verlassen' })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      const hint = document.getElementById(button.getAttribute('aria-describedby') ?? '')
      expect(hint?.textContent).toBe('Verlassen ist offline nicht möglich.')
      fireEvent.click(button)
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(leave).not.toHaveBeenCalled()
    })
  })

  it('renders NotFound for an unknown group', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue(null)
    renderPage()
    await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })
    expect(foodly.searchRecipes).not.toHaveBeenCalled()
  })

  it('renders NotFound for a non-numeric id without asking', async () => {
    const get = vi.spyOn(foodly, 'getGroup')
    renderPage('/groups/abc')
    await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' })
    expect(get).not.toHaveBeenCalled()
  })

  it('shows an ErrorState with „Erneut versuchen“ when loading fails', async () => {
    const get = vi.spyOn(foodly, 'getGroup').mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(group)
    renderPage()
    await screen.findByText('Gruppe konnte nicht geladen werden')
    fireEvent.click(screen.getByRole('button', { name: /Erneut versuchen/ }))
    await screen.findByRole('heading', { level: 1, name: 'WG' })
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  })

  it('shows up to 8 member avatars and „+n“ for the rest', async () => {
    vi.spyOn(foodly, 'getGroup').mockResolvedValue({ ...group, members: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] })
    renderPage()
    const list = await screen.findByRole('list', { name: 'Mitglieder' })
    expect(list.querySelectorAll('li')).toHaveLength(9)
    expect(list.textContent).toContain('+3')
  })
})
