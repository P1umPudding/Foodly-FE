// #636: the categories reload when the app comes back, goes online, finishes an offline sync, or a list shows a recipe
// they don't know.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CatalogProvider, UNKNOWN_RECIPE_REFRESH_MS, useCategories, useCategoryWriter } from './CatalogProvider'
import { useNoteListedRecipes } from './listedRecipes'

const h = vi.hoisted(() => ({
  synced: new Set<() => void>(),
  resumed: new Set<() => void>(),
  calls: [] as { resolve: (rows: unknown[]) => void; reject: (e: Error) => void }[],
}))

vi.mock('../api', () => ({
  foodly: {
    listTags: () => Promise.resolve([]),
    getUsers: () => Promise.resolve([]),
    me: () => Promise.resolve({ id: 1, name: 'Kolja', profilePicture: null }),
    listIngredients: () => Promise.resolve([]),
    listCategories: () => new Promise((resolve, reject) => h.calls.push({ resolve, reject })),
    offline: {
      onSynced: (fn: () => void) => {
        h.synced.add(fn)
        return () => h.synced.delete(fn)
      },
    },
  },
}))
vi.mock('../native/appState', () => ({
  onAppResume: (fn: () => void) => {
    h.resumed.add(fn)
    return () => h.resumed.delete(fn)
  },
}))

