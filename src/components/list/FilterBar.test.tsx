import { useState, type ReactElement } from 'react'
import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { FilterBar } from './FilterBar'
import { DEFAULT_STATE, type ListState } from '../../list/state'
import type { Ingredient, Tag, UserCategory } from '../../api/protocol'
import { ingredient } from '../../test/ingredients'

// The Zugriff content carries tooltips; the app provides them once at the root.
const render = (ui: ReactElement) => rtlRender(<TooltipProvider>{ui}</TooltipProvider>)

const desktop = vi.hoisted(() => ({ value: true }))
vi.mock('../../hooks/useIsDesktop', () => ({ useIsDesktop: () => desktop.value }))

beforeEach(() => {
  desktop.value = true
})

const cats: UserCategory[] = [
  { id: 1, user: 1, name: 'Favoriten', recipes: [10], order: 0, color: '#e11d48', colorLight: null, colorDark: null },
]
const tags = [{ id: 'vegan', svg: null } as Tag, { id: 'scharf', svg: null } as Tag]
const mehl: Ingredient = ingredient(1, 'Mehl')

type Props = Partial<{
  categoriesStatus: 'loading' | 'ready' | 'error'
  tagsStatus: 'loading' | 'ready' | 'error'
  onRetryTags: () => void
  ingredientsStatus: 'loading' | 'ready' | 'error'
  onRetryIngredients: () => void
  tags: Tag[]
  ingredients: Ingredient[]
  labelIngredients: Ingredient[]
}>

function renderBar(state: ListState, props: Props = {}) {
  const set = vi.fn()
  render(
    <FilterBar state={state} set={set} categories={cats} tags={[]} ingredients={[]} labelIngredients={[]} {...props} />,
  )
  return { set }
}

// Holds the state like useListState does, so a pick shows up on the button.
function StatefulBar({ initial, ...props }: Props & { initial: ListState }) {
  const [state, setState] = useState(initial)
  return (
    <FilterBar
      state={state}
      set={(patch) => setState((s) => ({ ...s, ...patch }))}
      categories={cats}
      tags={[]}
      ingredients={[]}
      labelIngredients={[]}
      {...props}
    />
  )
}

const bar = () => screen.getByRole('group', { name: 'Filter' })

