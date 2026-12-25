import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { TagTextField, hashTrigger } from './TagTextField'
import { TagFieldContext } from '../../editor/tagField'
import { resetTagIconCache } from '../../api/assets'
import { IngredientSheet } from './IngredientSheet'
import { newIngredient, type DraftIngredient } from '../../editor/draft'
import type { IngredientId } from '../../api/protocol'
import type { Tag } from '../../api/protocol'
import { getOffsets, setOffsets } from './tagFieldDom'
import { fieldText, typeText } from '../../test/tagField'
import { setCoarsePointer, setViewport } from '../../test/viewport'
import { foodly } from '../../api'

// Mock mode: the icon src is known at once, without a fetch.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))
// The catalog in usage order; `add` appends like the real one.
const catalog = vi.hoisted(() => {
  const seed = (): Tag[] => [
    { id: 'Vegan', icon: 'fluent:1f331' },
    { id: 'Vegetarisch', icon: 'fluent:1f331' },
    { id: 'Scharf' },
  ]
  return { list: seed(), seed }
})
// The symbol picker is #769/#770's; here only what it hands back counts (#772).
vi.mock('../tags/IconPicker', () => ({
  // Closing runs the caller's onCloseAutoFocus, as Radix does.
  IconPicker: ({
    open,
    onPick,
    onOpenChange,
    onCloseAutoFocus,
  }: {
    open?: boolean
    onPick: (ref: string) => void
    onOpenChange?: (open: boolean) => void
    onCloseAutoFocus?: (e: Event) => void
  }) => {
    const close = () => {
      onOpenChange?.(false)
      onCloseAutoFocus?.(new Event('focusout', { cancelable: true }))
    }
    return open ? (
      <div role="dialog" aria-label="Symbol wählen">
        <button type="button" onClick={() => (onPick('fluent:1f331'), close())}>
          Keimling
        </button>
        <button type="button" onClick={close}>
          Schließen
        </button>
      </div>
    ) : null
  },
}))
vi.mock('../../catalog/CatalogProvider', () => ({
  useIngredients: () => ({ byId: { 1: { id: 1, name: 'Salz' } }, status: 'ready' }),
  useTags: () => ({
    byId: Object.fromEntries(catalog.list.map((t) => [t.id, t])),
    list: catalog.list,
    status: 'ready',
    add: (added: string | Tag) => {
      const tag = typeof added === 'string' ? { id: added } : added
      catalog.list = [...catalog.list, tag]
      return tag
    },
  }),
}))

afterEach(() => {
  resetTagIconCache()
  catalog.list = catalog.seed()
  vi.restoreAllMocks()
})
afterAll(() => vi.unstubAllEnvs())

function setup(initial = '', { multiline = false } = {}) {
  const addRecipeTag = vi.fn()
  const onValueChange = vi.fn()
  function Harness() {
    const [value, setValue] = useState(initial)
    return (
      <TagFieldContext.Provider value={{ addRecipeTag }}>
        <TagTextField
          aria-label="Schritt"
          multiline={multiline}
          value={value}
          onValueChange={(v) => {
            onValueChange(v)
            setValue(v)
          }}
        />
      </TagFieldContext.Provider>
    )
  }
  render(<Harness />, { wrapper: TooltipProvider })
  const field = screen.getByRole('textbox', { name: 'Schritt' })
  field.focus()
  return { field, addRecipeTag, onValueChange }
}

// Types the whole text, caret at the end.
const type = typeText
const caretAt = (field: HTMLElement, start: number, end = start) => {
  setOffsets(field, start, end)
  fireEvent(document, new Event('selectionchange'))
}
const caret = (field: HTMLElement) => {
  const o = getOffsets(field)
  return o && [o.start, o.end]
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
  it('the panel shows how many recipes use each tag, none without uses (#641)', async () => {
    catalog.list = [
      { id: 'Vegan', icon: 'fluent:1f331', recipeCount: 12 },
      { id: 'Vegetarisch', icon: 'fluent:1f331' },
    ]
    setup('')
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))

    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })
    const list = within(panel).getByRole('listbox', { name: 'Meistgenutzte Tags' })
    expect(within(list).getByRole('option', { name: 'Vegan, in 12 Rezepten' })).toBeTruthy()
    expect(within(list).getByRole('option', { name: 'Vegetarisch' }).textContent).toBe('Vegetarisch')
  })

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

    expect(fieldText(field)).toBe('Mit {Vegan}Salat')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(caret(field)).toEqual([11, 11])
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

    expect(fieldText(field)).toBe('Mit {Grillen}')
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
    expect(fieldText(field)).toBe('Scharf:{Scharf}')
  })
})

