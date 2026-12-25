import { useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { setViewport } from '../../test/viewport'
import { TagPicker } from './TagPicker'
import { resetTagIconCache } from '../../api/assets'
import type { Tag, TagId } from '../../api/protocol'

// The mode is read when the modules load, so pin mock mode before the imports run (vi.hoisted).
vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))
// The catalog in usage order (as GET /tags?sort=usage answers); `add` appends like the real one.
const catalog = vi.hoisted(() => {
  const seed = (): Tag[] => [
    { id: 'Vegan', icon: 'fluent:1f331' },
    { id: 'Vegetarisch', icon: 'fluent:1f331' },
    { id: 'Scharf' },
  ]
  const state = { list: seed(), seed, server: { Vegan: 1, Vegetarisch: 1, Scharf: 1 } as Record<string, number> }
  return state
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
  useTags: () => ({
    byId: Object.fromEntries(catalog.list.map((t) => [t.id, t])),
    list: catalog.list,
    status: 'ready',
    add: (id: string) => {
      const tag = { id }
      catalog.list = [...catalog.list, tag]
      return tag
    },
    forget: (id: string) => {
      catalog.list = catalog.list.filter((t) => t.id !== id || t.id in catalog.server)
    },
  }),
}))

afterEach(() => {
  resetTagIconCache()
  catalog.list = catalog.seed()
})
afterAll(() => vi.unstubAllEnvs())

function Stateful({ initial = [] as TagId[], onChange = vi.fn() }) {
  const [tags, setTags] = useState(initial)
  return (
    <TagPicker
      inputId="tags"
      onReplace={() => {}}
      value={tags}
      onChange={(next) => {
        onChange(next)
        setTags(next)
      }}
    />
  )
}

const input = () => screen.getByRole<HTMLInputElement>('combobox')
const chip = (name: string) => screen.getByRole('button', { name: `${name} entfernen` }).parentElement!
const chips = () => screen.queryAllByRole('button', { name: / entfernen$/ }).map((b) => b.getAttribute('aria-label'))

