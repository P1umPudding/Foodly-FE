// The step field while it is edited (#638): wider on phones (number and ⋮ fold away and leave the tab order), taller
// everywhere (4 lines up to half the screen, scrolling inside), back at rest after the blur (at most 3 lines).
import { useState, type ReactElement } from 'react'
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openResponsiveMenu } from '../../test/menu'
import { StepRow } from './StepRow'
import { NotesEditor } from './NotesEditor'
import { setViewport } from '../../test/viewport'
import { fieldText, typeText } from '../../test/tagField'

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: TooltipProvider })
vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: {}, list: [{ id: 'Vegan', svg: null }], add: (id: string) => ({ id, svg: null }) }),
}))

afterEach(() => vi.unstubAllGlobals())

const step = () =>
  render(
    <>
      <StepRow
        index={0}
        text="Zwiebeln würfeln."
        onChange={vi.fn()}
        onUp={vi.fn()}
        onDown={vi.fn()}
        onRemove={vi.fn()}
        canMoveUp={false}
        canMoveDown={false}
      />
      <button type="button">danach</button>
    </>,
  )
// By label: with the # suggestions open the field is a combobox.
const field = () => screen.getByLabelText('Schritt 1')
const row = () => field().parentElement!.parentElement!
const menu = () => screen.getByRole('button', { name: 'Schritt 1: Aktionen' })
// The blur is decided a tick later (focus may move on into the field's own panel).
const blurTo = async (el: HTMLElement) => {
  act(() => el.focus())
  await act(() => new Promise((r) => setTimeout(r, 0)))
}
const inert = (el: HTMLElement) => el.closest('[inert]') !== null

describe('StepRow · beim Bearbeiten', () => {
  it('phone: focus widens the field over the whole row and makes it taller; the blur undoes both', async () => {
    setViewport(360)
    step()
    expect(row().className).toContain('grid-cols-[28px_minmax(0,1fr)_30px]')
    expect(field().className).toContain('max-h-[calc(3lh+1rem+2px)]')

    act(() => field().focus())

    expect(row().className).toContain('grid-cols-[0px_minmax(0,1fr)_0px]')
    expect(field().className).toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(field().className).toContain('max-h-[calc((100dvh-var(--vv-inset,0px))/2)]')
    expect(field().className).toContain('overflow-y-auto')
    // Number and menu are out of reach meanwhile.
    expect(inert(menu())).toBe(true)
    expect(inert(screen.getByText('1'))).toBe(true)

    await blurTo(screen.getByRole('button', { name: 'danach' }))

    expect(row().className).toContain('grid-cols-[28px_minmax(0,1fr)_30px]')
    expect(field().className).not.toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(field().className).toContain('max-h-[calc(3lh+1rem+2px)]')
    expect(inert(menu())).toBe(false)
  })

  it('after the blur the menu can be reached and opened again', async () => {
    setViewport(360)
    step()
    act(() => field().focus())
    await blurTo(screen.getByRole('button', { name: 'danach' }))
    // Back in the tab order (jsdom has no Tab; `inert` is what takes it out).
    expect(inert(menu())).toBe(false)
    expect(menu().tabIndex).toBe(0)
    act(() => menu().focus())

    void openResponsiveMenu(menu())

    expect(await screen.findByRole('menuitem', { name: 'Entfernen' })).toBeTruthy()
  })

  it('stays grown while the focus moves into its own „Tag einfügen“ button', async () => {
    setViewport(360)
    step()
    act(() => field().focus())

    await blurTo(screen.getByRole('button', { name: 'Tag einfügen' }))

    expect(field().className).toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(row().className).toContain('grid-cols-[0px_minmax(0,1fr)_0px]')
  })

  it('stays grown while the phone sheet „Tag einfügen“ has the focus', async () => {
    setViewport(360)
    step()
    act(() => field().focus())

    fireEvent.click(screen.getByRole('button', { name: 'Tag einfügen' }))
    const search = await screen.findByRole('combobox', { name: 'Tag suchen' })
    await blurTo(search)

    expect(document.activeElement).toBe(search)
    expect(field().className).toContain('min-h-[calc(4lh+1rem+2px)]')
  })

  it('the # suggestions work in the grown field and keep it grown', async () => {
    setViewport(360)
    function Stateful() {
      const [text, setText] = useState('')
      return (
        <StepRow
          index={0}
          text={text}
          onChange={setText}
          onUp={vi.fn()}
          onDown={vi.fn()}
          onRemove={vi.fn()}
          canMoveUp={false}
          canMoveDown={false}
        />
      )
    }
    render(<Stateful />)

    typeText(field(), 'Dazu #veg')
    expect(screen.getByRole('listbox', { name: 'Tag-Vorschläge' })).toBeTruthy()
    fireEvent.keyDown(field(), { key: 'Enter' })

    expect(fieldText(field())).toBe('Dazu {Vegan}')
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(field().className).toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(row().className).toContain('grid-cols-[0px_minmax(0,1fr)_0px]')
  })

  it('desktop: taller only; number and menu stay in place and reachable', () => {
    setViewport(1200)
    step()

    act(() => field().focus())

    expect(field().className).toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(row().className).toContain('grid-cols-[28px_minmax(0,1fr)_30px]')
    expect(inert(menu())).toBe(false)
  })

  it('animates the change, without any transition under reduced motion', () => {
    setViewport(360)
    const { unmount } = step()
    act(() => field().focus())
    expect(row().className).toContain('transition-[grid-template-columns,column-gap]')
    expect(field().className).toContain('transition-[color,box-shadow,min-height,max-height]')
    unmount()

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce') || query.includes('min-width') === false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    step()
    act(() => field().focus())
    expect(row().className).not.toMatch(/transition/)
    expect(field().className).not.toMatch(/min-height/)
    expect(menu().parentElement?.className).not.toMatch(/transition/)
  })
})

describe('NotesEditor · beim Bearbeiten', () => {
  it('a note grows and is capped like a step; on phones its ⋮ folds away meanwhile', async () => {
    setViewport(360)
    render(<NotesEditor notes={[{ key: 1, text: 'Hält sich drei Tage.' }]} onChange={vi.fn()} />)
    const note = screen.getByRole('textbox', { name: 'Notiz 1' })
    const noteMenu = screen.getByRole('button', { name: 'Notiz 1: Aktionen' })
    expect(note.className).toContain('max-h-[calc(3lh+1rem+2px)]')

    act(() => note.focus())

    expect(note.className).toContain('min-h-[calc(4lh+1rem+2px)]')
    expect(note.className).toContain('max-h-[calc((100dvh-var(--vv-inset,0px))/2)]')
    expect(inert(noteMenu)).toBe(true)

    act(() => note.blur())
    await act(() => new Promise((r) => setTimeout(r, 0)))
    await waitFor(() => expect(note.className).toContain('max-h-[calc(3lh+1rem+2px)]'))
    expect(inert(noteMenu)).toBe(false)
  })
})
