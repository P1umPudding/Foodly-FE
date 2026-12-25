import { useRef, type ReactElement } from 'react'
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { Recipe } from '../api/protocol'
import { AdminFormDialog } from '../components/admin/AdminFormDialog'
import { CategoryEditDialog } from '../components/category/CategoryEditDialog'
import { CategoryEditorCard } from '../components/category/CategoryEditorCard'
import { ImportRecipeDialog } from '../components/editor/ImportRecipeDialog'
import { IngredientSheet } from '../components/editor/IngredientSheet'
import { PasteIngredientsDialog } from '../components/editor/PasteIngredientsDialog'
import { GroupEditDialog } from '../components/group/GroupEditDialog'
import { ChangePasswordDialog } from '../components/profile/ChangePasswordDialog'
import { ProfileEditDialog } from '../components/profile/ProfileEditDialog'
import { ShareRecipeDialog } from '../components/recipe/ShareRecipeDialog'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { useFocusOnMount, useFocusOnOpen } from './useFocusOnOpen'

vi.mock('../catalog/CatalogProvider', () => {
  const ready = { byId: {}, list: [], status: 'ready' }
  const nothing = () => undefined
  return {
    useCurrentUserId: () => 1,
    useTags: () => ready,
    useIngredients: () => ready,
    useCategories: () => ready,
    useCategoryWriter: () => ({ patch: nothing, reorder: nothing, refresh: nothing }),
    useRefreshCategories: () => nothing,
    useSetMe: () => nothing,
    useUserLookup: () => ({ user: undefined, unknown: true }),
    useUsersSettled: () => ({ users: [], settled: true }),
  }
})

const noop = () => {}
const RECIPE: Recipe = {
  id: 5,
  owner: 1,
  editors: [],
  viewers: [],
  createdAt: null,
  updatedAt: null,
  myAccessSince: null,
  name: 'Suppe',
  tags: [],
  source: null,
  rating: [],
  time: null,
  workMinutes: null,
  overallMinutes: null,
  sizeNumber: null,
  sizeText: null,
  notes: [],
  mainImage: null,
  images: [],
  sections: [],
}

// Each place named in #639, with the field it focuses for a mouse.
const PLACES: [string, ReactElement, string][] = [
  ['CategoryEditDialog', <CategoryEditDialog open onClose={noop} category={null} />, 'Name'],
  ['CategoryEditorCard', <CategoryEditorCard onClose={noop} category={null} />, 'Name'],
  ['GroupEditDialog', <GroupEditDialog open onClose={noop} group={null} me={1} onSaved={noop} />, 'Name'],
  [
    'ProfileEditDialog',
    <ProfileEditDialog open onClose={noop} me={{ id: 1, name: 'Kolja', profilePicture: null }} />,
    'Name',
  ],
  ['ChangePasswordDialog', <ChangePasswordDialog open onClose={noop} />, 'Aktuelles Passwort'],
  ['PasteIngredientsDialog', <PasteIngredientsDialog open onClose={noop} onInsert={noop} />, 'Zutaten, eine pro Zeile'],
  ['ImportRecipeDialog', <ImportRecipeDialog open onClose={noop} onImported={noop} />, 'Webadresse des Rezepts'],
  [
    'IngredientSheet',
    <IngredientSheet
      open
      focusAmount
      line={{ key: 1, ingredient: null, text: '', displayName: null, amount: '', unit: '' }}
      canMoveUp={false}
      canMoveDown={false}
      onChange={noop}
      onUp={noop}
      onDown={noop}
      onRemove={noop}
      onClose={noop}
      onCloseAutoFocus={noop}
    />,
    'Menge',
  ],
  [
    'ShareRecipeDialog',
    <ShareRecipeDialog open onClose={noop} recipe={RECIPE} onSaved={noop} onTransferred={noop} />,
    'Person hinzufügen',
  ],
]

const show = (ui: ReactElement) =>
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>{ui}</TooltipProvider>
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  setCoarsePointer(false)
  vi.restoreAllMocks()
})

describe.each(PLACES)('%s', (_name, ui, label) => {
  it.each([1200, 390])('focuses its field for a mouse at %i px', async (width) => {
    setViewport(width)
    show(ui)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(label)))
  })

  // A tablet is wide and has an on-screen keyboard, too.
  it.each([1200, 390])('focuses itself, no field, on touch at %i px', async (width) => {
    setCoarsePointer(true)
    setViewport(width)
    show(ui)
    const field = screen.getByLabelText(label)
    const container = field.closest('[role="dialog"]') ?? field.closest('form')
    await waitFor(() => expect(document.activeElement).toBe(container))
  })
})

describe('AdminFormDialog without a field of its own to focus', () => {
  const dialog = (
    <AdminFormDialog
      open
      onClose={noop}
      title="Zuordnen"
      description="Zuordnen"
      submitLabel="Zuordnen"
      pending={false}
      error={null}
      onSubmit={noop}
    >
      <input aria-label="Zutat" />
    </AdminFormDialog>
  )

  it('leaves the first field to a mouse, but focuses itself on touch', async () => {
    setViewport(1200)
    show(dialog)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Zutat')))
    cleanup()
    setCoarsePointer(true)
    show(dialog)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')))
  })
})

describe('the helpers', () => {
  function openWith(field: Parameters<typeof useFocusOnOpen>[0]) {
    const container = document.createElement('div')
    container.tabIndex = -1
    container.innerHTML = '<input id="a" />'
    document.body.append(container)
    const { result } = renderHook(() => useFocusOnOpen(field))
    const event = new Event('open', { cancelable: true })
    container.addEventListener('open', result.current)
    container.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    return container
  }

  it('finds the field by selector, and falls back to the container without one', () => {
    expect(openWith('#a').firstElementChild).toBe(document.activeElement)
    expect(openWith({ current: null })).toBe(document.activeElement)
    setCoarsePointer(true)
    expect(openWith('#a')).toBe(document.activeElement)
  })

  it('focuses on mount only, not again when the pointer changes', () => {
    function Form() {
      const form = useRef<HTMLFormElement>(null)
      const field = useRef<HTMLInputElement>(null)
      useFocusOnMount(field, form)
      return (
        <form ref={form} tabIndex={-1} aria-label="Formular">
          <input ref={field} aria-label="Feld" />
          <input aria-label="Anderes" />
        </form>
      )
    }
    render(<Form />)
    expect(document.activeElement).toBe(screen.getByLabelText('Feld'))
    screen.getByLabelText('Anderes').focus()
    setCoarsePointer(true)
    expect(document.activeElement).toBe(screen.getByLabelText('Anderes'))
  })
})