describe('TagPicker', () => {
  it('is one field with the placeholder "Tag hinzufügen"', () => {
    render(<Stateful initial={['Vegan']} />)

    expect(input().getAttribute('placeholder')).toBe('Tag hinzufügen')
    expect(chips()).toEqual(['Vegan entfernen'])
  })

  it('suggests matching tags right below the field while typing, without the chosen ones', () => {
    render(<Stateful initial={['Vegan']} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'veg' } })

    expect(input().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Vegetarisch',
      '„Veg“ hinzufügen',
      '„Veg“ mit Symbol …',
    ])
  })

  it('shows how many recipes use each tag, none for a new tag or a count of 0 (#641)', () => {
    catalog.list = [
      { id: 'Vegan', icon: 'fluent:1f331', recipeCount: 3 },
      { id: 'Vegetarisch', icon: 'fluent:1f331', recipeCount: 1 },
      { id: 'Scharf', recipeCount: 0 },
      { id: 'Grillen' },
    ]
    render(
      <TooltipProvider>
        <Stateful />
      </TooltipProvider>,
    )

    fireEvent.focus(input())

    // Order as before (usage), the number right after the name (#771).
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Vegan · 3, in 3 Rezepten',
      'Vegetarisch · 1, in 1 Rezept',
      'Scharf',
      'Grillen',
    ])
    expect(screen.getByRole('option', { name: 'Vegan, in 3 Rezepten' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Vegetarisch, in 1 Rezept' })).toBeTruthy()

    fireEvent.change(input(), { target: { value: 'neu' } })
    expect(screen.getByRole('option', { name: '„Neu“ hinzufügen' }).textContent).toBe('„Neu“ hinzufügen')
  })

  it('adds a tag with the arrow keys and Enter', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 've' } })
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    const active = screen.getByRole('option', { selected: true })
    expect(input().getAttribute('aria-activedescendant')).toBe(active.id)
    expect(active.textContent).toBe('Vegetarisch')
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(onChange).toHaveBeenLastCalledWith(['Vegetarisch'])
    expect(chips()).toEqual(['Vegetarisch entfernen'])
    expect((input() as HTMLInputElement).value).toBe('')
  })

  it('removes the last tag with Backspace in the empty field', () => {
    render(<Stateful initial={['Vegan', 'Scharf']} />)

    fireEvent.keyDown(input(), { key: 'Backspace' })

    expect(chips()).toEqual(['Vegan entfernen'])
  })

  it('removes a tag with its ✕ (a button, so reachable by Tab and Enter)', () => {
    render(<Stateful initial={['Vegan', 'Scharf']} />)

    fireEvent.click(screen.getByRole('button', { name: 'Vegan entfernen' }))

    expect(chips()).toEqual(['Scharf entfernen'])
  })

  it('closes the suggestions with Escape', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.keyDown(input(), { key: 'Escape' })

    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input().getAttribute('aria-expanded')).toBe('false')
  })

  it('closes the suggestions when the field loses focus', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.blur(input())

    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('ArrowUp with nothing highlighted wraps to the last suggestion', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.keyDown(input(), { key: 'ArrowUp' })

    expect(screen.getByRole('option', { selected: true }).textContent).toBe('Scharf')
  })

  it('keeps focus in the field after removing a tag with its ✕', () => {
    render(<Stateful initial={['Vegan']} />)

    fireEvent.click(screen.getByRole('button', { name: 'Vegan entfernen' }))

    expect(document.activeElement).toBe(input())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('adds a tag by clicking its suggestion', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.click(screen.getByRole('option', { name: 'Scharf' }))

    expect(chips()).toEqual(['Scharf entfernen'])
  })

  it('shows the icon of a tag in its chip and in its suggestion, decorative next to the name', () => {
    render(<Stateful initial={['Vegan', 'Scharf']} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'veg' } })

    const icon = chip('Vegan').querySelector('img')!
    expect(icon.getAttribute('alt')).toBe('')
    expect(icon.getAttribute('src')).toMatch(/tag-icons\/fluent\/1f331\.svg$/)
    expect(chip('Scharf').querySelector('img')).toBeNull()
    expect(chip('Scharf').querySelector('svg.lucide-hash')).not.toBeNull()
    expect(screen.getByRole('option', { name: 'Vegetarisch' }).querySelector('img')).not.toBeNull()
  })

  it('shows an old tag id (#973) by its name, without a symbol, and keeps the id', () => {
    const old = `Eigen~svg:${'a'.repeat(64)}`
    const onChange = vi.fn()
    render(<Stateful initial={[old]} onChange={onChange} />)

    expect(chips()).toEqual(['Eigen entfernen'])
    expect(chip('Eigen').querySelector('img')).toBeNull()
    fireEvent.focus(input())
    fireEvent.click(screen.getByRole('option', { name: 'Scharf' }))
    expect(onChange).toHaveBeenCalledWith([old, 'Scharf'])
  })

  it('drops an icon that fails to load and keeps the name, other icons stay', () => {
    render(<Stateful initial={['Vegan']} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'veg' } })
    fireEvent.error(chip('Vegan').querySelector('img')!)

    expect(chip('Vegan').querySelector('img')).toBeNull()
    expect(screen.getByRole('option', { name: 'Vegetarisch' }).querySelector('img')).not.toBeNull()
  })

  it('suggests the most used tags on focus without input, in the server order, at most 8', () => {
    catalog.list = Array.from({ length: 10 }, (_, i) => ({ id: `Tag ${i + 1}` }))
    render(<Stateful initial={['Tag 2']} />)

    fireEvent.focus(input())

    expect(screen.getByRole('listbox', { name: 'Meistgenutzte Tags' })).toBeTruthy()
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Tag 1',
      'Tag 3',
      'Tag 4',
      'Tag 5',
      'Tag 6',
      'Tag 7',
      'Tag 8',
      'Tag 9',
    ])
    expect(input().getAttribute('aria-activedescendant')).toBeNull()
  })

  it('offers a new tag as the last option „„<Text>“ hinzufügen“', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Veg' } })

    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Vegan',
      'Vegetarisch',
      '„Veg“ hinzufügen',
      '„Veg“ mit Symbol …',
    ])
  })

  it('puts the exact match first and offers no new tag for it', () => {
    catalog.list = [{ id: 'Suppen' }, { id: 'Suppe' }]
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'suppe' } })

    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Suppe', 'Suppen', '„Suppe“ mit Symbol …'])
  })

  it('creates a new tag with Enter on free text, in its canonical spelling (#714), and puts it into the catalog', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: '  Meal   Prep ' } })
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(onChange).toHaveBeenLastCalledWith(['Meal prep'])
    expect(catalog.list.map((t) => t.id)).toContain('Meal prep')
    expect((input() as HTMLInputElement).value).toBe('')
  })

  it('creates a new tag with a comma, typed or pasted, and keeps the rest in the field', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Grillen,' } })
    expect(onChange).toHaveBeenLastCalledWith(['Grillen'])
    expect((input() as HTMLInputElement).value).toBe('')

    fireEvent.change(input(), { target: { value: 'Sommer, scharf, Pic' } })
    expect(onChange).toHaveBeenLastCalledWith(['Grillen', 'Sommer', 'Scharf'])
    expect((input() as HTMLInputElement).value).toBe('Pic')
  })

  it('takes the existing tag for „ #Vegan “ instead of creating one', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: ' #vegan ' } })
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(onChange).toHaveBeenLastCalledWith(['Vegan'])
    expect(catalog.list).toHaveLength(3)
  })

  it('does not add a tag twice in another spelling', () => {
    const onChange = vi.fn()
    render(<Stateful initial={['Vegan']} onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'VEGAN,' } })

    expect(onChange).not.toHaveBeenCalled()
    expect(chips()).toEqual(['Vegan entfernen'])
  })

  it('refuses a new tag over 40 characters and keeps the text', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)
    const long = 'x'.repeat(41)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: long } })
    expect(screen.getByText('Tags haben höchstens 40 Zeichen.')).toBeTruthy()
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(onChange).not.toHaveBeenCalled()
    expect((input() as HTMLInputElement).value).toBe(long)
    expect(input().getAttribute('aria-describedby')).toBeTruthy()
  })

  it('suggests a close existing tag after creating one, and the hint swaps it in', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Vegetarich' } })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['Vegetarich'])

    fireEvent.click(screen.getByRole('button', { name: 'Meinst du ‚Vegetarisch‘?' }))

    expect(onChange).toHaveBeenLastCalledWith(['Vegetarisch'])
    expect(screen.queryByRole('button', { name: /Meinst du/ })).toBeNull()
    // The typo doesn't linger in the catalog.
    expect(catalog.list.map((t) => t.id)).toEqual(['Vegan', 'Vegetarisch', 'Scharf'])
  })

  it('drops a new tag from the catalog again when its chip is removed before any save', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Grillen,' } })
    fireEvent.click(screen.getByRole('button', { name: 'Grillen entfernen' }))

    expect(catalog.list.map((t) => t.id)).toEqual(['Vegan', 'Vegetarisch', 'Scharf'])
  })

  it('hides the hint once an existing tag is added', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Scharfe,' } })
    fireEvent.change(input(), { target: { value: 'vegan' } })
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(screen.queryByRole('button', { name: /Meinst du/ })).toBeNull()
  })

  it('leaves the Enter that ends an IME composition alone', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Neu' } })
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })

    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps the new tag when the hint is ignored', () => {
    render(<Stateful />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Scharfe,' } })
    expect(screen.getByRole('button', { name: 'Meinst du ‚Scharf‘?' })).toBeTruthy()
    fireEvent.change(input(), { target: { value: 'Grillen,' } })

    expect(chips()).toEqual(['Scharfe entfernen', 'Grillen entfernen'])
    expect(screen.queryByRole('button', { name: /Meinst du/ })).toBeNull()
  })

  it('shows the standard symbol for tags without an icon, in chips and suggestions', () => {
    render(<Stateful initial={['Vegan']} />)

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Neu,' } })
    fireEvent.change(input(), { target: { value: 'scha' } })

    expect(chip('Neu').querySelector('svg.lucide-hash')).not.toBeNull()
    expect(screen.getByRole('option', { name: 'Scharf' }).querySelector('svg.lucide-hash')).not.toBeNull()
    expect(chip('Vegan').querySelector('svg.lucide-hash')).toBeNull()
  })
})

