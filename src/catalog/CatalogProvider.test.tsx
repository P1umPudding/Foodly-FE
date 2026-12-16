import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import {
  CatalogProvider,
  useCategories,
  useIngredients,
  useTags,
  useIngredient,
  useMe,
  useRefreshCategories,
  useUser,
  useUserLookup,
  useUsers,
} from './CatalogProvider'

vi.mock('../api', () => ({
  foodly: {
    listTags: () => tags(),
    getUsers: (ids: number[]) => getUsers(ids),
    me: () => me(),
    listIngredients: () => ingredients(),
    listCategories: () => categories(),
    offline: { onSynced: () => () => {} },
  },
}))

let tags: () => Promise<unknown[]> = () => Promise.resolve([])
let ingredients: () => Promise<unknown[]> = () => Promise.resolve([{ id: 5, name: 'Zwiebel' }])
// Swapped per test: categories must not hold back the rest of the catalog.
let categories: () => Promise<unknown[]> = () => Promise.resolve([])
const kolja = { id: 1, name: 'Kolja', profilePicture: null }
let me: () => Promise<unknown> = () => Promise.resolve(kolja)
const knownUsers = [
  { id: 2, name: 'Mara', profilePicture: null },
  { id: 3, name: 'Jonas', profilePicture: null },
]
const getUsers = vi.fn((ids: number[]) => Promise.resolve(knownUsers.filter((u) => ids.includes(u.id))))
afterEach(() => {
  getUsers.mockClear()
  getUsers.mockImplementation((ids) => Promise.resolve(knownUsers.filter((u) => ids.includes(u.id))))
  categories = () => Promise.resolve([])
  me = () => Promise.resolve(kolja)
  tags = () => Promise.resolve([])
  ingredients = () => Promise.resolve([{ id: 5, name: 'Zwiebel' }])
})

function Probe() {
  return <span>ing:{useIngredient(5)?.name ?? '-'}</span>
}

it('loads ingredients into the catalog', async () => {
  render(
    <CatalogProvider>
      <Probe />
    </CatalogProvider>,
  )
  await waitFor(() => screen.getByText('ing:Zwiebel'))
})

function MeProbe() {
  const me = useMe()
  const cats = useCategories()
  return (
    <span>
      me:{me?.name ?? '-'} cats:{cats.status}:{cats.list.length}
    </span>
  )
}

it('exposes the current user', async () => {
  render(
    <CatalogProvider>
      <MeProbe />
    </CatalogProvider>,
  )
  await waitFor(() => screen.getByText(/me:Kolja/))
})

it('renders before the categories have loaded, then fills them in', async () => {
  let resolve: (rows: unknown[]) => void = () => {}
  categories = () => new Promise((r) => (resolve = r))
  render(
    <CatalogProvider>
      <MeProbe />
    </CatalogProvider>,
  )
  await waitFor(() => screen.getByText(/cats:loading:0/))
  resolve([{ id: 1, user: 1, name: 'Favoriten', recipes: [], order: 0, color: '', colorLight: null, colorDark: null }])
  await waitFor(() => screen.getByText(/cats:ready:1/))
})

it('still renders when the categories fail', async () => {
  categories = () => Promise.reject(new Error('boom'))
  render(
    <CatalogProvider>
      <MeProbe />
    </CatalogProvider>,
  )
  await waitFor(() => screen.getByText(/cats:error:0/))
})

function category(id: number, recipes: number[] = []) {
  return { id, user: 1, name: `Kategorie ${id}`, recipes, order: id, color: '', colorLight: null, colorDark: null }
}

// A queue of pending listCategories calls, settled by the test in any order.
function deferredCategories() {
  const calls: { resolve: (rows: unknown[]) => void; reject: (e: Error) => void }[] = []
  categories = () => new Promise((resolve, reject) => calls.push({ resolve, reject }))
  return calls
}

function CategoriesProbe() {
  const cats = useCategories()
  const refresh = useRefreshCategories()
  return (
    <>
      <span>
        cats:{cats.status}:{cats.list.map((c) => `${c.id}/${c.recipes.length}`).join(',')}
      </span>
      <button onClick={refresh}>refresh</button>
      <button onClick={cats.retry}>retry</button>
    </>
  )
}

// The probe only mounts once tags, me and ingredients have settled, which can lag behind the categories call.
async function renderCategories() {
  render(
    <CatalogProvider>
      <CategoriesProbe />
    </CatalogProvider>,
  )
  await screen.findByText('refresh')
}

it('refreshes the categories in the background, keeping the old list meanwhile', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))
  calls[0].resolve([category(1, [5])])
  await screen.findByText('cats:ready:1/1')

  fireEvent.click(screen.getByText('refresh'))
  expect(calls).toHaveLength(2)
  screen.getByText('cats:ready:1/1')
  calls[1].resolve([category(1, [])])
  await screen.findByText('cats:ready:1/0')
})

