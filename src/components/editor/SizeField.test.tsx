import { fireEvent, render as rtlRender, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { SizeField } from './SizeField'
import { sizeNumberError, type Draft } from '../../editor/draft'
import { fieldText } from '../../test/tagField'

// TagTextField reads the tag catalog, and its „Tag einfügen“ button has a tooltip.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: TooltipProvider })
vi.mock('../../catalog/CatalogProvider', () => ({
  useCategories: () => ({ list: [], status: 'ready', error: null, retry: () => {} }),
  useCategoryWriter: () => ({ patch: () => true, refresh: () => {}, reorder: async () => {} }),
  useTags: () => ({ byId: {}, list: [], add: (id: string) => ({ id, svg: null }) }),
}))

// Holds the number like the editor draft does and derives the error the same way BasicsCard does.
function Stateful({ initial, onPatch }: { initial: number | null; onPatch?: (patch: Partial<Draft>) => void }) {
  const [sizeNumber, setSizeNumber] = useState(initial)
  return (
    <SizeField
      mode="portions"
      sizeNumber={sizeNumber}
      sizeText=""
      sizeNote=""
      error={sizeNumberError({ sizeMode: 'portions', sizeNumber })}
      onChange={(patch) => {
        onPatch?.(patch)
        if ('sizeNumber' in patch) setSizeNumber(patch.sizeNumber ?? null)
      }}
    />
  )
}

const count = () => screen.getByLabelText('Anzahl') as HTMLInputElement

describe('SizeField', () => {
  it('edits the portion count in portions mode', () => {
    const onChange = vi.fn()
    render(
      <SizeField mode="portions" sizeNumber={4} sizeText="{Portionen}" sizeNote="" error={null} onChange={onChange} />,
    )

    fireEvent.change(screen.getByLabelText('Anzahl'), { target: { value: '6' } })

    expect(onChange).toHaveBeenCalledWith({ sizeNumber: 6 })
  })

  it('switching to text mode clears the number', () => {
    const onChange = vi.fn()
    render(
      <SizeField mode="portions" sizeNumber={4} sizeText="{Portionen}" sizeNote="" error={null} onChange={onChange} />,
    )

    fireEvent.click(screen.getByRole('radio', { name: 'Freitext' }))

    expect(onChange).toHaveBeenCalledWith({ sizeMode: 'text', sizeNumber: null })
  })

  it('switching back to portions keeps the text', () => {
    const onChange = vi.fn()
    render(<SizeField mode="text" sizeNumber={null} sizeText="Blech" sizeNote="" error={null} onChange={onChange} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Portionen' }))

    expect(onChange).toHaveBeenCalledWith({ sizeMode: 'portions' })
  })

  it('is a segment labelled "Größe" whose active option stays chosen when clicked again', () => {
    const onChange = vi.fn()
    render(<SizeField mode="portions" sizeNumber={4} sizeText="" sizeNote="" error={null} onChange={onChange} />)

    expect(screen.getByRole('group', { name: 'Größe' })).toBeTruthy()
    const active = screen.getByRole('radio', { name: 'Portionen' })
    expect(active.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(active)

    expect(onChange).not.toHaveBeenCalled()
  })

  // jsdom renders no CSS, so the classes that decide the cascade are checked: postxl's data-[state=on]:bg-accent
  // beats a plain bg-card, so the active look needs its own data-[state=on]: classes (as in Segment.tsx).
  it('styles the active segment as a raised card surface that the postxl accent does not override', () => {
    render(<SizeField mode="portions" sizeNumber={4} sizeText="" sizeNote="" error={null} onChange={vi.fn()} />)
    const classes = (el: HTMLElement) => el.className.split(/\s+/)

    expect(classes(screen.getByRole('group', { name: 'Größe' }))).toContain('bg-seg')

    const active = screen.getByRole('radio', { name: 'Portionen' })
    expect(active.getAttribute('data-state')).toBe('on')
    expect(classes(active)).toEqual(
      expect.arrayContaining(['bg-card', 'shadow-seg', 'text-foreground', 'data-[state=on]:bg-card']),
    )
    expect(classes(active)).not.toContain('data-[state=on]:bg-accent')
    expect(classes(active)).not.toContain('data-[state=on]:text-accent-foreground')

    const inactive = screen.getByRole('radio', { name: 'Freitext' })
    expect(classes(inactive)).toContain('text-muted-foreground')
    expect(classes(inactive)).not.toContain('bg-card')
  })

  it('explains both modes with the mockup hint and the 26 cm example', () => {
    render(<SizeField mode="text" sizeNumber={null} sizeText="" sizeNote="" error={null} onChange={vi.fn()} />)

    expect(screen.getByText(/Portionen: Beim Kochen wählt man die Anzahl, Mengen rechnen sich um\./)).toBeTruthy()
    expect(screen.getByText(/„26 cm \{Springform\}“/)).toBeTruthy()
    expect(screen.getByLabelText('Bezeichnung').getAttribute('aria-placeholder')).toBe('26 cm {Springform}')
  })

  it('hides the number input in text mode', () => {
    render(
      <SizeField
        mode="text"
        sizeNumber={null}
        sizeText="28 cm {Springform}"
        sizeNote=""
        error={null}
        onChange={vi.fn()}
      />,
    )

    expect(screen.queryByLabelText('Anzahl')).toBeNull()
    // No @testing-library/jest-dom in this project (toHaveValue isn't available)
    // — read the DOM value directly, see RecipeList.search.test.tsx for the same idiom.
    expect(fieldText(screen.getByLabelText('Bezeichnung'))).toBe('28 cm {Springform}')
  })

  it.each(['0', '-2', 'abc', '0,1', '1000'])('flags %s once the field is left', (value) => {
    render(<Stateful initial={4} />)

    fireEvent.change(count(), { target: { value } })
    expect(screen.queryByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')).toBeNull()
    fireEvent.blur(count())

    const error = screen.getByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')
    expect(count().getAttribute('aria-invalid')).toBe('true')
    expect(count().getAttribute('aria-describedby')).toBe(error.id)
  })

  it('takes a decimal with a comma and shows it as a German number after leaving', () => {
    const onChange = vi.fn()
    render(<Stateful initial={4} onPatch={onChange} />)

    fireEvent.change(count(), { target: { value: '2,' } })
    expect(count().value).toBe('2,')
    fireEvent.change(count(), { target: { value: '2.50' } })
    expect(count().value).toBe('2.50')
    expect(onChange).toHaveBeenLastCalledWith({ sizeNumber: 2.5 })
    fireEvent.blur(count())
    expect(count().value).toBe('2,5')
  })

  it('keeps an entry that is no number in the field', () => {
    render(<Stateful initial={4} />)
    fireEvent.change(count(), { target: { value: 'abc' } })
    fireEvent.blur(count())
    expect(count().value).toBe('abc')
  })

  it('has the note field in portions mode only', () => {
    const props = { sizeNumber: 4, sizeText: '', sizeNote: '1 Auflaufform', error: null, onChange: vi.fn() }
    const { rerender } = render(<SizeField mode="portions" {...props} />)
    const note = screen.getByLabelText('Form / Bezugsgröße')
    expect(fieldText(note)).toBe('1 Auflaufform')
    expect(note.getAttribute('aria-placeholder')).toBe('z. B. 1 Auflaufform (30×20 cm)')
    rerender(<SizeField mode="text" {...props} sizeNumber={null} />)
    expect(screen.queryByLabelText('Form / Bezugsgröße')).toBeNull()
  })

  it('shows at once that a note misses its number after switching to text and back', () => {
    function Draftlike() {
      const [draft, setDraft] = useState<Pick<Draft, 'sizeMode' | 'sizeNumber' | 'sizeNote'>>({
        sizeMode: 'portions',
        sizeNumber: 4,
        sizeNote: '1 Blech',
      })
      return (
        <SizeField
          mode={draft.sizeMode}
          sizeNumber={draft.sizeNumber}
          sizeText=""
          sizeNote={draft.sizeNote}
          error={sizeNumberError(draft)}
          onChange={(patch) => setDraft({ ...draft, ...patch })}
        />
      )
    }
    render(<Draftlike />)
    fireEvent.click(screen.getByRole('radio', { name: 'Freitext' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Portionen' }))
    expect(screen.getByText('Zur Form gehört eine Anzahl Portionen.')).toBeTruthy()
  })

  it('accepts an empty count', () => {
    render(<Stateful initial={4} />)

    fireEvent.change(count(), { target: { value: '' } })
    fireEvent.blur(count())

    expect(screen.queryByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')).toBeNull()
    expect(count().getAttribute('aria-invalid')).toBeNull()
  })

  it('shows an invalid count from old data right away, until it is fixed', () => {
    render(<Stateful initial={0} />)

    expect(screen.getByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')).toBeTruthy()
    fireEvent.change(count(), { target: { value: '2' } })
    expect(screen.queryByText('Bitte eine Zahl von 0,25 bis 999 eingeben.')).toBeNull()
    expect(count().getAttribute('aria-invalid')).toBeNull()
  })
})
