// Shopping without network (#827): the page over the real API and offline store, against a small fake server. Each
// `start` is a fresh module graph, like reopening the app.
import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearOfflineStore, offlineKeys, offlinePut } from '../api/offline/db'
import { DEFAULT_OFFLINE_SETTINGS, saveOfflineSettings, type OfflineSettings } from '../api/offline/settings'
import type { ShoppingItem, ShoppingList } from '../api/protocol'
import { jsonResponse, seedSession } from '../test/auth'
import { setViewport } from '../test/viewport'

const ME = 1
vi.mock('../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useIngredients: () => ({ byId: {}, status: 'ready' }),
  useTags: () => ({ byId: {} }),
  useUser: () => undefined,
  useRefreshCategories: () => () => {},
}))

const item = (id: number, name: string): ShoppingItem => ({
  id,
  position: id,
  name,
  ingredientId: null,
  category: 'sonstiges',
  amount: null,
  unit: null,
  note: null,
  checked: false,
  checkedBy: null,
  checkedAt: null,
  createdBy: ME,
  createdAt: '2026-12-22T10:00:00+00:00',
  sources: [],
})

let server: Map<number, ShoppingList>
let online: boolean
let sent: string[]
// Held back until released, to look at the page while a tick is on its way.
let gate: Promise<void> | null
let api: typeof import('../api')

const change = (id: number, items: (items: ShoppingItem[]) => ShoppingItem[]) => {
  const list = server.get(id)!
  const next = { ...list, version: list.version + 1, items: items(list.items) }
  server.set(id, next)
  return next
}

const notFound = () => jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'weg' } })
async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!online) throw new TypeError('Failed to fetch')
  const url = String(input).replace(/^.*\/api\/v1/, '')
  const method = init?.method ?? 'GET'
  if (url === '/shopping-lists')
    return jsonResponse(200, {
      data: [...server.values()].map(({ items, ...l }) => ({ ...l, openCount: 0, totalCount: items.length })),
    })
  if (url.startsWith('/recipes/search')) return jsonResponse(200, { data: [], cursor: null })
  const match = /^\/shopping-lists\/(\d+)(?:\/items\/(\d+))?$/.exec(url)
  if (!match) return method === 'GET' ? jsonResponse(200, { data: [], cursor: null }) : other(method, url)
  const list = server.get(Number(match[1]))
  if (method === 'PATCH') {
    const { checked } = JSON.parse(String(init?.body)) as { checked: boolean }
    sent.push(`${match[2]} ${checked}`)
    if (gate) await gate
    if (!list?.items.some((i) => i.id === Number(match[2]))) return notFound()
    return jsonResponse(
      200,
      change(list.id, (all) => all.map((i) => (i.id === Number(match[2]) ? { ...i, checked } : i))),
    )
  }
  if (!list) return notFound()
  const known = (init?.headers as Record<string, string> | undefined)?.['If-None-Match']
  return known === `"${list.version}"` ? new Response(null, { status: 304 }) : jsonResponse(200, list)
}
function other(method: string, url: string) {
  sent.push(`${method} ${url}`)
  return jsonResponse(500, { error: { code: 'INTERNAL', message: 'kaputt' } })
}

const settings = (over: Partial<OfflineSettings> = {}) =>
  saveOfflineSettings({ ...DEFAULT_OFFLINE_SETTINGS, enabled: true, ...over })

async function start(id = 4) {
  cleanup()
  vi.resetModules()
  api = await import('../api')
  const { Shopping } = await import('./Shopping')
  const { OfflineSync } = await import('../components/shell/OfflineSync')
  render(
    <MemoryRouter useTransitions={false} initialEntries={[`/shopping/${id}`]}>
      <TooltipProvider>
        <OfflineSync />
        <Routes>
          <Route path="/shopping/:id" element={<Shopping />} />
        </Routes>
      </TooltipProvider>
    </MemoryRouter>,
  )
}