it('keeps only the latest refresh when responses arrive out of order', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))
  calls[0].resolve([category(1, [5])])
  await screen.findByText('cats:ready:1/1')

  fireEvent.click(screen.getByText('refresh'))
  fireEvent.click(screen.getByText('refresh'))
  calls[2].resolve([category(1, [5, 6, 7])])
  await screen.findByText('cats:ready:1/3')
  await act(async () => calls[1].resolve([category(1, [5, 6])]))
  screen.getByText('cats:ready:1/3')
})

it('keeps the loaded categories when a refresh fails', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))
  calls[0].resolve([category(1, [5])])
  await screen.findByText('cats:ready:1/1')

  fireEvent.click(screen.getByText('refresh'))
  await act(async () => calls[1].reject(new Error('offline')))
  screen.getByText('cats:ready:1/1')
})

it('retries failed categories from loading', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))
  calls[0].reject(new Error('boom'))
  await screen.findByText('cats:error:')

  fireEvent.click(screen.getByText('retry'))
  await screen.findByText('cats:loading:')
  calls[1].resolve([category(2)])
  await screen.findByText('cats:ready:2/0')
})

it('shows an error with a retry instead of the app when /users/me fails', async () => {
  let fail = true
  const calls = vi.fn()
  me = () => {
    calls()
    return fail ? Promise.reject(new Error('Serverfehler')) : Promise.resolve(kolja)
  }
  render(
    <CatalogProvider>
      <MeProbe />
    </CatalogProvider>,
  )
  await screen.findByText('Profil konnte nicht geladen werden')
  screen.getByText('Serverfehler')
  expect(screen.queryByText(/me:/)).toBeNull()

  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  await screen.findByText(/me:Kolja/)
  expect(calls).toHaveBeenCalledTimes(2)
  expect(screen.queryByText('Profil konnte nicht geladen werden')).toBeNull()
})

describe('retrying the tag and ingredient catalogs', () => {
  let mounts = 0
  function CatalogProbe() {
    const t = useTags()
    const i = useIngredients()
    useEffect(() => {
      mounts++
    }, [])
    return (
      <>
        <span>
          tags:{t.status}:{Object.keys(t.byId).join(',')} ing:{i.status}
        </span>
        <button onClick={t.retry}>tags</button>
        <button onClick={i.retry}>ingredients</button>
      </>
    )
  }
  beforeEach(() => {
    mounts = 0
  })

  it('reloads only the failed tags, keeping the app mounted', async () => {
    let answer: (value: unknown[]) => void = () => {}
    const tagCalls = vi.fn()
    const ingredientCalls = vi.fn()
    tags = () => {
      tagCalls()
      return tagCalls.mock.calls.length === 1
        ? Promise.reject(new Error('HTTP 503'))
        : new Promise((resolve) => (answer = resolve))
    }
    ingredients = () => {
      ingredientCalls()
      return Promise.resolve([{ id: 5, name: 'Zwiebel' }])
    }
    render(
      <CatalogProvider>
        <CatalogProbe />
      </CatalogProvider>,
    )
    await screen.findByText(/tags:error: ing:ready/)

    fireEvent.click(screen.getByRole('button', { name: 'tags' }))
    await screen.findByText(/tags:loading:/)
    await act(async () => answer([{ id: 'Vegan', svg: null }]))
    await screen.findByText(/tags:ready:Vegan/)
    expect(mounts).toBe(1)
    expect(tagCalls).toHaveBeenCalledTimes(2)
    expect(ingredientCalls).toHaveBeenCalledTimes(1)
  })

  it('reloads only the failed ingredients', async () => {
    let fail = true
    const tagCalls = vi.fn(() => Promise.resolve([]))
    tags = tagCalls
    ingredients = () => (fail ? Promise.reject(new Error('HTTP 500')) : Promise.resolve([{ id: 5, name: 'Zwiebel' }]))
    render(
      <CatalogProvider>
        <CatalogProbe />
      </CatalogProvider>,
    )
    await screen.findByText(/ing:error/)
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'ingredients' }))
    await screen.findByText(/ing:ready/)
    expect(mounts).toBe(1)
    expect(tagCalls).toHaveBeenCalledTimes(1)
  })

  it('still waits for the current user after a catalog retry', async () => {
    tags = () => Promise.reject(new Error('HTTP 503'))
    let meFails = true
    let answerMe: (value: unknown) => void = () => {}
    me = () => (meFails ? Promise.reject(new Error('down')) : new Promise((resolve) => (answerMe = resolve)))
    render(
      <CatalogProvider>
        <CatalogProbe />
      </CatalogProvider>,
    )
    await screen.findByText('Profil konnte nicht geladen werden')
    meFails = false
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    await waitFor(() => expect(screen.queryByText('Profil konnte nicht geladen werden')).toBeNull())
    expect(screen.queryByText(/tags:/)).toBeNull()
    await act(async () => answerMe(kolja))
    await screen.findByText(/tags:error/)
  })
})