describe('FilterBar', () => {
  it('gives each filter its icon while inactive', () => {
    renderBar(DEFAULT_STATE)
    const icons = {
      Kategorie: 'lucide-folder',
      Tags: 'lucide-tag',
      Zutaten: 'lucide-list-checks',
      Arbeitszeit: 'lucide-clock',
      Zugriff: 'lucide-users',
    }
    for (const [name, icon] of Object.entries(icons)) {
      expect(screen.getByRole('button', { name }).querySelector(`svg.${icon}`)).toBeTruthy()
    }
  })

  it('always shows the five filter buttons, also without tags or ingredients', () => {
    renderBar(DEFAULT_STATE)
    for (const name of ['Kategorie', 'Tags', 'Zutaten', 'Arbeitszeit', 'Zugriff']) {
      expect(within(bar()).getByRole('button', { name })).toBeTruthy()
    }
  })

  it('says so in the popover when there are no tags or ingredients', () => {
    renderBar(DEFAULT_STATE)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    expect(screen.getByText('Keine Tags')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Tags' }), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Zutaten' }))
    expect(screen.getByText('Keine Zutaten')).toBeTruthy()
  })

  it('shows skeletons instead of the categories while they load', () => {
    renderBar(DEFAULT_STATE, { categoriesStatus: 'loading' })
    fireEvent.click(screen.getByRole('button', { name: 'Kategorie' }))
    const popover = screen.getByRole('dialog', { name: 'Kategorie' })
    expect(within(popover).queryByRole('checkbox', { name: /Ohne Kategorie/ })).toBeNull()
    expect(within(popover).getByTestId('category-skeleton').children).toHaveLength(4)
  })

  it('shows no category id on the button while the categories load', () => {
    renderBar({ ...DEFAULT_STATE, categories: [3] }, { categoriesStatus: 'loading' })
    expect(within(bar()).getByRole('button', { name: 'Kategorie: …' })).toBeTruthy()
  })

  it('names "Ohne Kategorie" while the categories load', () => {
    renderBar({ ...DEFAULT_STATE, categories: [0] }, { categoriesStatus: 'loading' })
    expect(within(bar()).getByRole('button', { name: 'Kategorie: Ohne Kategorie' })).toBeTruthy()
  })

  it('offers no selection in the popover when the categories failed to load', () => {
    renderBar(DEFAULT_STATE, { categoriesStatus: 'error' })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Kategorie' }))
    const popover = screen.getByRole('dialog', { name: 'Kategorie' })
    expect(within(popover).getByText('Kategorien nicht verfügbar')).toBeTruthy()
    expect(within(popover).queryByRole('checkbox')).toBeNull()
  })

  it('says when the tags failed to load and retries them', () => {
    const onRetryTags = vi.fn()
    renderBar(DEFAULT_STATE, { tagsStatus: 'error', onRetryTags })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Tags' }))
    const popover = screen.getByRole('dialog', { name: 'Tags' })
    expect(within(popover).getByText('Tags konnten nicht geladen werden.')).toBeTruthy()
    expect(within(popover).queryByText('Keine Tags')).toBeNull()
    const retry = within(popover).getByRole('button', { name: 'Erneut versuchen' })
    retry.focus()
    fireEvent.click(retry)
    expect(onRetryTags).toHaveBeenCalledTimes(1)
    // The button gives way to a skeleton: focus stays in the panel, not on <body>.
    expect(document.activeElement).toBe(popover)
  })

  it('offers no retry without a handler', () => {
    renderBar(DEFAULT_STATE, { tagsStatus: 'error' })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Tags' }))
    const popover = screen.getByRole('dialog', { name: 'Tags' })
    expect(within(popover).getByText('Tags konnten nicht geladen werden.')).toBeTruthy()
    expect(within(popover).queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
  })

  it('says when the ingredients failed to load and retries them', () => {
    const onRetryIngredients = vi.fn()
    renderBar(DEFAULT_STATE, { ingredientsStatus: 'error', onRetryIngredients })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Zutaten' }))
    const popover = screen.getByRole('dialog', { name: 'Zutaten' })
    expect(within(popover).getByText('Zutaten konnten nicht geladen werden.')).toBeTruthy()
    fireEvent.click(within(popover).getByRole('button', { name: 'Erneut versuchen' }))
    expect(onRetryIngredients).toHaveBeenCalledTimes(1)
  })

  it('shows skeletons while tags or ingredients load again', () => {
    renderBar(DEFAULT_STATE, { tagsStatus: 'loading', ingredientsStatus: 'loading' })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Tags' }))
    expect(within(screen.getByRole('dialog', { name: 'Tags' })).getByTestId('tag-skeleton')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Tags' }), { key: 'Escape' })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Zutaten' }))
    expect(within(screen.getByRole('dialog', { name: 'Zutaten' })).getByTestId('ingredient-skeleton')).toBeTruthy()
  })

  it('opens a filter as a bottom sheet on phones', () => {
    desktop.value = false
    renderBar(DEFAULT_STATE, { tags })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Tags' }))
    const sheet = screen.getByRole('dialog', { name: 'Tags' })
    expect(within(sheet).getByRole('checkbox', { name: 'vegan' })).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Anzeigen' })).toBeTruthy()
  })

  it.each<[string, string, string | RegExp]>([
    ['Kategorie', 'checkbox', /Ohne Kategorie/],
    ['Tags', 'checkbox', 'vegan'],
    ['Zutaten', 'checkbox', 'Mehl'],
    ['Arbeitszeit', 'button', '≤ 30 Minuten'],
    ['Zugriff', 'radiogroup', 'Meine Rolle'],
  ])('opens %s with its filter content', (label, role, name) => {
    renderBar(DEFAULT_STATE, { tags, ingredients: [mehl], labelIngredients: [mehl] })
    fireEvent.click(within(bar()).getByRole('button', { name: label }))
    const dialog = screen.getByRole('dialog', { name: label })
    expect(within(dialog).getByRole(role as 'checkbox', { name })).toBeTruthy()
  })

  it('shows the picked tag on the button; its ✕ removes only that filter', () => {
    render(<StatefulBar initial={{ ...DEFAULT_STATE, durationMax: 30 }} tags={tags} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tags' }))
    // The popover is portalled to <body>, outside the bar.
    fireEvent.click(screen.getByRole('checkbox', { name: 'vegan' }))
    expect(within(bar()).getByRole('button', { name: 'Tags: vegan' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tags entfernen' }))
    expect(within(bar()).getByRole('button', { name: 'Tags' })).toBeTruthy()
    expect(within(bar()).getByRole('button', { name: 'Arbeitszeit: ≤ 30 min' })).toBeTruthy()
  })

  it('names a selected ingredient from the full catalog, even when no loaded recipe uses it', () => {
    renderBar({ ...DEFAULT_STATE, ingredients: [1] }, { ingredients: [], labelIngredients: [mehl] })
    expect(within(bar()).getByRole('button', { name: 'Zutaten: Mehl' })).toBeTruthy()
  })

  it.each<[string, Partial<ListState>, Partial<ListState>]>([
    ['Kategorie', { categories: [1] }, { categories: [] }],
    ['Tags', { tags: ['vegan'] }, { tags: [] }],
    ['Zutaten', { ingredients: [1] }, { ingredients: [] }],
    ['Arbeitszeit', { durationMax: 30 }, { durationMax: null }],
    ['Zugriff', { role: 'editor', collab: 'shared' }, { role: 'any', collab: 'any' }],
  ])('the ✕ of %s resets just that filter', (label, active, cleared) => {
    const { set } = renderBar({ ...DEFAULT_STATE, ...active }, { labelIngredients: [mehl] })
    fireEvent.click(screen.getByRole('button', { name: `${label} entfernen` }))
    expect(set).toHaveBeenCalledWith(cleared)
  })
})

describe('FilterBar panels (mockup #236)', () => {
  // An active button reads "<Filter>: <Wert>"; its ✕ is "<Filter> entfernen".
  const open = (label: string) => {
    fireEvent.click(within(bar()).getByRole('button', { name: new RegExp(`^${label}(:|$)`) }))
    return screen.getByRole('dialog', { name: label })
  }
  const allProps = { tags, ingredients: [mehl], labelIngredients: [mehl] }

  it.each([
    ['Kategorie', 'Mehrere = Rezepte aus einer davon.'],
    ['Tags', 'Mehrere = Rezept hat alle.'],
    ['Zutaten', 'Alle weiteren über die Suche. Mehrere = Rezept enthält alle.'],
    ['Arbeitszeit', 'Zählt die Arbeitszeit. Rezepte ohne Angabe fallen raus.'],
  ])('%s shows its mockup hint', (label, hint) => {
    renderBar(DEFAULT_STATE, allProps)
    expect(within(open(label)).getByText(hint)).toBeTruthy()
  })

  it.each<[string, Partial<ListState>, Partial<ListState>]>([
    ['Kategorie', { categories: [1] }, { categories: [] }],
    ['Tags', { tags: ['vegan'] }, { tags: [] }],
    ['Zutaten', { ingredients: [1] }, { ingredients: [] }],
    ['Arbeitszeit', { durationMax: 30 }, { durationMax: null }],
    ['Zugriff', { role: 'owner' }, { role: 'any', collab: 'any' }],
  ])('%s resets via the „Zurücksetzen“ footer while active', (label, active, cleared) => {
    const { set } = renderBar({ ...DEFAULT_STATE, ...active }, allProps)
    fireEvent.click(within(open(label)).getByRole('button', { name: 'Zurücksetzen' }))
    expect(set).toHaveBeenCalledWith(cleared)
  })

  it('has no footer while the filter is inactive', () => {
    renderBar(DEFAULT_STATE, allProps)
    for (const label of ['Kategorie', 'Tags', 'Zutaten', 'Arbeitszeit', 'Zugriff']) {
      expect(within(open(label)).queryByRole('button', { name: 'Zurücksetzen' })).toBeNull()
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).toBeNull()
    }
  })

  it('typing a work time, then clicking the footer reset is one edit (the field keeps focus)', () => {
    const { set } = renderBar({ ...DEFAULT_STATE, durationMax: 30 })
    const dialog = open('Arbeitszeit')
    const field = within(dialog).getByLabelText<HTMLInputElement>('Maximale Arbeitszeit in Minuten')
    field.focus()
    fireEvent.change(field, { target: { value: '45' } })
    const reset = within(dialog).getByRole('button', { name: 'Zurücksetzen' })
    expect(fireEvent.mouseDown(reset)).toBe(false)
    fireEvent.click(reset, { detail: 1 })
    expect(set).toHaveBeenCalledTimes(1)
    expect(set).toHaveBeenCalledWith({ durationMax: null })
    expect(document.activeElement).toBe(field)
  })

  it('a keyboard reset hands focus to the panel', () => {
    renderBar({ ...DEFAULT_STATE, tags: ['vegan'] }, allProps)
    const dialog = open('Tags')
    const reset = within(dialog).getByRole('button', { name: 'Zurücksetzen' })
    reset.focus()
    fireEvent.click(reset, { detail: 0 })
    expect(document.activeElement).toBe(dialog)
  })

  it('does not focus the search when a filter opens', () => {
    renderBar(DEFAULT_STATE, allProps)
    const dialog = open('Tags')
    expect(document.activeElement).toBe(dialog)
  })

  it('the phone sheet has „Zurücksetzen“ (while active) and „Anzeigen“', () => {
    desktop.value = false
    const { set } = renderBar({ ...DEFAULT_STATE, tags: ['vegan'] }, allProps)
    const sheet = open('Tags')
    expect(document.activeElement).not.toBe(within(sheet).getByPlaceholderText('Tag suchen'))
    expect(within(sheet).getByRole('button', { name: 'Anzeigen' })).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Zurücksetzen' }))
    expect(set).toHaveBeenCalledWith({ tags: [] })
  })

  it('the phone sheet has only „Anzeigen“ while inactive', () => {
    desktop.value = false
    renderBar(DEFAULT_STATE, allProps)
    const sheet = open('Tags')
    expect(within(sheet).getByRole('button', { name: 'Anzeigen' })).toBeTruthy()
    expect(within(sheet).queryByRole('button', { name: 'Zurücksetzen' })).toBeNull()
  })
})

describe('FilterBar panel reset focus', () => {
  it('a mouse reset leaves focus on the search, still in the panel', () => {
    renderBar({ ...DEFAULT_STATE, tags: ['vegan'] }, { tags })
    fireEvent.click(within(bar()).getByRole('button', { name: /^Tags:/ }))
    const dialog = screen.getByRole('dialog', { name: 'Tags' })
    const search = within(dialog).getByPlaceholderText('Tag suchen')
    search.focus()
    const reset = within(dialog).getByRole('button', { name: 'Zurücksetzen' })
    expect(fireEvent.mouseDown(reset)).toBe(false)
    fireEvent.click(reset, { detail: 1 })
    expect(document.activeElement).toBe(search)
  })

  it('a mouse reset that unmounts the focused row moves focus to the panel after the re-render', async () => {
    const many: Ingredient[] = Array.from({ length: 12 }, (_, i) => ingredient(i + 1, `Zutat ${i + 1}`))
    render(
      <StatefulBar
        initial={{ ...DEFAULT_STATE, ingredients: many.map((i) => i.id) }}
        ingredients={many}
        labelIngredients={many}
      />,
    )
    fireEvent.click(within(bar()).getByRole('button', { name: /^Zutaten:/ }))
    const dialog = screen.getByRole('dialog', { name: 'Zutaten' })
    // Past the 9-row cap once the selection is gone.
    const row = within(dialog).getByRole('checkbox', { name: 'Zutat 12' })
    row.focus()
    const reset = within(dialog).getByRole('button', { name: 'Zurücksetzen' })
    expect(fireEvent.mouseDown(reset)).toBe(false)
    fireEvent.click(reset, { detail: 1 })
    expect(row.isConnected).toBe(false)
    await new Promise(requestAnimationFrame)
    expect(document.activeElement).toBe(dialog)
  })
})

describe('FilterBar tag labels (#766)', () => {
  const state = { ...DEFAULT_STATE, tags: ['Weg~lucide:leaf', 'Vegan~fluent:1f331'] }
  const variants = [{ id: 'Vegan~fluent:1f331', svg: null } as Tag, ...tags]

  it('shows variants by their name and, after a successful load, no unknown id', () => {
    const { set } = renderBar(state, { tags: variants, tagsStatus: 'ready' })
    expect(within(bar()).getByRole('button', { name: 'Tags: Vegan' })).toBeTruthy()
    expect(bar().textContent).not.toMatch(/~|lucide|fluent|Weg/)
    expect(set).not.toHaveBeenCalled()
  })

  it.each([
    ['while loading', { tagsStatus: 'loading' as const }],
    ['after an error', { tagsStatus: 'error' as const }],
    ['with an empty list', { tags: [] }],
  ])('keeps every id %s, by its name', (_, props) => {
    renderBar(state, { tags: variants, tagsStatus: 'ready', ...props })
    expect(within(bar()).getByRole('button', { name: 'Tags: Weg +1' })).toBeTruthy()
  })

  it('keeps every id offline', () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderBar(state, { tags: variants, tagsStatus: 'ready' })
    expect(within(bar()).getByRole('button', { name: 'Tags: Weg +1' })).toBeTruthy()
    online.mockRestore()
  })
})
