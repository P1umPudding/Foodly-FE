import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { describe, expect, it, vi } from 'vitest'
import { IngredientRow } from './IngredientRow'
import { newIngredient } from '../../editor/draft'
import type { DraftIngredient } from '../../editor/draft'
import { typeText, fieldText } from '../../test/tagField'

vi.mock('../../catalog/CatalogProvider', () => ({
  useIngredients: () => ({
    byId: {
      1: { id: 1, name: 'Zwiebel' },
      2: { id: 2, name: 'Schalotte' },
      3: { id: 3, name: 'Rote Zwiebel' },
      4: { id: 4, name: 'Weizenmehl Type 405', plural: null, aliases: ['Mehl'] },
      5: { id: 5, name: 'Kartoffel', plural: 'Kartoffeln', aliases: ['Erdapfel'] },
    },
    status: 'ready',
  }),
  useTags: () => ({ byId: {}, list: [], add: (id: string) => ({ id, svg: null }) }),
}))

// Holds the line in state like SectionEditor does, so the row re-renders with each patch.
function setup(initial: DraftIngredient) {
  let current = initial
  function Harness() {
    const [line, setLine] = useState(initial)
    return (
      <IngredientRow
        line={line}
        index={0}
        onChange={(patch) => {
          current = { ...current, ...patch }
          setLine(current)
        }}
        onUp={vi.fn()}
        onDown={vi.fn()}
        onRemove={vi.fn()}
        canMoveUp={false}
        canMoveDown={false}
      />
    )
  }
  render(
    <TooltipProvider>
      <Harness />
    </TooltipProvider>,
  )
  return { line: () => current }
}

const zusatz = () => screen.getByLabelText('Zusatz') as HTMLInputElement

const nameField = () => screen.getByRole('combobox', { name: 'Zutat' }) as HTMLInputElement

function pick(name: string) {
  fireEvent.change(nameField(), { target: { value: name } })
  fireEvent.click(screen.getByRole('option', { name }))
}

const catalogLine = (over: Partial<DraftIngredient> = {}): DraftIngredient => ({
  key: 1,
  ingredient: 1,
  text: '',
  amount: '',
  unit: '',
  displayName: null,
  ...over,
})

describe('IngredientRow · Zusatz', () => {
  it('edits the Zusatz once a catalog ingredient is picked', () => {
    const { line } = setup(newIngredient())
    expect(zusatz().getAttribute('aria-disabled')).toBe('true')

    pick('Zwiebel')
    expect(zusatz().getAttribute('aria-disabled')).toBeNull()
    expect(zusatz().hasAttribute('aria-describedby')).toBe(false)

    typeText(zusatz(), 'nach Geschmack')

    expect(fieldText(zusatz())).toBe('nach Geschmack')
    expect(line()).toMatchObject({ ingredient: 1, text: 'nach Geschmack' })
  })

  it('keeps the Zusatz when swapping one catalog ingredient for another', () => {
    const { line } = setup(catalogLine({ text: 'gehackt' }))

    pick('Schalotte')

    expect(line()).toMatchObject({ ingredient: 2, text: 'gehackt' })
    expect(fieldText(zusatz())).toBe('gehackt')
  })

  it('has no active Zusatz on a free-text row, whose name lives in text', () => {
    const { line } = setup(catalogLine({ ingredient: null, text: 'Salz' }))

    expect(zusatz().getAttribute('aria-disabled')).toBe('true')
    expect(fieldText(zusatz())).toBe('')
    const hintId = zusatz().getAttribute('aria-describedby')
    expect(hintId && document.getElementById(hintId)?.textContent).toBe('Zusatz nur bei Zutaten aus dem Katalog')
    expect(nameField().value).toBe('Salz')
    expect(line().text).toBe('Salz')
  })

  it('does not turn the free-text name into a Zusatz when a catalog ingredient is picked', () => {
    const { line } = setup(catalogLine({ ingredient: null, text: 'Salz' }))

    pick('Zwiebel')

    expect(line()).toMatchObject({ ingredient: 1, text: '' })
    expect(fieldText(zusatz())).toBe('')
  })

  it('replaces a catalog ingredient and its Zusatz with free text without mixing them', () => {
    const { line } = setup(catalogLine({ text: 'gehackt' }))

    fireEvent.change(nameField(), { target: { value: 'Zimtstange' } })
    fireEvent.click(screen.getByRole('option', { name: '„Zimtstange“ als Freitext übernehmen' }))

    expect(line()).toMatchObject({ ingredient: null, text: 'Zimtstange' })
    expect(zusatz().getAttribute('aria-disabled')).toBe('true')
  })

  it('keeps the catalog ingredient and its Zusatz while the name is being typed over', () => {
    const { line } = setup(catalogLine({ text: 'gehackt' }))

    fireEvent.change(nameField(), { target: { value: 'Schal' } })
    expect(zusatz().getAttribute('aria-disabled')).toBeNull()
    expect(line()).toMatchObject({ ingredient: 1, text: 'gehackt' })

    fireEvent.keyDown(nameField(), { key: 'Escape' })
    fireEvent.keyDown(nameField(), { key: 'Escape' })
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: 1, text: 'gehackt' })
  })

  it('opens the unit suggestions on a click and takes one', () => {
    const { line } = setup(catalogLine())

    fireEvent.click(screen.getByRole('combobox', { name: 'Einheit' }))
    fireEvent.click(screen.getByRole('option', { name: 'EL' }))

    expect(line().unit).toBe('EL')
  })
})