it('keeps a successful first load when a refresh started meanwhile fails', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))

  fireEvent.click(screen.getByText('refresh'))
  await act(async () => calls[0].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/1')
  await act(async () => calls[1].reject(new Error('offline')))
  screen.getByText('cats:ready:1/1')
})

it('waits for the first load when a refresh started meanwhile fails first', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))

  fireEvent.click(screen.getByText('refresh'))
  await act(async () => calls[1].reject(new Error('offline')))
  screen.getByText('cats:loading:')
  await act(async () => calls[0].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/1')
})

it('reports the error once every call in flight has failed', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))

  fireEvent.click(screen.getByText('refresh'))
  await act(async () => calls[1].reject(new Error('offline')))
  await act(async () => calls[0].reject(new Error('boom')))
  screen.getByText('cats:error:')
})

it('keeps categories a refresh loaded when a later retry fails', async () => {
  const calls = deferredCategories()
  await renderCategories()
  await waitFor(() => expect(calls).toHaveLength(1))
  await act(async () => calls[0].reject(new Error('boom')))
  screen.getByText('cats:error:')

  fireEvent.click(screen.getByText('refresh'))
  fireEvent.click(screen.getByText('retry'))
  await act(async () => calls[1].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/1')
  await act(async () => calls[2].reject(new Error('offline')))
  screen.getByText('cats:ready:1/1')
})

it('only lets the remounted load land in StrictMode', async () => {
  const calls = deferredCategories()
  render(
    <StrictMode>
      <CatalogProvider>
        <CategoriesProbe />
      </CatalogProvider>
    </StrictMode>,
  )
  await waitFor(() => expect(calls).toHaveLength(2))

  await act(async () => calls[1].resolve([category(1, [5])]))
  screen.getByText('cats:ready:1/1')
  await act(async () => calls[0].resolve([category(1, [])]))
  screen.getByText('cats:ready:1/1')
})

describe('users on demand', () => {
  function UserProbe({ id }: { id: number }) {
    return (
      <span>
        user{id}:{useUser(id)?.name ?? '-'}
      </span>
    )
  }

  // Keyed by position: rerendering with an id appended mounts a fresh probe, whose effect asks again.
  function renderProbes(ids: number[]) {
    const tree = (list: number[]) => (
      <StrictMode>
        <CatalogProvider>
          {list.map((id, index) => (
            <UserProbe key={index} id={id} />
          ))}
        </CatalogProvider>
      </StrictMode>
    )
    const view = render(tree(ids))
    return { ...view, rerenderWith: (list: number[]) => view.rerender(tree(list)) }
  }

  it('fetches the ids of one render in one request, and not again on a rerender', async () => {
    const view = renderProbes([2, 3])
    await waitFor(() => screen.getByText('user2:Mara'))
    screen.getByText('user3:Jonas')
    view.rerenderWith([2, 3, 2])
    await act(async () => {})
    expect(getUsers).toHaveBeenCalledTimes(1)
    expect(getUsers).toHaveBeenCalledWith([2, 3])
  })

  it('asks for an unknown id only once', async () => {
    const view = renderProbes([9])
    await waitFor(() => expect(getUsers).toHaveBeenCalledTimes(1))
    await act(async () => {})
    view.rerenderWith([9, 9])
    await act(async () => {})
    expect(screen.getAllByText('user9:-')).toHaveLength(2)
    expect(getUsers).toHaveBeenCalledTimes(1)
  })

  it('knows the current user without a request', async () => {
    renderProbes([1])
    await waitFor(() => screen.getByText('user1:Kolja'))
    await act(async () => {})
    expect(getUsers).not.toHaveBeenCalled()
  })

  it('shows no name after a failed request and does not retry', async () => {
    getUsers.mockImplementation(() => Promise.reject(new Error('boom')))
    const view = renderProbes([2])
    await waitFor(() => expect(getUsers).toHaveBeenCalledTimes(1))
    await act(async () => {})
    view.rerenderWith([2, 2])
    await act(async () => {})
    expect(screen.getAllByText('user2:-')).toHaveLength(2)
    expect(getUsers).toHaveBeenCalledTimes(1)
  })

  function LookupProbe({ id }: { id: number }) {
    const { user, unknown } = useUserLookup(id)
    return (
      <span>
        lookup{id}:{user?.name ?? '-'}:{unknown ? 'unknown' : 'pending-or-known'}
      </span>
    )
  }

  function renderLookups(ids: number[]) {
    return render(
      <StrictMode>
        <CatalogProvider>
          {ids.map((id) => (
            <LookupProbe key={id} id={id} />
          ))}
        </CatalogProvider>
      </StrictMode>,
    )
  }

  it('useUserLookup: a found user is not unknown; an id missing from the answer is', async () => {
    // Held open, so the state before the answer can be seen.
    let answer = (_users: typeof knownUsers) => {}
    getUsers.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    renderLookups([2, 9])
    await screen.findByText('lookup2:-:pending-or-known')
    screen.getByText('lookup9:-:pending-or-known')
    await act(async () => answer(knownUsers.filter((u) => u.id === 2)))
    await waitFor(() => screen.getByText('lookup9:-:unknown'))
    screen.getByText('lookup2:Mara:pending-or-known')
  })

  it('useUserLookup: every id of a failed request is unknown', async () => {
    getUsers.mockImplementation(() => Promise.reject(new Error('boom')))
    renderLookups([2, 3])
    await waitFor(() => screen.getByText('lookup2:-:unknown'))
    screen.getByText('lookup3:-:unknown')
    expect(getUsers).toHaveBeenCalledTimes(1)
  })

  it('useUserLookup: the current user is known right away', async () => {
    renderLookups([1])
    await waitFor(() => screen.getByText('lookup1:Kolja:pending-or-known'))
    await act(async () => {})
    expect(getUsers).not.toHaveBeenCalled()
  })

  function UsersProbe({ ids }: { ids: number[] }) {
    return (
      <span>
        users:
        {useUsers(ids)
          .map((u) => u.name)
          .join(',') || '-'}
      </span>
    )
  }

  it('useUsers returns the known users in id order, in one request, not again for an equal new array', async () => {
    const tree = (ids: number[]) => (
      <StrictMode>
        <CatalogProvider>
          <UsersProbe ids={ids} />
        </CatalogProvider>
      </StrictMode>
    )
    const view = render(tree([3, 9, 2]))
    await waitFor(() => screen.getByText('users:Jonas,Mara'))
    view.rerender(tree([3, 9, 2]))
    await act(async () => {})
    expect(getUsers).toHaveBeenCalledTimes(1)
    expect(getUsers).toHaveBeenCalledWith([3, 9, 2])
  })
})

describe('free tags (#568)', () => {
  function FreeTagProbe() {
    const t = useTags()
    return (
      <>
        <span>list:{t.list.map((tag) => tag.id).join(',')}</span>
        <span>local:{String(t.hasLocal(['Meal Prep']))}</span>
        <span>known:{t.byId['Meal Prep'] ? 'yes' : 'no'}</span>
        <button onClick={() => t.add('Meal Prep')}>add</button>
        <button onClick={() => t.add('VEGAN')}>add existing</button>
        <button onClick={t.refresh}>refresh</button>
      </>
    )
  }

  it('knows a created tag at once, after the server order, until the server lists it in any spelling', async () => {
    let server = [
      { id: 'Vegan', svg: 'vegan' },
      { id: 'Suppe', svg: null },
    ]
    tags = () => Promise.resolve(server)
    render(
      <CatalogProvider>
        <FreeTagProbe />
      </CatalogProvider>,
    )
    await screen.findByText('list:Vegan,Suppe')

    fireEvent.click(screen.getByRole('button', { name: 'add existing' }))
    fireEvent.click(screen.getByRole('button', { name: 'add' }))
    expect(screen.getByText('list:Vegan,Suppe,Meal Prep')).toBeTruthy()
    expect(screen.getByText('known:yes')).toBeTruthy()
    expect(screen.getByText('local:true')).toBeTruthy()

    server = [{ id: 'meal prep', svg: null }, ...server]
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }))
    await screen.findByText('list:meal prep,Vegan,Suppe')
    expect(screen.getByText('local:false')).toBeTruthy()
    // The refresh happens in the background: no loader, nothing unmounted.
    expect(screen.queryByText('Tags werden geladen …')).toBeNull()
  })

  it('keeps the loaded tags when a refresh fails, and the newest refresh wins', async () => {
    const answers: Array<(list: unknown[]) => void> = []
    let first = true
    tags = () => {
      if (first) {
        first = false
        return Promise.resolve([{ id: 'Alt', svg: null }])
      }
      return new Promise((resolve) => answers.push(resolve))
    }
    render(
      <CatalogProvider>
        <FreeTagProbe />
      </CatalogProvider>,
    )
    await screen.findByText('list:Alt')

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }))
    await act(async () => answers[1]([{ id: 'Neu', svg: null }]))
    await act(async () => answers[0]([{ id: 'Veraltet', svg: null }]))
    expect(screen.getByText('list:Neu')).toBeTruthy()

    tags = () => Promise.reject(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }))
    await act(async () => {})
    expect(screen.getByText('list:Neu')).toBeTruthy()
  })
})
