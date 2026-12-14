import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { setViewport } from '../../test/viewport'
import { GroupEditDialog } from './GroupEditDialog'
import type { Group } from '../../api/protocol'

vi.mock('../../catalog/CatalogProvider', () => ({
  useUserLookup: (id: number) => ({ user: { id, name: `P${id}`, profilePicture: null }, unknown: false }),
  useUsersSettled: (ids: number[]) => ({
    users: ids.map((id) => ({ id, name: `P${id}`, profilePicture: null })),
    settled: true,
  }),
}))

function renderDialog(group: Group | null) {
  const onClose = vi.fn()
  const onSaved = vi.fn()
  render(
    <TooltipProvider>
      <GroupEditDialog open onClose={onClose} group={group} me={1} onSaved={onSaved} />
    </TooltipProvider>,
  )
  return { onClose, onSaved }
}

beforeEach(() => setViewport(1200))
afterEach(() => vi.restoreAllMocks())

describe('GroupEditDialog', () => {
  it('says the name is missing when leaving the empty field', async () => {
    renderDialog(null)
    const name = screen.getByLabelText('Name')
    await waitFor(() => expect(document.activeElement).toBe(name))
    expect(name.getAttribute('maxLength')).toBe('60')
    fireEvent.blur(name)
    screen.getByText('Gib der Gruppe einen Namen.')
    fireEvent.change(name, { target: { value: 'A' } })
    expect(screen.queryByText('Gib der Gruppe einen Namen.')).toBeNull()
  })

  it('saves name and members with PUT and shows the owner as Besitzer', async () => {
    const update = vi.spyOn(foodly, 'updateGroup').mockResolvedValue({ id: 4, name: 'WG', owner: 1, members: [3] })
    const { onSaved, onClose } = renderDialog({ id: 4, name: 'WG', owner: 1, members: [2, 3] })
    screen.getByText('Besitzer')
    screen.getByText('Mitglieder')
    fireEvent.click(screen.getByRole('button', { name: 'P2 entfernen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(update).toHaveBeenCalledWith(4, { name: 'WG', members: [3] })
    expect(onSaved).toHaveBeenCalledWith({ id: 4, name: 'WG', owner: 1, members: [3] })
  })

  it('stops at 50 members before asking the server', () => {
    const update = vi.spyOn(foodly, 'updateGroup')
    const members = Array.from({ length: 51 }, (_, i) => i + 2)
    renderDialog({ id: 4, name: 'Groß', owner: 1, members })
    screen.getByText('Eine Gruppe hat höchstens 50 Mitglieder.')
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps the input and shows an error when saving fails', async () => {
    vi.spyOn(foodly, 'createGroup').mockRejectedValue(new Error('down'))
    const { onClose } = renderDialog(null)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Neu' } })
    fireEvent.click(screen.getByRole('button', { name: 'Erstellen' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Speichern hat nicht geklappt. Bitte versuch es noch einmal.',
    )
    expect(onClose).not.toHaveBeenCalled()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Neu')
  })
})