describe('TagTextField · Symbol | Wort beim Einfügen (#759)', () => {
  const KEY = 'foodly.editor.tagInsertMode'
  afterEach(() => localStorage.removeItem(KEY))

  const openPanel = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))
    return screen.findByRole('dialog', { name: 'Tag einfügen' })
  }
  const modeSwitch = (scope: HTMLElement) => within(scope).getByRole('group', { name: 'Einfügen als' })
  const pickMode = (scope: HTMLElement, name: 'Symbol' | 'Wort') =>
    fireEvent.click(within(modeSwitch(scope)).getByRole('radio', { name }))

  it('defaults to „Symbol“; an invalid stored value counts as „Symbol“', async () => {
    localStorage.setItem(KEY, 'kaputt')
    setup('')
    const panel = await openPanel()
    expect(within(modeSwitch(panel)).getByRole('radio', { name: 'Symbol' }).getAttribute('aria-checked')).toBe('true')
  })

  it.each([
    ['Symbol', 'Vegan', '{Vegan}', 'Tag Vegan, als Symbol'],
    ['Wort', 'Vegan', '{!Vegan}', 'Tag Vegan, als Wort'],
    ['Symbol', 'Scharf', '{Scharf}', 'Tag Scharf, als Wort'],
    ['Wort', 'Scharf', '{Scharf}', 'Tag Scharf, als Wort'],
  ] as const)('panel: „%s“ + %s → %s', async (mode, name, token, chipName) => {
    const { field } = setup('')
    const panel = await openPanel()
    pickMode(panel, mode)
    fireEvent.click(within(panel).getByRole('option', { name }))
    expect(fieldText(field)).toBe(token)
    expect(chipNames()).toEqual([chipName])
  })

  it('panel: a new tag goes in as {X} also with „Wort“, and the list keeps icon and name in both modes', async () => {
    const { field } = setup('')
    const panel = await openPanel()
    pickMode(panel, 'Wort')
    expect(within(panel).getByRole('option', { name: 'Vegan' }).querySelector('img')).toBeTruthy()
    const search = within(panel).getByRole('combobox', { name: 'Tag suchen' })
    fireEvent.change(search, { target: { value: 'Grillen' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(fieldText(field)).toBe('{Grillen}')
  })

  it('panel: a pointer on the switch keeps the focus in the search; Tab reaches it after the search', async () => {
    setup('')
    const panel = await openPanel()
    const search = within(panel).getByRole('combobox', { name: 'Tag suchen' })
    const word = within(modeSwitch(panel)).getByRole('radio', { name: 'Wort' })
    // A cancelled mousedown: the browser leaves the focus where it is.
    expect(fireEvent.mouseDown(word)).toBe(false)
    fireEvent.click(word)
    expect(word.getAttribute('aria-checked')).toBe('true')
    // Next in the panel's tab order: no positive tabindex in between, the checked item is Radix's tab stop.
    expect(search.compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(word.tabIndex).toBe(0)
  })

  it.each([
    ['Symbol', '#vegan', '{Vegan}'],
    ['Wort', '#vegan', '{!Vegan}'],
    ['Symbol', '#scharf', '{Scharf}'],
    ['Wort', '#scharf', '{Scharf}'],
  ] as const)('#: „%s“ + %s → %s, a pointer on the switch keeps the focus in the field', (mode, typed, token) => {
    const { field } = setup('')
    type(field, typed)
    const popup = suggestions()!.parentElement!
    expect(fireEvent.mouseDown(within(modeSwitch(popup)).getByRole('radio', { name: mode }))).toBe(false)
    pickMode(popup, mode)
    expect(suggestions()).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe(token)
  })

  it.each([
    ['Symbol', '{Vegan~fluent:1f331}', 'Tag Vegan, als Symbol'],
    ['Wort', '{!Vegan~fluent:1f331}', 'Tag Vegan, als Wort'],
  ] as const)('panel: „Vegan“ mit Symbol, „%s“ → %s (#772)', async (mode, token, chipName) => {
    const { field, addRecipeTag } = setup('')
    const panel = await openPanel()
    pickMode(panel, mode)
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Tag suchen' }), { target: { value: 'vegan' } })
    fireEvent.click(within(panel).getByRole('option', { name: '„Vegan“ mit Symbol …' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keimling' }))
    expect(fieldText(field)).toBe(token)
    expect(chipNames()).toEqual([chipName])
    expect(addRecipeTag).toHaveBeenCalledWith('Vegan~fluent:1f331')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tag einfügen' })).toBeNull())
  })

  it.each([
    ['Symbol', 'Dazu {Vegan~fluent:1f331} gut'],
    ['Wort', 'Dazu {!Vegan~fluent:1f331} gut'],
  ] as const)('#: „Vegan“ mit Symbol, „%s“ → %s, the whole #word replaced (#772)', (mode, text) => {
    const { field, addRecipeTag } = setup('')
    type(field, 'Dazu #veg gut')
    caretAt(field, 9)
    pickMode(suggestions()!.parentElement!, mode)
    fireEvent.click(screen.getByRole('option', { name: '„Veg“ mit Symbol …' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keimling' }))
    expect(fieldText(field)).toBe(text.replace('Vegan', 'Veg'))
    expect(addRecipeTag).toHaveBeenCalledWith('Veg~fluent:1f331')
  })

  it('#: closed without a pick, the text stays as it was (#772)', () => {
    const { field } = setup('')
    type(field, '#vegan')
    fireEvent.click(screen.getByRole('option', { name: '„Vegan“ mit Symbol …' }))
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(fieldText(field)).toBe('#vegan')
  })

  it('remembers the choice on the device (after a reload too)', async () => {
    setup('')
    pickMode(await openPanel(), 'Wort')
    expect(localStorage.getItem(KEY)).toBe('word')
    cleanup()
    const { field } = setup('')
    type(field, '#vegan')
    expect(
      within(modeSwitch(suggestions()!.parentElement!))
        .getByRole('radio', { name: 'Wort' })
        .getAttribute('aria-checked'),
    ).toBe('true')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('{!Vegan}')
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
    expect(options.map((o) => o.textContent)).toEqual([
      'Vegan',
      'Vegetarisch',
      '„Veg“ hinzufügen',
      '„Veg“ mit Symbol …',
    ])
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0].id)

    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('Dazu {Vegan}')
    expect(caret(field)).toEqual([12, 12])
    expect(suggestions()).toBeNull()
    expect(field.getAttribute('role')).toBe('textbox')
    expect(addRecipeTag).not.toHaveBeenCalled()
  })

  it('moves the highlight with the arrow keys and takes a tapped option', () => {
    const { field } = setup()
    type(field, '#veg')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    const options = screen.getAllByRole('option')
    expect(field.getAttribute('aria-activedescendant')).toBe(options[1].id)
    fireEvent.click(screen.getByRole('option', { name: 'Vegetarisch' }))
    expect(fieldText(field)).toBe('{Vegetarisch}')
  })

  it('uses the catalog spelling: #VEGAN → {Vegan}', () => {
    const { field } = setup()
    type(field, '#VEGAN')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('{Vegan}')
  })

  it('replaces only the # word before the caret, in the middle of the text', () => {
    const { field } = setup('Salat  mit Brot')
    type(field, 'Salat #schar mit Brot')
    caretAt(field, 12)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('Salat {Scharf} mit Brot')
    expect(caret(field)).toEqual([14, 14])
  })

  it('keeps the # as a character on Escape and inserts nothing', () => {
    const { field } = setup()
    type(field, 'Nr. #')
    expect(suggestions()).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(suggestions()).toBeNull()
    expect(fieldText(field)).toBe('Nr. #')
    // The same # stays closed while typing on, and Enter is the field's again.
    type(field, 'Nr. #1')
    expect(suggestions()).toBeNull()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('Nr. #1')
    // A new # opens again.
    type(field, 'Nr. #1 #')
    expect(suggestions()).toBeTruthy()
  })

  it('creates an unknown tag on Enter in its canonical spelling (#714): #neu → {Neu}, in the catalog and on the recipe', () => {
    const { field, addRecipeTag } = setup()
    type(field, '#neu')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['„Neu“ hinzufügen', '„Neu“ mit Symbol …'])
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('{Neu}')
    expect(catalog.list.map((t) => t.id)).toContain('Neu')
    expect(addRecipeTag).toHaveBeenCalledWith('Neu')
  })

  it('opens nothing for a # inside a word, and a space ends the query without a pick', () => {
    const { field } = setup()
    type(field, 'C#')
    expect(suggestions()).toBeNull()
    type(field, '#veg ')
    expect(suggestions()).toBeNull()
    expect(fieldText(field)).toBe('#veg ')
  })

  it('leaves Enter during an IME composition alone and keeps the list open while composing (Android)', () => {
    const { field } = setup()
    fireEvent.compositionStart(field)
    type(field, '#veg')
    expect(suggestions()).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 })
    expect(fieldText(field)).toBe('#veg')
    fireEvent.compositionEnd(field)
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(fieldText(field)).toBe('{Vegan}')
  })

  it('takes an option on Tab only once it was picked with the arrow keys', () => {
    const { field, addRecipeTag } = setup()
    type(field, 'Siehe #3')
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(true) // not prevented: focus moves on as usual
    expect(fieldText(field)).toBe('Siehe #3')
    expect(addRecipeTag).not.toHaveBeenCalled()

    type(field, '#veg')
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(false)
    expect(fieldText(field)).toBe('{Vegetarisch}')
  })

  it('replaces the whole # word, also behind the caret', () => {
    const { field } = setup()
    type(field, '#vegetari')
    caretAt(field, 4)
    fireEvent.click(screen.getByRole('option', { name: 'Vegan' }))
    expect(fieldText(field)).toBe('{Vegan}')
  })
})

const chip = (name: string) => screen.getByRole('button', { name })
const chipNames = () =>
  screen
    .queryAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? '')
    .filter((n) => /^Tag .+, /.test(n))
const openChipMenu = async (button: HTMLElement) => {
  fireEvent.keyDown(button, { key: 'Enter' })
  return screen.findByRole('menu')
}
const beforeInput = (field: HTMLElement, inputType: string) =>
  fireEvent(field, new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))
const clipboard = (data: Record<string, string>) => ({
  getData: (type: string) => data[type] ?? '',
  setData: vi.fn(),
})

describe('TagTextField · Chips (#570)', () => {
  it('shows every token as a chip, named for screen readers, and rendering alone reports no change', () => {
    const { field, onValueChange } = setup('Mit {Vegan}, {!Vegetarisch}, {Scharf} und {foo}', { multiline: true })
    expect(chipNames()).toEqual([
      'Tag Vegan, als Symbol',
      'Tag Vegetarisch, als Wort',
      'Tag Scharf, als Wort',
      'Tag foo, unbekannt',
    ])
    expect(chip('Tag Vegan, als Symbol').querySelector('img')).toBeTruthy()
    expect(chip('Tag Vegetarisch, als Wort').querySelector('img')).toBeNull()
    expect(fieldText(field)).toBe('Mit {Vegan}, {!Vegetarisch}, {Scharf} und {foo}')
    expect(field.textContent).not.toContain('{')
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('an old tag id (#973) is a word chip by its name and stays in the text', () => {
    const text = `4 {Eigen~svg:${'a'.repeat(64)}}`
    const { field } = setup(text)
    expect(field.textContent).toContain('Eigen')
    expect(field.textContent).not.toContain('svg:')
    expect(field.querySelector('img')).toBeNull()
    expect(fieldText(field)).toBe(text)
  })

  it('a symbol chip shows only the icon, the name in its label and a desktop tooltip (#758)', async () => {
    setup('{Vegan} {!Vegetarisch} {Scharf} {foo}')
    const symbol = chip('Tag Vegan, als Symbol')
    expect(symbol.querySelector('img')?.getAttribute('alt')).toBe('')
    expect(symbol.textContent).toBe('')
    expect(chip('Tag Vegetarisch, als Wort').textContent).toBe('Vegetarisch')
    expect(chip('Tag Scharf, als Wort').textContent).toBe('Scharf')
    expect(chip('Tag foo, unbekannt').textContent).toBe('foo')

    fireEvent.focus(symbol)
    expect((await screen.findByRole('tooltip')).textContent).toBe('Vegan')
    fireEvent.blur(symbol)
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
    fireEvent.focus(chip('Tag Vegetarisch, als Wort'))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('no tooltip on touch (#758)', async () => {
    setCoarsePointer(true)
    try {
      setup('{Vegan}')
      fireEvent.focus(chip('Tag Vegan, als Symbol'))
      await new Promise((r) => setTimeout(r, 0))
      expect(screen.queryByRole('tooltip')).toBeNull()
    } finally {
      setCoarsePointer(false)
    }
  })

  it('a symbol chip whose icon is broken shows the name (#758)', async () => {
    setup('{Vegan}')
    const symbol = chip('Tag Vegan, als Symbol')
    fireEvent.error(symbol.querySelector('img')!)
    await waitFor(() => expect(symbol.textContent).toBe('Vegan'))
    expect(symbol.querySelector('img')).toBeNull()
  })

  it('switching „als Wort“ ↔ „als Symbol“ switches between name and icon (#758)', async () => {
    setup('{Vegan}')
    fireEvent.click(
      within(await openChipMenu(chip('Tag Vegan, als Symbol'))).getByRole('menuitemradio', { name: 'als Wort' }),
    )
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const word = chip('Tag Vegan, als Wort')
    expect(word.textContent).toBe('Vegan')
    expect(word.querySelector('img')).toBeNull()
    fireEvent.click(within(await openChipMenu(word)).getByRole('menuitemradio', { name: 'als Symbol' }))
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const symbol = chip('Tag Vegan, als Symbol')
    expect(symbol.textContent).toBe('')
    expect(symbol.querySelector('img')).toBeTruthy()
  })

  it('shows a value set from outside without reporting it', () => {
    const onValueChange = vi.fn()
    const { rerender } = render(<TagTextField aria-label="Schritt" value="a" onValueChange={onValueChange} />, {
      wrapper: TooltipProvider,
    })
    rerender(<TagTextField aria-label="Schritt" value="a {Vegan}" onValueChange={onValueChange} />)
    expect(chipNames()).toEqual(['Tag Vegan, als Symbol'])
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('on the phone the chip opens a sheet, also by key; the focus stays in the field (#597)', async () => {
    setViewport(390)
    onTestFinished(() => setViewport(1024))
    const { field } = setup('Mit {Vegan} drin')
    const choose = async (name: string, role: string, entry: string) => {
      fireEvent.keyDown(chip(name), { key: 'Enter' })
      const sheet = await screen.findByRole('dialog', { name: 'Tag „Vegan“' })
      fireEvent.click(within(sheet).getByRole(role, { name: entry }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }

    await choose('Tag Vegan, als Symbol', 'menuitemradio', 'als Wort')
    expect(fieldText(field)).toBe('Mit {!Vegan} drin')
    await waitFor(() => expect(field.contains(document.activeElement)).toBe(true))

    await choose('Tag Vegan, als Wort', 'menuitem', 'Entfernen')
    expect(fieldText(field)).not.toContain('Vegan')
    await waitFor(() => expect(field.contains(document.activeElement)).toBe(true))
  })

  it('„als Wort“, „als Symbol“ and „Entfernen“ change exactly the one token', async () => {
    const { field } = setup('A {Vegan} B {Vegan}')
    const [first, second] = screen.getAllByRole('button', { name: 'Tag Vegan, als Symbol' })

    fireEvent.click(within(await openChipMenu(second)).getByRole('menuitemradio', { name: 'als Wort' }))
    expect(fieldText(field)).toBe('A {Vegan} B {!Vegan}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())

    fireEvent.click(within(await openChipMenu(first)).getByRole('menuitem', { name: 'Entfernen' }))
    expect(fieldText(field)).toBe('A  B {!Vegan}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(caret(field)).toEqual([2, 2])

    const menu = await openChipMenu(chip('Tag Vegan, als Wort'))
    expect(within(menu).getByRole('menuitemradio', { name: 'als Wort' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'als Symbol' }))
    expect(fieldText(field)).toBe('A  B {Vegan}')
  })

  it('offers „als Symbol“ only for a tag with an icon', async () => {
    setup('{Scharf}')
    const menu = await openChipMenu(chip('Tag Scharf, als Wort'))
    expect(within(menu).queryByRole('menuitemradio', { name: 'als Symbol' })).toBeNull()
    expect(within(menu).getByRole('menuitemradio', { name: 'als Wort' })).toBeTruthy()
    expect(within(menu).getByRole('menuitem', { name: 'Entfernen' })).toBeTruthy()
  })

  it('Backspace behind a chip and Delete in front of it remove the whole chip', () => {
    const { field } = setup('a {Vegan}b')
    caretAt(field, 9)
    expect(beforeInput(field, 'deleteContentBackward')).toBe(false)
    expect(fieldText(field)).toBe('a b')
    expect(chipNames()).toEqual([])

    type(field, 'a {Vegan}b')
    caretAt(field, 2)
    expect(beforeInput(field, 'deleteContentForward')).toBe(false)
    expect(fieldText(field)).toBe('a b')

    // Plain text is the browser's to delete.
    caretAt(field, 1)
    expect(beforeInput(field, 'deleteContentBackward')).toBe(true)
  })

  it('a focused chip goes with Backspace or Delete', () => {
    const { field } = setup('{Vegan} {Scharf}')
    fireEvent.keyDown(chip('Tag Vegan, als Symbol'), { key: 'Backspace' })
    expect(fieldText(field)).toBe(' {Scharf}')
    fireEvent.keyDown(chip('Tag Scharf, als Wort'), { key: 'Delete' })
    expect(fieldText(field)).toBe(' ')
  })

  it('pastes plain text only: a token becomes a chip in the catalog spelling, HTML stays text', () => {
    const { field } = setup('ab')
    caretAt(field, 1)
    fireEvent.paste(field, { clipboardData: clipboard({ 'text/plain': ' mit {vegan} ' }) })
    expect(fieldText(field)).toBe('a mit {Vegan} b')
    expect(chipNames()).toEqual(['Tag Vegan, als Symbol'])

    type(field, '')
    fireEvent.paste(field, { clipboardData: clipboard({ 'text/plain': 'fett', 'text/html': '<b>fett</b>' }) })
    expect(fieldText(field)).toBe('fett')
    expect(field.querySelector('b')).toBeNull()
  })

  it('turns line breaks of pasted text into spaces in a single-line field and keeps them in a multi-line one', () => {
    const single = setup('')
    fireEvent.paste(single.field, { clipboardData: clipboard({ 'text/plain': 'a\r\nb' }) })
    expect(fieldText(single.field)).toBe('a b')
    cleanup()

    const multi = setup('', { multiline: true })
    fireEvent.paste(multi.field, { clipboardData: clipboard({ 'text/plain': 'a\r\nb' }) })
    expect(fieldText(multi.field)).toBe('a\nb')
  })

  it('makes a typed token a chip once its brace closes', () => {
    const { field } = setup('')
    type(field, 'mit {Vega')
    expect(chipNames()).toEqual([])
    type(field, 'mit {Vegan}')
    expect(chipNames()).toEqual(['Tag Vegan, als Symbol'])
    expect(fieldText(field)).toBe('mit {Vegan}')
    expect(caret(field)).toEqual([11, 11])
  })

  it('copies and cuts the tokens, not the chip names', () => {
    const { field } = setup('a {Vegan} b')
    caretAt(field, 0, 9)
    const copy = clipboard({})
    fireEvent.copy(field, { clipboardData: copy })
    expect(copy.setData).toHaveBeenCalledWith('text/plain', 'a {Vegan}')
    const cut = clipboard({})
    fireEvent.cut(field, { clipboardData: cut })
    expect(cut.setData).toHaveBeenCalledWith('text/plain', 'a {Vegan}')
    expect(fieldText(field)).toBe(' b')
  })

  it('shows a variant chip by its name and copies its token (#766)', () => {
    const { field } = setup('a {Vegan~fluent:1f331} {!Vegan~lucide:leaf}')
    expect(chipNames()).toEqual(['Tag Vegan, als Symbol', 'Tag Vegan, als Wort'])
    // The symbol chip shows the emoji (#768), the word chip the name.
    expect(field.textContent).toBe('a  Vegan')
    expect(field.querySelector('img')?.getAttribute('src')).toBe('/tag-icons/fluent/1f331.svg')
    caretAt(field, 0, 22)
    const copy = clipboard({})
    fireEvent.copy(field, { clipboardData: copy })
    expect(copy.setData).toHaveBeenCalledWith('text/plain', 'a {Vegan~fluent:1f331}')
  })

  it('breaks lines only in a multi-line field', () => {
    const single = setup('ab')
    caretAt(single.field, 1)
    expect(beforeInput(single.field, 'insertParagraph')).toBe(false)
    expect(fieldText(single.field)).toBe('ab')
    cleanup()

    const multi = setup('ab', { multiline: true })
    caretAt(multi.field, 2)
    beforeInput(multi.field, 'insertLineBreak')
    expect(fieldText(multi.field)).toBe('ab\n')
    expect(caret(multi.field)).toEqual([3, 3])
  })

  it('undoes and redoes its own edits, by key and by the browser', () => {
    const { field } = setup('')
    type(field, 'a')
    type(field, 'a {Vegan}')
    fireEvent.keyDown(field, { key: 'z', ctrlKey: true })
    expect(fieldText(field)).toBe('a')
    fireEvent.keyDown(field, { key: 'z', metaKey: true, shiftKey: true })
    expect(fieldText(field)).toBe('a {Vegan}')
    beforeInput(field, 'historyUndo')
    beforeInput(field, 'historyUndo')
    expect(fieldText(field)).toBe('')
    beforeInput(field, 'historyRedo')
    expect(fieldText(field)).toBe('a')
  })

  it('keeps a # pick tapped while an IME still composes the query', () => {
    const { field } = setup()
    fireEvent.compositionStart(field)
    type(field, '#veg')
    fireEvent.click(screen.getByRole('option', { name: 'Vegan' }))
    expect(fieldText(field)).toBe('{Vegan}')
    // The keyboard's late compositionend must not bring `#veg` back.
    fireEvent.compositionEnd(field)
    expect(fieldText(field)).toBe('{Vegan}')
  })

  it('„als Wort“ of a tag without an icon, already a word, changes nothing', async () => {
    const { field, onValueChange } = setup('{Scharf}')
    fireEvent.click(
      within(await openChipMenu(chip('Tag Scharf, als Wort'))).getByRole('menuitemradio', { name: 'als Wort' }),
    )
    expect(fieldText(field)).toBe('{Scharf}')
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('a disabled field takes no paste and its chips do nothing', () => {
    const onValueChange = vi.fn()
    render(<TagTextField aria-label="Zusatz" disabled value="a {Vegan}" onValueChange={onValueChange} />, {
      wrapper: TooltipProvider,
    })
    const field = screen.getByRole('textbox', { name: 'Zusatz' })
    fireEvent.paste(field, { clipboardData: clipboard({ 'text/plain': 'x' }) })
    const button = chip('Tag Vegan, als Symbol')
    expect(button.tabIndex).toBe(-1)
    fireEvent.keyDown(button, { key: 'Backspace' })
    expect(onValueChange).not.toHaveBeenCalled()
  })

  it('refuses input inside a disabled fieldset', () => {
    render(
      <fieldset disabled>
        <TagTextField aria-label="Titel" value="x" onValueChange={vi.fn()} />
      </fieldset>,
      { wrapper: TooltipProvider },
    )
    expect(beforeInput(screen.getByRole('textbox', { name: 'Titel' }), 'insertText')).toBe(false)
  })

  it('leaves the chips and undo of a field in a disabled fieldset alone', () => {
    const onValueChange = vi.fn()
    render(
      <fieldset disabled>
        <TagTextField aria-label="Titel" value="{Vegan}" onValueChange={onValueChange} />
      </fieldset>,
      { wrapper: TooltipProvider },
    )
    fireEvent.keyDown(chip('Tag Vegan, als Symbol'), { key: 'Delete' })
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Titel' }), { key: 'z', ctrlKey: true })
    expect(onValueChange).not.toHaveBeenCalled()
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
    const zusatz = await screen.findByRole('textbox', { name: 'Zusatz' })
    zusatz.focus()
    type(zusatz, '#veg')
    expect(suggestions()).toBeTruthy()

    fireEvent.keyDown(zusatz, { key: 'Escape' })
    expect(suggestions()).toBeNull()
    expect(fieldText(zusatz)).toBe('#veg')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(zusatz, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('a space behind a chip (#687)', () => {
  // As a browser types it: a text node of its own appears behind the chip, the caret inside it.
  const typeAtCaret = (field: HTMLElement, data: string) => {
    const at = getOffsets(field)!.end
    const el = field
    const sel = el.ownerDocument.getSelection()!
    const range = sel.getRangeAt(0)
    const holder = range.startContainer
    let node: Text
    let offset: number
    if (holder.nodeType === Node.TEXT_NODE) {
      node = holder as Text
      offset = range.startOffset
    } else {
      node = document.createTextNode('')
      el.insertBefore(node, el.childNodes[range.startOffset] ?? null)
      offset = 0
    }
    node.insertData(offset, data)
    sel.setBaseAndExtent(node, offset + data.length, node, offset + data.length)
    fireEvent.input(field, { inputType: 'insertText', data })
    return at
  }

  it('types a space and then more text behind a chip at the end', () => {
    const { field } = setup('Mit {Vegan}', { multiline: true })
    caretAt(field, 'Mit {Vegan}'.length)
    typeAtCaret(field, ' ')
    expect(fieldText(field)).toBe('Mit {Vegan} ')
    typeAtCaret(field, 'a')
    expect(fieldText(field)).toBe('Mit {Vegan} a')
  })

  it('types a space between a chip and the text behind it', () => {
    const { field } = setup('{Vegan}und', { multiline: true })
    caretAt(field, '{Vegan}'.length)
    typeAtCaret(field, ' ')
    expect(fieldText(field)).toBe('{Vegan} und')
  })
})

describe('TagTextField · server search (#700)', () => {
  const pasta: Tag = { id: 'Pastagericht', recipeCount: 3 }

  it('# suggests a tag only the server knows and takes it in its spelling, onto the recipe', async () => {
    const search = vi.spyOn(foodly, 'searchTags').mockResolvedValue([pasta])
    const { field, addRecipeTag } = setup('', { multiline: true })
    type(field, 'Dazu #pas')

    await screen.findByRole('option', { name: 'Pastagericht, in 3 Rezepten' })
    expect(search).toHaveBeenLastCalledWith('pas', 10)
    // The exact name is the server's: no „hinzufügen“ for „pastagericht“.
    type(field, 'Dazu #pastagericht')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Pastagericht · 3, in 3 Rezepten',
      '„Pastagericht“ mit Symbol …',
    ])
    fireEvent.keyDown(field, { key: 'Enter' })

    expect(fieldText(field)).toBe('Dazu {Pastagericht}')
    expect(catalog.list).toContainEqual(pasta)
    expect(addRecipeTag).toHaveBeenCalledWith('Pastagericht')
  })

  it('„Tag einfügen“ finds it too', async () => {
    vi.spyOn(foodly, 'searchTags').mockResolvedValue([pasta])
    const { field } = setup('')
    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))
    const panel = await screen.findByRole('dialog', { name: 'Tag einfügen' })
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Tag suchen' }), { target: { value: 'pas' } })

    fireEvent.click(await within(panel).findByRole('option', { name: 'Pastagericht, in 3 Rezepten' }))
    expect(fieldText(field)).toBe('{Pastagericht}')
    expect(catalog.list).toContainEqual(pasta)
  })
})
