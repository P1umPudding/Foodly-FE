// „Symbol ändern …“ at a recipe tag (#773), with the real symbol picker, menu and catalog.
import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BasicsCard } from './BasicsCard'
import { CatalogProvider } from '../../catalog/CatalogProvider'
import { emptyDraft, type Draft } from '../../editor/draft'
import { setViewport } from '../../test/viewport'
import { stubLayout } from '../../test/virtualLayout'
import type { Tag } from '../../api/protocol'

const listTags = vi.hoisted(() => vi.fn<() => Promise<Tag[]>>())
vi.mock('../../api', () => ({
  foodly: {
    listTags,
    searchTags: () => Promise.resolve([]),
    me: () => Promise.resolve({ id: 1, name: 'Kolja', profilePicture: null }),
    listIngredients: () => Promise.resolve([]),
    listCategories: () => Promise.resolve([]),
    offline: { onSynced: () => () => {} },
    getUsers: () => Promise.resolve([]),
  },
}))
vi.mock('../../api/tagIcons', async (actual) => ({
  ...(await actual<object>()),
  loadIconCategories: () => Promise.resolve([{ id: 'pflanzen', label: 'Pflanzen', count: 1, index: 'index/p.json' }]),
  loadIconCategory: () => Promise.resolve([{ ref: 'fluent:1f331', label: 'seedling', labelDe: 'Keimling' }]),
  loadIconSearch: () => Promise.resolve([]),
}))

let layout: ReturnType<typeof stubLayout>
beforeEach(() => {
  setViewport(1024)
  layout = stubLayout()
  listTags.mockResolvedValue([{ id: 'Vegan', svg: null }])
})
afterEach(() => layout.restore())

let draft: Draft
function Harness({ initial }: { initial: Partial<Draft> }) {
  const [state, setState] = useState<Draft>(() => ({ ...emptyDraft(), ...initial }))
  draft = state
  return <BasicsCard draft={state} onChange={(patch) => setState((d) => ({ ...d, ...patch }))} />
}

async function setup(initial: Partial<Draft>) {
  render(
    <TooltipProvider>
      <CatalogProvider>
        <Harness initial={initial} />
      </CatalogProvider>
    </TooltipProvider>,
  )
  await screen.findByRole('combobox', { name: 'Tags' })
}

const chip = (name = 'Vegan') =>
  within(screen.getByRole('button', { name: `${name} entfernen` }).parentElement!).getByRole('button', { name })

async function openPicker() {
  fireEvent.keyDown(chip(), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Symbol ändern …' }))
  return screen.findByRole('dialog', { name: 'Symbol wählen' })
}

describe('TagPicker: „Symbol ändern …“ (#773)', () => {
  it('changes the tag on the recipe and in its texts, the focus goes to the changed chip', async () => {
    await setup({ name: '{Vegan} und {!Vegan}', tags: ['Scharf', 'Vegan'] })

    await openPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Keimling' }))

    expect(draft.tags).toEqual(['Scharf', 'Vegan~fluent:1f331'])
    expect(draft.name).toBe('{Vegan~fluent:1f331} und {!Vegan~fluent:1f331}')
    await waitFor(() => expect(document.activeElement).toBe(chip()))
  })

  it('works from the sheet on the phone, too (#597)', async () => {
    setViewport(390)
    await setup({ tags: ['Scharf', 'Vegan'] })

    fireEvent.click(chip())
    const sheet = await screen.findByRole('dialog', { name: 'Vegan' })
    fireEvent.click(within(sheet).getByRole('menuitem', { name: 'Symbol ändern …' }))
    await screen.findByRole('dialog', { name: 'Symbol wählen' })
    expect(screen.queryByRole('dialog', { name: 'Vegan' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Keimling' }))

    expect(draft.tags).toEqual(['Scharf', 'Vegan~fluent:1f331'])
    await waitFor(() => expect(document.activeElement).toBe(chip()))
  })

  it('a variant already on the recipe: only the old one goes, the focus moves to the one that stays', async () => {
    await setup({ name: '{Vegan}', tags: ['Vegan', 'Vegan~fluent:1f331'] })

    fireEvent.keyDown(screen.getAllByRole('button', { name: 'Vegan' })[0], { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Symbol ändern …' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Keimling' }))

    expect(draft.tags).toEqual(['Vegan~fluent:1f331'])
    expect(draft.name).toBe('{Vegan~fluent:1f331}')
    await waitFor(() => expect(document.activeElement).toBe(chip()))
  })

  it('„Kein Symbol“ goes back to the plain tag, whose chip shows the hash', async () => {
    await setup({ name: '{!Vegan~fluent:1f331}', tags: ['Vegan~fluent:1f331'] })

    await openPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Kein Symbol' }))

    expect(draft.tags).toEqual(['Vegan'])
    expect(draft.name).toBe('{!Vegan}')
    expect(chip().querySelector('svg.lucide-hash')).not.toBeNull()
  })

  it('offers no „Kein Symbol“ for a tag without one', async () => {
    await setup({ tags: ['Vegan'] })
    await openPicker()
    await screen.findByRole('button', { name: 'Keimling' })
    expect(screen.queryByRole('button', { name: 'Kein Symbol' })).toBeNull()
  })

  it('closed without a pick, or with the symbol it has: nothing changes, the focus is back on the chip', async () => {
    const before = { name: '{Vegan~fluent:1f331}', tags: ['Vegan~fluent:1f331'] }
    await setup(before)

    const dialog = await openPicker()
    await screen.findByRole('button', { name: 'Keimling' })
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(chip()))
    expect(draft).toMatchObject(before)

    await openPicker()
    fireEvent.click(await screen.findByRole('button', { name: 'Keimling' }))
    await waitFor(() => expect(document.activeElement).toBe(chip()))
    expect(draft).toMatchObject(before)
  })
})

describe('TagPicker: „Symbol wählen“ after a new tag (#964)', () => {
  const create = (name: string) => {
    const field = screen.getByRole('combobox', { name: 'Tags' })
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: name } })
    fireEvent.keyDown(field, { key: 'Enter' })
    return screen.getByRole('button', { name: 'Symbol wählen' })
  }

  it.each([1024, 390])('leaves only the tag with the symbol, the focus on its chip (%i px)', async (width) => {
    setViewport(width)
    await setup({ tags: ['Vegan'] })
    const link = create('Grillen')
    expect(draft.tags).toEqual(['Vegan', 'Grillen'])
    fireEvent.click(link)
    const picker = await screen.findByRole('dialog', { name: 'Symbol wählen' })
    fireEvent.click(await within(picker).findByRole('button', { name: 'Keimling' }))

    expect(draft.tags).toEqual(['Vegan', 'Grillen~fluent:1f331'])
    await waitFor(() => expect(document.activeElement).toBe(chip('Grillen')))
    expect(screen.queryByText('Neuer Tag „Grillen“.')).toBeNull()
  })

  it('closed without a pick, tag and hint stay', async () => {
    await setup({})
    fireEvent.click(create('Grillen'))
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Symbol wählen' }), { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(chip('Grillen')))
    expect(draft.tags).toEqual(['Grillen'])
    expect(screen.getByRole('button', { name: 'Symbol wählen' })).toBeTruthy()
  })
})