const network = (on: boolean) =>
  act(async () => {
    online = on
    window.dispatchEvent(new Event(on ? 'online' : 'offline'))
    await Promise.resolve()
  })
const box = (name: string) => screen.findByRole<HTMLInputElement>('checkbox', { name })
const kept = () => offlineKeys('shopping')
const waiting = () => api.foodly.offline.queueState().pending

beforeEach(async () => {
  localStorage.clear()
  await clearOfflineStore()
  seedSession({ userId: ME })
  setViewport(1200)
  online = true
  sent = []
  gate = null
  server = new Map([
    [
      4,
      {
        id: 4,
        name: 'Woche',
        groupId: null,
        version: 3,
        createdBy: ME,
        updatedAt: '',
        items: [item(1, 'Milch'), item(2, 'Brot')],
      },
    ],
    [5, { id: 5, name: 'Baumarkt', groupId: null, version: 1, createdBy: ME, updatedAt: '', items: [] }],
  ])
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(globalThis, 'fetch').mockImplementation(answer)
  settings()
})
afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
  vi.restoreAllMocks()
})

it('keeps a tick made offline over a restart and sends the last state exactly once', async () => {
  await start()
  await box('Milch')
  await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  await network(false)
  screen.getByText(/^Offline kannst du abhaken\./)
  for (const checked of [true, false, true]) {
    fireEvent.click(await box('Milch'))
    await waitFor(() => expect(api.foodly.offline.queuedTicks().get(1)).toBe(checked))
  }
  expect(waiting()).toBe(1)

  await start()
  expect((await box('Milch')).checked).toBe(true)
  expect((await box('Brot')).checked).toBe(false)
  expect(sent).toEqual([])

  await network(true)
  await waitFor(() => expect(waiting()).toBe(0))
  expect(sent).toEqual(['1 true'])
  expect((await box('Milch')).checked).toBe(true)
})

it('disables everything but ticking', async () => {
  await start()
  await box('Milch')
  await network(false)
  for (const name of ['Hinzufügen', 'Neue Liste'])
    expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true')
  const hint = screen.getByRole('button', { name: 'Hinzufügen' }).getAttribute('aria-describedby')
  expect(document.getElementById(hint!)?.textContent).toMatch(/^Offline kannst du abhaken\./)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '„Milch“ bearbeiten' }).disabled).toBe(true)
  expect((await box('Milch')).disabled).toBe(false)
  expect((await box('Milch')).getAttribute('aria-describedby')).toMatch(/^\S+-details$/)
})

it('says that a list never opened here is not available, and loads it once the network is back', async () => {
  await start()
  await box('Milch')
  await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  await network(false)
  await start(5)
  await screen.findByText('Diese Liste ist offline nicht verfügbar')
  await network(true)
  await screen.findByRole('heading', { level: 1, name: 'Baumarkt' })
})

it('offers a list made since the overview was loaded, also without network', async () => {
  await start()
  await box('Milch')
  await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  server.set(6, { ...server.get(5)!, id: 6, name: 'Neu' })
  await act(() => api.foodly.shopping.get(6))
  await network(false)
  expect((await api.foodly.shopping.lists()).map((l) => l.name)).toEqual(['Baumarkt', 'Neu', 'Woche'])
})

it('a polling answer does not cover a waiting tick', async () => {
  let release = () => {}
  gate = new Promise((resolve) => (release = resolve))
  await start()
  fireEvent.click(await box('Milch'))
  await waitFor(() => expect(sent).toEqual(['1 true']))
  // Someone else adds an item while the tick is on its way; coming back to the page asks at once.
  change(4, (all) => [...all, item(3, 'Seife')])
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  await box('Seife')
  expect((await box('Milch')).checked).toBe(true)
  release()
  await waitFor(() => expect(waiting()).toBe(0))
  expect((await box('Milch')).checked).toBe(true)
})