describe('TagPicker with tag variants (#766)', () => {
  it('shows a chosen variant by its name and finds variants by name only', () => {
    catalog.list = [...catalog.seed(), { id: 'Vegan~fluent:1f331' }]
    render(<Stateful initial={['Vegan~fluent:1f331']} />)
    expect(chips()).toEqual(['Vegan entfernen'])
    expect(chip('Vegan').textContent).toBe('Vegan')

    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'veg' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Vegan',
      'Vegetarisch',
      '„Veg“ hinzufügen',
      '„Veg“ mit Symbol …',
    ])
    for (const q of ['fluent', '1f331']) {
      fireEvent.change(input(), { target: { value: q } })
      expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
        `„${q === 'fluent' ? 'Fluent' : q}“ hinzufügen`,
        `„${q === 'fluent' ? 'Fluent' : q}“ mit Symbol …`,
      ])
    }
  })
})

describe('TagPicker: each variant its own row (#771)', () => {
  it('shows symbol, name and number of each variant, searched on the name only', () => {
    catalog.list = [
      { id: 'Vegan~fluent:1f331', recipeCount: 42 },
      { id: 'Vegan', recipeCount: 12 },
    ]
    render(
      <TooltipProvider>
        <Stateful />
      </TooltipProvider>,
    )
    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'veg' } })

    const rows = screen.getAllByRole('option')
    expect(rows.map((o) => o.textContent)).toEqual([
      'Vegan · 42, in 42 Rezepten',
      'Vegan · 12, in 12 Rezepten',
      '„Veg“ hinzufügen',
      '„Veg“ mit Symbol …',
    ])
    // The 🌱 variant shows its emoji at 16 px, the one without a symbol the stand-in.
    const emoji = rows[0].querySelector('img')
    expect(emoji?.getAttribute('src')).toMatch(/tag-icons\/fluent\/1f331\.svg$/)
    expect(emoji?.getAttribute('class')).toContain('h-4')
    expect(rows[1].querySelector('svg.lucide-hash')?.getAttribute('class')).toContain('size-4')
    expect(rows[0].querySelector('.tabular-nums')?.textContent).toBe(' · 42')

    fireEvent.change(input(), { target: { value: 'fluent' } })
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '„Fluent“ hinzufügen',
      '„Fluent“ mit Symbol …',
    ])
  })
})

