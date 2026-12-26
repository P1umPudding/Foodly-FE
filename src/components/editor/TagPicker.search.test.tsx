// The server search over all tags (#700), with the real CatalogProvider and a mocked API.
import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CatalogProvider } from '../../catalog/CatalogProvider'
import { setViewport } from '../../test/viewport'
import { TagPicker } from './TagPicker'
import type { Tag, TagId } from '../../api/protocol'

const listTags = vi.fn<() => Promise<Tag[]>>()
const searchTags = vi.fn<(q: string, limit?: number) => Promise<Tag[]>>()
const synced = new Set<() => void>()
vi.mock('../../api', () => ({
  foodly: {
    listTags: () => listTags(),
    searchTags: (q: string, limit?: number) => searchTags(q, limit),
    me: () => Promise.resolve({ id: 1, name: 'Kolja', profilePicture: null }),
    listIngredients: () => Promise.resolve([]),
    listCategories: () => Promise.resolve([]),
    offline: {
      onSynced: (fn: () => void) => {
        synced.add(fn)
        return () => synced.delete(fn)
      },
    },
    getUsers: () => Promise.resolve([]),
  },
}))

afterEach(() => {
  listTags.mockReset()
  searchTags.mockReset()
  synced.clear()
})

const local: Tag[] = [
  { id: 'Vegetarisch', svg: null, recipeCount: 4 },
  { id: 'Pastinake', svg: null, recipeCount: 1 },
]

function Picker({ onChange = vi.fn() }: { onChange?: (tags: TagId[]) => void }) {
  const [tags, setTags] = useState<TagId[]>([])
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

async function setup(list: Tag[] = local) {
  listTags.mockResolvedValue(list)
  const onChange = vi.fn()
  render(
    <TooltipProvider>
      <CatalogProvider>
        <Picker onChange={onChange} />
      </CatalogProvider>
    </TooltipProvider>,
  )
  const input = await screen.findByRole('combobox')
  fireEvent.focus(input)
  return { input, onChange }
}

// The names as shown, without the numbers.
const optionTexts = () => screen.queryAllByRole('option').map((o) => o.querySelector('.truncate')?.textContent)
const deferred = () => {
  let resolve: (tags: Tag[]) => void = () => {}
  const promise = new Promise<Tag[]>((r) => (resolve = r))
  return { promise, resolve }
}

describe('TagPicker · server search (#700)', () => {
  it('shows the local hits at once and mixes in the server hits after them, without duplicates (AC 1)', async () => {
    searchTags.mockResolvedValue([
      { id: 'Pastagericht', svg: null, recipeCount: 3 },
      { id: 'PASTINAKE', svg: null, recipeCount: 7 },
    ])
    const { input } = await setup()

    fireEvent.change(input, { target: { value: 'pas' } })
    expect(optionTexts()).toEqual(['Pastinake', '„Pas“ hinzufügen', '„Pas“ mit Symbol …'])

    await screen.findByRole('option', { name: 'Pastagericht, in 3 Rezepten' })
    expect(optionTexts()).toEqual(['Pastinake', 'Pastagericht', '„Pas“ hinzufügen', '„Pas“ mit Symbol …'])
    expect(searchTags.mock.calls).toEqual([['pas', 10]])
  })

  it('asks once for quick typing and shows only the answer to the last query (AC 2)', async () => {
    const first = deferred()
    const second = deferred()
    searchTags.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { input } = await setup()

    fireEvent.change(input, { target: { value: 'g' } })
    fireEvent.change(input, { target: { value: 'gr' } })
    await waitFor(() => expect(searchTags).toHaveBeenCalledTimes(1))
    expect(searchTags).toHaveBeenLastCalledWith('gr', 10)

    fireEvent.change(input, { target: { value: 'gri' } })
    await waitFor(() => expect(searchTags).toHaveBeenCalledTimes(2))
    await act(async () => second.resolve([{ id: 'Grillen', svg: null, recipeCount: 2 }]))
    await act(async () => first.resolve([{ id: 'Gratin', svg: null, recipeCount: 5 }]))

    expect(optionTexts()).toEqual(['Grillen', '„Gri“ hinzufügen', '„Gri“ mit Symbol …'])
  })

  it('keeps the local hits and shows no error when the search fails or finds nothing offline (AC 3)', async () => {
    searchTags.mockRejectedValue(new Error('Netzwerkfehler'))
    const { input } = await setup()

    fireEvent.change(input, { target: { value: 'veg' } })
    await waitFor(() => expect(searchTags).toHaveBeenCalled())
    await act(async () => {})
    expect(optionTexts()).toEqual(['Vegetarisch', '„Veg“ hinzufügen', '„Veg“ mit Symbol …'])
    expect(screen.queryByText(/konnten nicht/)).toBeNull()
  })

  it('takes a tag only the server knows in its spelling instead of creating one (AC 4)', async () => {
    searchTags.mockImplementation((q) =>
      Promise.resolve(
        [
          { id: 'Vegan', svg: 'vegan', recipeCount: 9 },
          { id: 'BBQ & Grill', svg: 'bbq', recipeCount: 2 },
        ].filter((t) => t.id.toLowerCase().includes(q.toLowerCase())),
      ),
    )
    const { input, onChange } = await setup()

    fireEvent.change(input, { target: { value: 'vegan' } })
    await screen.findByRole('option', { name: 'Vegan, in 9 Rezepten' })
    expect(optionTexts()).toEqual(['Vegan', '„Vegan“ mit Symbol …'])
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['Vegan'])

    fireEvent.change(input, { target: { value: 'bbq & grill' } })
    await screen.findByRole('option', { name: 'BBQ & Grill, in 2 Rezepten' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['Vegan', 'BBQ & Grill'])
    // Both joined the catalog with the server's data: the chip shows the curated icon, not the # fallback.
    expect(
      screen.getByRole('button', { name: 'BBQ & Grill entfernen' }).parentElement!.querySelector('svg.lucide-hash'),
    ).toBeNull()
  })

  it("creates a name the server doesn't know in its canonical spelling: „LOW CARB“ → „Low carb“", async () => {
    searchTags.mockResolvedValue([])
    const { input, onChange } = await setup()

    fireEvent.change(input, { target: { value: 'LOW CARB' } })
    expect(optionTexts()).toEqual(['„Low carb“ hinzufügen', '„Low carb“ mit Symbol …'])
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['Low carb'])
  })
})

