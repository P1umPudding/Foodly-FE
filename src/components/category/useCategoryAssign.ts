// Ticking categories for one recipe, shared by the detail's chips and the editor's „Kategorien“ field (#637).
// A saved recipe is written at once (`recipe`); a recipe not created yet keeps a local pick that the editor assigns
// after Anlegen (`local`). Creating a category always goes to the server right away.
import { useRef, useState } from 'react'
import { useCategoryActions } from '../../catalog/useCategoryActions'
import { firstFreeColor } from '../../lib/categoryColor'
import { errorMessage } from '../../lib/errorMessage'
import type { RecipeId, UserCategory, UserCategoryId } from '../../api/protocol'

export type AssignTarget =
  | { kind: 'recipe'; recipeId: RecipeId }
  | { kind: 'local'; selected: readonly UserCategoryId[]; onChange: (selected: UserCategoryId[]) => void }

export type CategoryAssign = {
  checked: (category: UserCategory) => boolean
  pending: ReadonlySet<UserCategoryId>
  creating: boolean
  // `live` is false for an error that arrived while the panel was closed: shown on reopen, but not announced as new.
  error: { text: string; live: boolean } | null
  open: boolean
  onOpenChange: (open: boolean) => void
  // The "Neue Kategorie" field; it clears once the category exists, even if assigning it failed afterwards.
  newName: string
  setNewName: (name: string) => void
  // Resolves true once the category exists.
  createAndAssign: () => Promise<boolean>
  toggle: (category: UserCategory) => void
}

// Kept in the caller, not in the panel: the panel's content unmounts on close, and a save still in flight must keep its
// row busy (and a failed create its name) when the panel is opened again. The guards read refs, so a second click
// before the re-render is ignored too.
// Known gap: switching to another recipe while a save runs resets the busy rows, so ticking the same category there
// before the answer arrives sends a list without the first recipe (last write wins, like two tabs; accepted).
export function useCategoryAssign(target: AssignTarget, list: UserCategory[]): CategoryAssign {
  const { create, setRecipes } = useCategoryActions()
  const [pending, setPending] = useState<ReadonlySet<UserCategoryId>>(new Set())
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<CategoryAssign['error']>(null)
  const [newName, setNewName] = useState('')
  const [open, setOpen] = useState(false)
  const pendingRef = useRef(new Set<UserCategoryId>())
  const creatingRef = useRef(false)
  const openRef = useRef(false)
  // A create resolves after renders that may have changed the local pick: add to the latest one.
  const targetRef = useRef(target)
  targetRef.current = target

  const checked = (category: UserCategory) =>
    target.kind === 'recipe' ? category.recipes.includes(target.recipeId) : target.selected.includes(category.id)

  // Closing dismisses a shown error. One that arrives after closing waits for the reopen, without an alert role.
  // Controlled so the panel stays open when the viewport crosses the breakpoint (its content remounts; the state
  // lives here, so nothing is lost).
  const onOpenChange = (next: boolean) => {
    openRef.current = next
    setOpen(next)
    if (!next) setError(null)
  }
  const fail = (e: unknown, fallback: string) => {
    setError({ text: errorMessage(e, fallback), live: openRef.current })
  }

  const setPendingFor = (id: UserCategoryId, on: boolean) => {
    if (on) pendingRef.current.add(id)
    else pendingRef.current.delete(id)
    setPending(new Set(pendingRef.current))
  }

  const toggle = (category: UserCategory) => {
    if (pendingRef.current.has(category.id) || creatingRef.current) return
    if (target.kind === 'local') {
      const { selected, onChange } = target
      onChange(
        selected.includes(category.id) ? selected.filter((id) => id !== category.id) : [...selected, category.id],
      )
      return
    }
    const { recipeId } = target
    // Not optimistic: the box shows the catalog, which only changes once the server answered.
    const next = category.recipes.includes(recipeId)
      ? category.recipes.filter((id) => id !== recipeId)
      : [...category.recipes, recipeId]
    setPendingFor(category.id, true)
    setError(null)
    setRecipes(category.id, next)
      .catch((e: unknown) => fail(e, 'Speichern fehlgeschlagen'))
      .finally(() => setPendingFor(category.id, false))
  }

  const createAndAssign = async (): Promise<boolean> => {
    const name = newName.trim()
    if (creatingRef.current || name === '') return false
    creatingRef.current = true
    setCreating(true)
    setError(null)
    try {
      let created: UserCategory
      try {
        created = await create({ name, color: firstFreeColor(list), colorLight: null, colorDark: null })
      } catch (e) {
        fail(e, 'Anlegen fehlgeschlagen')
        return false
      }
      setNewName('')
      const now = targetRef.current
      if (now.kind === 'local') {
        if (!now.selected.includes(created.id)) now.onChange([...now.selected, created.id])
        return true
      }
      try {
        await setRecipes(created.id, [now.recipeId])
      } catch (e) {
        fail(e, 'Zuordnen fehlgeschlagen')
      }
      return true
    } finally {
      creatingRef.current = false
      setCreating(false)
    }
  }

  return { checked, pending, creating, error, open, onOpenChange, newName, setNewName, createAndAssign, toggle }
}