describe('TagPicker: new tag with a symbol (#772)', () => {
  it('„Vegan“ with 🌱 goes on the recipe as Vegan~fluent:1f331, the chip shows the symbol and is named „Vegan“', () => {
    const onChange = vi.fn()
    catalog.list = []
    render(<Stateful onChange={onChange} />, { wrapper: TooltipProvider })
    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Vegan' } })
    const option = screen.getByRole('option', { name: '„Vegan“ mit Symbol …' })
    expect(option.querySelector('svg.lucide-smile-plus')).not.toBeNull()
    fireEvent.click(option)
    fireEvent.click(screen.getByRole('button', { name: 'Keimling' }))
    expect(onChange).toHaveBeenLastCalledWith(['Vegan~fluent:1f331'])
    expect(chips()).toEqual(['Vegan entfernen'])
    expect(chip('Vegan').querySelector('img')).not.toBeNull()
    expect(input().value).toBe('')
    expect(document.activeElement).toBe(input())
  })

  it('takes the spelling of an existing „Vegan“ for „vegan“, and Enter on the option opens the picker too', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />, { wrapper: TooltipProvider })
    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'vegan' } })
    const options = screen.getAllByRole('option')
    for (let i = 0; i < options.length; i++) fireEvent.keyDown(input(), { key: 'ArrowDown' })
    expect(options[options.length - 1].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(input(), { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Keimling' }))
    expect(onChange).toHaveBeenLastCalledWith(['Vegan~fluent:1f331'])
  })

  it('closed without a pick: nothing changes, the text stays in the field', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />, { wrapper: TooltipProvider })
    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value: 'Vegan' } })
    fireEvent.click(screen.getByRole('option', { name: '„Vegan“ mit Symbol …' }))
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(input().value).toBe('Vegan')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('TagPicker: finding the symbol of a new tag (#964)', () => {
  const symbolLink = () => screen.queryByRole('button', { name: 'Symbol wählen' })
  const type = (value: string) => fireEvent.change(input(), { target: { value } })
  const enter = (value: string) => {
    fireEvent.focus(input())
    type(value)
    fireEvent.keyDown(input(), { key: 'Enter' })
  }

  it('„mit Symbol …“ stands below the scrolling suggestions, still an option of the listbox', () => {
    render(<Stateful />, { wrapper: TooltipProvider })
    fireEvent.focus(input())
    type('veg')
    const listbox = screen.getByRole('listbox')
    const options = within(listbox).getAllByRole('option')
    const scroller = listbox.querySelector('.overflow-y-auto')!
    expect(options.map((o) => [o.textContent, scroller.contains(o)])).toEqual([
      ['Vegan', true],
      ['Vegetarisch', true],
      ['„Veg“ hinzufügen', true],
      ['„Veg“ mit Symbol …', false],
    ])
  })

  it('a new tag without a symbol says so and offers one; the list is out of the way', () => {
    render(<Stateful />, { wrapper: TooltipProvider })
    enter('Grillen')
    const link = symbolLink()!
    expect(link.closest('[role=status]')?.textContent).toBe('Neuer Tag „Grillen“.Symbol wählen')
    expect(link.className).toContain('touch:min-h-10')
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.click(input())
    expect(screen.getByRole('listbox', { name: 'Meistgenutzte Tags' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Grillen entfernen' }))
    expect(symbolLink()).toBeNull()
  })

  it('beside „Meinst du …?“, which still swaps the tag', () => {
    const onChange = vi.fn()
    render(<Stateful onChange={onChange} />, { wrapper: TooltipProvider })
    enter('Vegetarich')
    expect(symbolLink()?.closest('[role=status]')?.textContent).toBe(
      'Neuer Tag „Vegetarich“.Meinst du ‚Vegetarisch‘?Symbol wählen',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Meinst du ‚Vegetarisch‘?' }))
    expect(onChange).toHaveBeenLastCalledWith(['Vegetarisch'])
    expect(symbolLink()).toBeNull()
  })

  it('no hint for an existing tag, typed or picked, nor for a new one with a symbol', () => {
    render(<Stateful />, { wrapper: TooltipProvider })
    enter('Grillen')
    enter('vegan')
    expect(symbolLink()).toBeNull()
    enter('Backen')
    type('scharf')
    fireEvent.click(screen.getByRole('option', { name: 'Scharf' }))
    expect(symbolLink()).toBeNull()
    enter('Picknick~fluent:1f331')
    expect(chips()).toContain('Picknick entfernen')
    expect(symbolLink()).toBeNull()
  })

  it('on the phone the page scrolls until the whole list is in sight, the field staying in view', () => {
    setViewport(390)
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    let bottom = 900
    let top = 600
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'listbox'
        ? new DOMRect(0, bottom - 240, 300, 240)
        : new DOMRect(0, top, 300, 40)
    })
    try {
      render(<Stateful />, { wrapper: TooltipProvider })
      fireEvent.focus(input())
      expect(scrollBy).not.toHaveBeenCalled()
      type('v')
      expect(scrollBy).toHaveBeenLastCalledWith({ top: 108, behavior: 'instant' })
      top = 50
      type('ve')
      expect(scrollBy).toHaveBeenLastCalledWith({ top: 50, behavior: 'instant' })
      bottom = 700
      scrollBy.mockClear()
      type('veg')
      expect(scrollBy).not.toHaveBeenCalled()
      bottom = 900
      act(() => setViewport(1024))
      type('vega')
      expect(scrollBy).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
      setViewport(1024)
    }
  })

  it('pasted text after a comma keeps its suggestions open', () => {
    render(<Stateful />, { wrapper: TooltipProvider })
    fireEvent.focus(input())
    type('Grillen, veg')
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Vegan' })).toBeTruthy()
  })
})