let now = 1_000_000
beforeEach(() => {
  h.calls.length = 0
  h.synced.clear()
  h.resumed.clear()
  now = 1_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => {
  vi.restoreAllMocks()
  setVisibility('visible')
})

function category(id: number, recipes: number[]) {
  return { id, user: 1, name: `Cat ${id}`, recipes, order: id, color: '#000000', colorLight: null, colorDark: null }
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

const writer: { current: ReturnType<typeof useCategoryWriter> | null } = { current: null }

function Probe() {
  writer.current = useCategoryWriter()
  const cats = useCategories()
  const note = useNoteListedRecipes()
  return (
    <>
      <span>
        cats:{cats.status}:{cats.list.map((c) => `${c.id}/${c.recipes.join('+')}`).join(',')}
      </span>
      <button onClick={() => note([5, 6])}>list 5 6</button>
      <button onClick={() => note([5])}>list 5</button>
      <button onClick={() => note([7])}>list 7</button>
      <button onClick={() => note([-3])}>list temp</button>
      <button onClick={cats.retry}>retry</button>
    </>
  )
}

// Rendered and the first load answered with one category holding recipe 5.
async function ready() {
  render(
    <CatalogProvider>
      <Probe />
    </CatalogProvider>,
  )
  await screen.findByText('retry')
  await waitFor(() => expect(h.calls).toHaveLength(1))
  await act(async () => h.calls[0].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/5')
}

const fire = {
  visible: () => {
    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
  },
  online: () => window.dispatchEvent(new Event('online')),
  synced: () => h.synced.forEach((fn) => fn()),
  resumed: () => h.resumed.forEach((fn) => fn()),
}

it.each(Object.keys(fire) as (keyof typeof fire)[])(
  'reloads once in the background on %s, keeping the old list until the answer',
  async (trigger) => {
    await ready()
    await act(async () => fire[trigger]())
    expect(h.calls).toHaveLength(2)
    screen.getByText('cats:ready:1/5')
    await act(async () => h.calls[1].resolve([category(1, [5, 6])]))
    screen.getByText('cats:ready:1/5+6')
  },
)

it('keeps the old list when such a reload fails', async () => {
  await ready()
  await act(async () => fire.online())
  await act(async () => h.calls[1].reject(new Error('offline')))
  screen.getByText('cats:ready:1/5')
})

it('does not reload when the page turns hidden', async () => {
  await ready()
  setVisibility('hidden')
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect(h.calls).toHaveLength(1)
})

it('makes one reload of a resume that also turns the page visible', async () => {
  await ready()
  await act(async () => {
    fire.resumed()
    fire.visible()
  })
  expect(h.calls).toHaveLength(2)
})

it('reloads again for a trigger long after a reload that is still running', async () => {
  await ready()
  await act(async () => fire.online())
  now += 10_000
  await act(async () => fire.visible())
  expect(h.calls).toHaveLength(3)
})

it('triggers nothing while the first load runs', async () => {
  render(
    <CatalogProvider>
      <Probe />
    </CatalogProvider>,
  )
  await screen.findByText('retry')
  await act(async () => {
    fire.visible()
    fire.online()
    fire.synced()
    fire.resumed()
  })
  fireEvent.click(screen.getByText('list 5 6'))
  expect(h.calls).toHaveLength(1)
})

it('tries again on online after a failed first load', async () => {
  render(
    <CatalogProvider>
      <Probe />
    </CatalogProvider>,
  )
  await screen.findByText('retry')
  await waitFor(() => expect(h.calls).toHaveLength(1))
  await act(async () => h.calls[0].reject(new Error('offline')))
  screen.getByText('cats:error:')
  await act(async () => fire.online())
  expect(h.calls).toHaveLength(2)
  await act(async () => h.calls[1].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/5')
})

it('stops listening after unmount', async () => {
  await ready()
  const removeDoc = vi.spyOn(document, 'removeEventListener')
  const removeWin = vi.spyOn(window, 'removeEventListener')
  cleanup()
  expect(h.synced.size).toBe(0)
  expect(h.resumed.size).toBe(0)
  expect(removeDoc).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  expect(removeWin).toHaveBeenCalledWith('online', expect.any(Function))
})

describe('a list with recipes the categories do not know', () => {
  it('reloads once for a list holding one, not for one holding only known recipes', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(2)
    screen.getByText('cats:ready:1/5')
    await act(async () => h.calls[1].resolve([category(1, [5, 6])]))
    screen.getByText('cats:ready:1/5+6')

    now += UNKNOWN_RECIPE_REFRESH_MS
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(2)
  })

  it('reloads at most once per 30 s, and then for the recipe the throttle held back', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5 6'))
    await act(async () => h.calls[1].resolve([category(1, [5])]))

    now += UNKNOWN_RECIPE_REFRESH_MS - 1
    fireEvent.click(screen.getByText('list 7'))
    expect(h.calls).toHaveLength(2)

    now += 1
    fireEvent.click(screen.getByText('list 7'))
    expect(h.calls).toHaveLength(3)
  })

  it('does not reload again for a recipe that is in no category after the reload it caused', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5 6'))
    await act(async () => h.calls[1].resolve([category(1, [5])]))
    now += UNKNOWN_RECIPE_REFRESH_MS
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(2)
  })

  it('asks again for a recipe whose reload failed', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5 6'))
    await act(async () => h.calls[1].reject(new Error('offline')))
    screen.getByText('cats:ready:1/5')
    now += UNKNOWN_RECIPE_REFRESH_MS
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(3)
  })

  it('does not reload for a list of recipes that are all in a category', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5'))
    expect(h.calls).toHaveLength(1)
  })

  it('asks again when its reload lost to a local patch whose own reload failed', async () => {
    await ready()
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(2)
    // A local write lands meanwhile: it outranks the running load and starts it again.
    await act(async () => {
      writer.current!.patch((list) => list)
    })
    expect(h.calls).toHaveLength(3)
    await act(async () => h.calls[1].resolve([category(1, [5, 6])]))
    await act(async () => h.calls[2].reject(new Error('offline')))
    screen.getByText('cats:ready:1/5')

    now += UNKNOWN_RECIPE_REFRESH_MS
    fireEvent.click(screen.getByText('list 5 6'))
    expect(h.calls).toHaveLength(4)
  })

  it('ignores temp ids of recipes created offline', async () => {
    await ready()
    fireEvent.click(screen.getByText('list temp'))
    expect(h.calls).toHaveLength(1)
  })
})