describe('IngredientRow · free-text marker (#606)', () => {
  const HINT = 'Nicht im Katalog – zählt nicht für Nährwerte'
  const marker = () => screen.queryByRole('button', { name: HINT })
  const freeText = (text: string) => ({ ...newIngredient(), text })

  it('marks free text only, not a catalog or an empty row', () => {
    setup(freeText('zwiebel'))
    expect(marker()).not.toBeNull()
    cleanup()
    setup(catalogLine({ text: 'gehackt' }))
    expect(marker()).toBeNull()
    cleanup()
    setup(freeText(''))
    expect(marker()).toBeNull()
  })

  it('opens the suggestions for the free text, the exact entry first: Enter links it and the marker goes', () => {
    const { line } = setup(freeText('zwiebel'))
    fireEvent.click(marker()!)

    expect(document.activeElement).toBe(nameField())
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Zwiebel', 'Rote Zwiebel'])
    fireEvent.keyDown(nameField(), { key: 'Enter' })

    expect(line()).toMatchObject({ ingredient: 1, text: '' })
    expect(marker()).toBeNull()

    // Free text again: the marker is back.
    fireEvent.change(nameField(), { target: { value: 'Brühe' } })
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: null, text: 'Brühe' })
    expect(marker()).not.toBeNull()
  })

  it('explains itself in a tooltip', async () => {
    setup(freeText('zwiebel'))
    fireEvent.focus(marker()!)
    expect((await screen.findByRole('tooltip')).textContent).toBe(HINT)
  })

  it('opens them for the stored text when the field was just emptied', () => {
    setup(freeText('zwiebel'))
    fireEvent.change(nameField(), { target: { value: '' } })
    fireEvent.click(marker()!)
    expect(nameField().value).toBe('zwiebel')
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  it('left again without a choice, the row stays as it was', () => {
    const { line } = setup(freeText('zwiebel'))
    fireEvent.click(marker()!)
    fireEvent.blur(nameField())

    expect(line()).toMatchObject({ ingredient: null, text: 'zwiebel' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('IngredientRow · alias (#608)', () => {
  const type = (text: string) => fireEvent.change(nameField(), { target: { value: text } })

  it('picked by an alias, the row shows it and keeps the link; the list names the entry behind it', () => {
    const { line } = setup(newIngredient())
    type('mehl')
    fireEvent.click(screen.getByRole('option', { name: 'Mehl · Weizenmehl Type 405' }))

    expect(line()).toMatchObject({ ingredient: 4, displayName: 'Mehl' })
    expect(nameField().value).toBe('Mehl')

    // Visited without a change: still the same line.
    type('Mehl')
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: 4, displayName: 'Mehl' })
  })

  it('by name or plural there is none, and another entry or free text drops it', () => {
    const { line } = setup(catalogLine({ ingredient: 4, displayName: 'Mehl' }))
    type('Kartoffeln')
    fireEvent.keyDown(nameField(), { key: 'Enter' })
    expect(line()).toMatchObject({ ingredient: 5, displayName: null })

    type('erdapfel')
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: 5, displayName: 'Erdapfel' })

    type('Kartoffel')
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: 5, displayName: null })

    type('erdapfel')
    fireEvent.blur(nameField())
    type('Kohlrabi')
    fireEvent.blur(nameField())
    expect(line()).toMatchObject({ ingredient: null, text: 'Kohlrabi', displayName: null })
  })
})
