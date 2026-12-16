import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { TagTextField, hashTrigger } from './TagTextField'
import { TagFieldContext } from '../../editor/tagField'
import { resetTagIconCache } from '../../api/assets'
import { IngredientSheet } from './IngredientSheet'
import { newIngredient, type DraftIngredient } from '../../editor/draft'
import type { IngredientId } from '../../api/protocol'
import type { Tag } from '../../api/protocol'

// Mock mode: the icon src is known at once, without a fetch.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))
// The catalog in usage order; `add` appends like the real one.
const catalog = vi.hoisted(() => {
  const seed = (): Tag[] => [
    { id: 'Vegan', svg: 'vegan' },
    { id: 'Vegetarisch', svg: 'vegetarisch' },
    { id: 'Scharf', svg: null },
  ]
  return { list: seed(), seed }
})
vi.mock('../../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: { 1: { id: 1, name: 'Salz' } }, status: 'ready' }),
  useTags: () => ({
    byId: Object.fromEntries(catalog.list.map((t) => [t.id, t])),
    list: catalog.list,
    status: 'ready',
    add: (id: string) => {
      const tag = { id, svg: null }
      catalog.list = [...catalog.list, tag]
      return tag
    },
  }),
}))

afterEach(() => {
  resetTagIconCache()
  catalog.list = catalog.seed()
})
afterAll(() => vi.unstubAllEnvs())

function setup(initial = '', { multiline = false } = {}) {
  const addRecipeTag = vi.fn()
  function Harness() {
    const [value, setValue] = useState(initial)
    return (
      <TagFieldContext.Provider value={{ addRecipeTag }}>
        <TagTextField aria-label="Schritt" multiline={multiline} value={value} onValueChange={setValue} />
      </TagFieldContext.Provider>
    )
  }
  render(<Harness />, { wrapper: TooltipProvider })
  const field = screen.getByRole('textbox', { name: 'Schritt' }) as HTMLInputElement
  field.focus()
  return { field, addRecipeTag }
}

// Types at the end: jsdom puts the caret behind a value set from outside.
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } })
const caretAt = (field: HTMLInputElement, start: number, end = start) => {
  field.setSelectionRange(start, end)
  fireEvent.select(field)
}
const suggestions = () => screen.queryByRole('listbox')

describe('hashTrigger', () => {
  it('finds the # before the caret at the start, after a space or a bracket, never inside a word', () => {
    expect(hashTrigger('#veg', 4)).toEqual({ start: 0, query: 'veg' })
    expect(hashTrigger('mit (#veg', 9)).toEqual({ start: 5, query: 'veg' })
    expect(hashTrigger('Salat #', 7)).toEqual({ start: 6, query: '' })
    expect(hashTrigger('C#', 2)).toBeNull()
    expect(hashTrigger('#veg an', 7)).toBeNull()
    expect(hashTrigger('#veg', 2)).toEqual({ start: 0, query: 'v' })
  })
})

describe('TagTextField · Tag einfügen', () => {
  it('inserts the picked tag at the caret, also in the middle of the text, and puts the caret behind it', async () => {
    const { field, addRecipeTag } = setup('Mit Salat')
    caretAt(field, 4)
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))

    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })
    const list = within(panel).getByRole('listbox', { name: 'Meistgenutzte Tags' })
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Vegan', 'Vegetarisch', 'Scharf'])
    fireEvent.click(within(list).getByRole('option', { name: 'Vegan' }))

    expect(field.value).toBe('Mit {Vegan}Salat')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect([field.selectionStart, field.selectionEnd]).toEqual([11, 11])
    expect(addRecipeTag).not.toHaveBeenCalled()
  })

  it('replaces a selection; Enter in the search takes the typed text, a new one as a new tag', async () => {
    const { field, addRecipeTag } = setup('Mit Salat')
    caretAt(field, 4, 9)
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))
    const search = await screen.findByRole('combobox', { name: 'Tag suchen' })
    fireEvent.change(search, { target: { value: 'Grillen' } })
    expect(screen.getByRole('option', { name: '„Grillen“ hinzufügen' })).toBeTruthy()
    fireEvent.keyDown(search, { key: 'Enter' })

    expect(field.value).toBe('Mit {Grillen}')
    expect(catalog.list.map((t) => t.id)).toContain('Grillen')
    expect(addRecipeTag).toHaveBeenCalledWith('Grillen')
  })

  it('inserts at the end of a field that never had the caret', async () => {
    const { field } = setup('Scharf:')
    field.blur()
    // A fresh field: no selection seen yet.
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))
    const search = await screen.findByRole('combobox', { name: 'Tag suchen' })
    fireEvent.change(search, { target: { value: 'scharf' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(field.value).toBe('Scharf:{Scharf}')
  })
})