it('drops the tick of an item someone deleted, without a conflict, and shows the list as it is', async () => {
  await start()
  await box('Milch')
  await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  await network(false)
  fireEvent.click(await box('Milch'))
  fireEvent.click(await box('Brot'))
  await waitFor(() => expect(waiting()).toBe(2))
  change(4, (all) => all.filter((i) => i.name !== 'Milch'))
  await network(true)
  await waitFor(() => expect(sent).toEqual(['1 true', '2 true']))
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Milch' })).toBeNull())
  expect((await box('Brot')).checked).toBe(true)
  expect(api.foodly.offline.conflicts()).toEqual([])
})

const connection = (type: string) =>
  Object.defineProperty(navigator, 'connection', { value: { type }, configurable: true })

it('uploads ticks over mobile data, while a recipe change waits for Wi-Fi', async () => {
  connection('cellular')
  try {
    await offlinePut('queue', '1', [{ seq: 1, kind: 'rating', id: 9, rating: 4 }])
    await start()
    fireEvent.click(await box('Milch'))
    await waitFor(() => expect(sent).toEqual(['1 true']))
    await waitFor(() => expect(waiting()).toBe(1))
    expect(sent).toEqual(['1 true'])
  } finally {
    Reflect.deleteProperty(navigator, 'connection')
  }
})

it('„Nur WLAN“ stores an opened list on Wi-Fi only', async () => {
  settings({ shoppingLists: 'wifi' })
  connection('cellular')
  try {
    await start()
    await box('Milch')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(await kept()).toEqual([])
    connection('wifi')
    await start()
    await box('Milch')
    await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  } finally {
    Reflect.deleteProperty(navigator, 'connection')
  }
})

it.each([
  ['offline mode is off', { enabled: false }],
  ['„Einkaufslisten speichern“ is off', { shoppingLists: 'off' as const }],
])('without network, ticking is off and the way to the setting shown when %s', async (_, over) => {
  settings(over)
  await start()
  await box('Milch')
  await network(false)
  const hint = screen.getByText(/^Offline kannst du hier nichts abhaken\./)
  expect(screen.getByRole('link', { name: 'Offline-Einstellungen' }).getAttribute('href')).toBe('/profile')
  expect((await box('Milch')).disabled).toBe(true)
  expect((await box('Milch')).getAttribute('aria-describedby')?.split(' ')).toContain(hint.id)
  expect(await kept()).toEqual([])
})

it('signing out empties the kept lists; „Nur Einkaufslisten löschen“ keeps the waiting recipe changes', async () => {
  await offlinePut('queue', '1', [{ seq: 1, kind: 'rating', id: 9, rating: 4 }])
  await start()
  await box('Milch')
  await waitFor(async () => expect(await kept()).toEqual(['1:4']))
  await act(() => api.foodly.offline.clearLists())
  expect(await kept()).toEqual([])
  expect(waiting()).toBe(1)
  await offlinePut('shopping', '1:4', { userId: 1, list: server.get(4) })
  await act(() => api.foodly.auth.signOut())
  await waitFor(async () => expect(await kept()).toEqual([]))
})

it('data stored before the update survives it', async () => {
  await new Promise((resolve) => (indexedDB.deleteDatabase('foodly-offline').onsuccess = resolve))
  await new Promise<void>((resolve) => {
    const open = indexedDB.open('foodly-offline', 2)
    open.onupgradeneeded = () => {
      for (const name of ['recipes', 'images', 'meta', 'queue']) open.result.createObjectStore(name)
    }
    open.onsuccess = () => {
      const tx = open.result.transaction(['recipes', 'queue'], 'readwrite')
      tx.objectStore('recipes').put({ userId: 1 }, '1:9')
      tx.objectStore('queue').put([{ seq: 1, kind: 'rating', id: 9, rating: 4 }], '1')
      tx.oncomplete = () => {
        open.result.close()
        resolve()
      }
    }
  })
  expect(await offlineKeys('queue')).toEqual(['1'])
  expect(await offlineKeys('recipes')).toEqual(['1:9'])
  expect(await kept()).toEqual([])
})
