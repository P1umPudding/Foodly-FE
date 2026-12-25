// Creating, editing and deleting categories need the server (#452): offline the controls are blocked with a hint,
// assigning existing categories stays.
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryAssignPanel } from './CategoryAssignPanel'
import { CategoryEditorCard } from './CategoryEditorCard'
import { DeleteCategoryDialog } from './DeleteCategoryDialog'
import type { CategoryAssign } from './useCategoryAssign'
import type { UserCategory } from '../../api/protocol'

const actions = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), remove: vi.fn() }))
const network = vi.hoisted(() => ({ offline: true }))
vi.mock('../../catalog/useCategoryActions', () => ({ useCategoryActions: () => actions }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
}))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => network.offline }))

const pasta: UserCategory = {
  id: 4,
  user: 1,
  name: 'Pasta',
  recipes: [],
  order: 0,
  color: '#e11d48',
  colorLight: null,
  colorDark: null,
}

const description = (el: HTMLElement) => document.getElementById(el.getAttribute('aria-describedby') ?? '')?.textContent

beforeEach(() => {
  network.offline = true
  actions.create.mockReset()
  actions.update.mockReset()
  actions.remove.mockReset()
})

describe('category actions offline', () => {
  it('the editor keeps its draft but does not save, and says why', () => {
    render(<CategoryEditorCard category={null} onClose={vi.fn()} />)
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Suppen' } })
    const save = screen.getByRole('button', { name: 'Speichern' })
    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(description(save)).toBe('Speichern ist offline nicht möglich.')
    expect(description(name)).toBe('Speichern ist offline nicht möglich.')
    fireEvent.submit(name.closest('form')!)
    expect(actions.create).not.toHaveBeenCalled()
  })

  it('the editor saves as before online', () => {
    network.offline = false
    actions.create.mockResolvedValue(pasta)
    render(<CategoryEditorCard category={null} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Suppen' } })
    const save = screen.getByRole('button', { name: 'Speichern' })
    expect(save.getAttribute('aria-describedby')).toBeNull()
    fireEvent.click(save)
    expect(actions.create).toHaveBeenCalled()
  })

  it('a form opened online blocks its save once the connection drops, and keeps the draft', () => {
    network.offline = false
    const { rerender } = render(<CategoryEditorCard category={pasta} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Nudeln' } })
    network.offline = true
    rerender(<CategoryEditorCard category={pasta} onClose={vi.fn()} />)
    const save = screen.getByRole('button', { name: 'Speichern' })
    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(description(save)).toBe('Speichern ist offline nicht möglich.')
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Nudeln')
    fireEvent.click(save)
    expect(actions.update).not.toHaveBeenCalled()
  })

  it('a delete dialog opened online blocks its confirm once the connection drops', () => {
    network.offline = false
    const { rerender } = render(<DeleteCategoryDialog open onClose={vi.fn()} category={pasta} />)
    expect(screen.getByRole('button', { name: 'Löschen' }).getAttribute('aria-disabled')).toBe('false')
    network.offline = true
    rerender(<DeleteCategoryDialog open onClose={vi.fn()} category={pasta} />)
    const confirm = screen.getByRole('button', { name: 'Löschen' })
    expect(confirm.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(confirm)
    expect(actions.remove).not.toHaveBeenCalled()
  })

  it('the delete dialog does not delete, and says why', () => {
    render(<DeleteCategoryDialog open onClose={vi.fn()} category={pasta} />)
    const confirm = screen.getByRole('button', { name: 'Löschen' })
    expect(confirm.getAttribute('aria-disabled')).toBe('true')
    expect(description(confirm)).toBe('Löschen ist offline nicht möglich.')
    fireEvent.click(confirm)
    expect(actions.remove).not.toHaveBeenCalled()
  })

  it('the assign panel blocks creating a category but still assigns existing ones', () => {
    const assign: CategoryAssign = {
      checked: (c) => c.recipes.includes(5),
      pending: new Set(),
      creating: false,
      error: null,
      open: true,
      onOpenChange: vi.fn(),
      newName: 'Neu',
      setNewName: vi.fn(),
      createAndAssign: vi.fn().mockResolvedValue(true),
      canToggle: () => true,
      addsLater: () => true,
      toggle: vi.fn(),
    }
    render(
      <CategoryAssignPanel
        categories={{ list: [pasta], status: 'ready', error: null, retry: () => {} }}
        assign={assign}
        variant="popover"
      />,
    )
    const create = screen.getByRole('button', { name: 'Anlegen' })
    expect(create.getAttribute('aria-disabled')).toBe('true')
    expect(description(create)).toBe('Kategorie anlegen ist offline nicht möglich.')
    expect(screen.getByRole('textbox', { name: 'Neue Kategorie' }).hasAttribute('readonly')).toBe(true)
    fireEvent.click(create)
    expect(assign.createAndAssign).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('Pasta'))
    expect(assign.toggle).toHaveBeenCalledWith(pasta)
  })
})