describe('TagTextField · #', () => {
  it('opens the suggestions on #, filters while typing and takes the first one on Enter: #veg → {Vegan}', () => {
    const { field, addRecipeTag } = setup('', { multiline: true })
    type(field, 'Dazu #')
    expect(field.getAttribute('role')).toBe('combobox')
    expect(screen.getByRole('listbox', { name: 'Meistgenutzte Tags' })).toBeTruthy()
    // A bare # highlights nothing.
    expect(field.getAttribute('aria-activedescendant')).toBeNull()

    type(field, 'Dazu #veg')
    const options = within(screen.getByRole('listbox', { name: 'Tag-Vorschläge' })).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Vegan', 'Vegetarisch', '„veg“ hinzufügen'])
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0].id)

    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('Dazu {Vegan}')
    expect([field.selectionStart, field.selectionEnd]).toEqual([12, 12])
    expect(suggestions()).toBeNull()
    expect(field.getAttribute('role')).toBeNull()
    expect(addRecipeTag).not.toHaveBeenCalled()
  })

  it('moves the highlight with the arrow keys and takes a tapped option', () => {
    const { field } = setup()
    type(field, '#veg')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    const options = screen.getAllByRole('option')
    expect(field.getAttribute('aria-activedescendant')).toBe(options[1].id)
    fireEvent.click(screen.getByRole('option', { name: 'Vegetarisch' }))
    expect(field.value).toBe('{Vegetarisch}')
  })

  it('uses the catalog spelling: #VEGAN → {Vegan}', () => {
    const { field } = setup()
    type(field, '#VEGAN')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('{Vegan}')
  })

  it('replaces only the # word before the caret, in the middle of the text', () => {
    const { field } = setup('Salat  mit Brot')
    type(field, 'Salat #schar mit Brot')
    caretAt(field, 12)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('Salat {Scharf} mit Brot')
    expect(field.selectionStart).toBe(14)
  })

  it('keeps the # as a character on Escape and inserts nothing', () => {
    const { field } = setup()
    type(field, 'Nr. #')
    expect(suggestions()).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(suggestions()).toBeNull()
    expect(field.value).toBe('Nr. #')
    // The same # stays closed while typing on, and Enter is the field's again.
    type(field, 'Nr. #1')
    expect(suggestions()).toBeNull()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('Nr. #1')
    // A new # opens again.
    type(field, 'Nr. #1 #')
    expect(suggestions()).toBeTruthy()
  })

  it('creates an unknown tag on Enter: #neu → {neu}, in the catalog and on the recipe', () => {
    const { field, addRecipeTag } = setup()
    type(field, '#neu')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['„neu“ hinzufügen'])
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('{neu}')
    expect(catalog.list.map((t) => t.id)).toContain('neu')
    expect(addRecipeTag).toHaveBeenCalledWith('neu')
  })

  it('opens nothing for a # inside a word, and a space ends the query without a pick', () => {
    const { field } = setup()
    type(field, 'C#')
    expect(suggestions()).toBeNull()
    type(field, '#veg ')
    expect(suggestions()).toBeNull()
    expect(field.value).toBe('#veg ')
  })

  it('leaves Enter during an IME composition alone and keeps the list open while composing (Android)', () => {
    const { field } = setup()
    fireEvent.compositionStart(field)
    type(field, '#veg')
    expect(suggestions()).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
    expect(field.value).toBe('#veg')
    fireEvent.compositionEnd(field)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(field.value).toBe('{Vegan}')
  })

  it('takes an option on Tab only once it was picked with the arrow keys', () => {
    const { field, addRecipeTag } = setup()
    type(field, 'Siehe #3')
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(true) // not prevented: focus moves on as usual
    expect(field.value).toBe('Siehe #3')
    expect(addRecipeTag).not.toHaveBeenCalled()

    type(field, '#veg')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(false)
    expect(field.value).toBe('{Vegetarisch}')
  })

  it('replaces the whole # word, also behind the caret', () => {
    const { field } = setup()
    type(field, '#vegetari')
    caretAt(field, 4)
    fireEvent.click(screen.getByRole('option', { name: 'Vegan' }))
    expect(field.value).toBe('{Vegan}')
  })
})

describe('TagTextField in the phone IngredientSheet', () => {
  it('closes only the # list on Escape, then the sheet', async () => {
    const onClose = vi.fn()
    function Harness() {
      const [line, setLine] = useState<DraftIngredient>({ ...newIngredient(), ingredient: 1 as IngredientId })
      return (
        <IngredientSheet
          line={line}
          open
          focusAmount={false}
          canMoveUp={false}
          canMoveDown={false}
          onChange={(patch) => setLine((l) => ({ ...l, ...patch }))}
          onUp={vi.fn()}
          onDown={vi.fn()}
          onRemove={vi.fn()}
          onClose={onClose}
          onCloseAutoFocus={vi.fn()}
        />
      )
    }
    render(<Harness />, { wrapper: TooltipProvider })
    const zusatz = (await screen.findByRole('textbox', { name: 'Zusatz' })) as HTMLInputElement
    zusatz.focus()
    type(zusatz, '#veg')
    expect(suggestions()).toBeTruthy()

    fireEvent.keyDown(zusatz, { key: 'Escape' })
    expect(suggestions()).toBeNull()
    expect(zusatz.value).toBe('#veg')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(zusatz, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