describe('the hint on a new tag (#964)', () => {
  const create = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } })
    fireEvent.keyDown(input, { key: 'Enter' })
  }

  it('taken before the search answered, a tag the server knows is not called new', async () => {
    searchTags.mockImplementation((q) => Promise.resolve(q === 'Vegan' ? [{ id: 'Vegan', svg: null }] : []))
    const { input, onChange } = await setup()
    create(input, 'vegan')
    expect(onChange).toHaveBeenLastCalledWith(['Vegan'])
    await waitFor(() => expect(screen.queryByText('Neuer Tag „Vegan“.')).toBeNull())

    create(input, 'Grillen')
    await waitFor(() => expect(searchTags).toHaveBeenLastCalledWith('Grillen', 10))
    await act(async () => {})
    expect(screen.getByRole('button', { name: 'Symbol wählen' })).toBeTruthy()
  })

  it('hits that arrive later make the list longer: on the phone the page follows', async () => {
    const { promise, resolve } = deferred()
    searchTags.mockReturnValue(promise)
    const { input } = await setup()
    act(() => setViewport(390))
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    // jsdom has no layout: every option is 100 px, below a screen of height 0.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === input) return new DOMRect(0, 2000, 0, 0)
      return new DOMRect(0, 0, 0, this.querySelectorAll('[role=option]').length * 100)
    })
    try {
      fireEvent.change(input, { target: { value: 'veg' } })
      expect(scrollBy).toHaveBeenLastCalledWith({ top: 308, behavior: 'instant' })
      await waitFor(() => expect(searchTags).toHaveBeenCalled())
      await act(async () => resolve([{ id: 'Vegan', svg: null }]))
      expect(scrollBy).toHaveBeenLastCalledWith({ top: 408, behavior: 'instant' })
    } finally {
      vi.restoreAllMocks()
      setViewport(1024)
    }
  })

  it('without the catalog there is none', async () => {
    searchTags.mockResolvedValue([])
    listTags.mockRejectedValue(new Error('offline'))
    render(
      <TooltipProvider>
        <CatalogProvider>
          <Picker />
        </CatalogProvider>
      </TooltipProvider>,
    )
    create(await screen.findByRole('combobox'), 'Vegan')
    expect(screen.getByRole('button', { name: 'Vegan entfernen' })).toBeTruthy()
    expect(screen.queryByText('Neuer Tag „Vegan“.')).toBeNull()
  })
})

describe('tag catalog after an offline sync (#700, AC 5)', () => {
  it('takes the server spelling of a tag created offline and keeps no local duplicate', async () => {
    searchTags.mockResolvedValue([])
    // Before the upload the catalog carries the device's „pasta“ (withQueuedTags); the server knows „Pasta“.
    const { input } = await setup([...local, { id: 'pasta', svg: null }])
    fireEvent.change(input, { target: { value: 'pasta' } })
    expect(optionTexts()).toEqual(['pasta', '„pasta“ mit Symbol …'])

    listTags.mockResolvedValue([...local, { id: 'Pasta', svg: null, recipeCount: 1 }])
    await act(async () => synced.forEach((fn) => fn()))
    await waitFor(() => expect(optionTexts()).toEqual(['Pasta', '„Pasta“ mit Symbol …']))
  })
})
