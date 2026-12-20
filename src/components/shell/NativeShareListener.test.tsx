// #645 in the Android app: a shared text goes the web app's way (/share), a shared photo into „Rezept aus Foto“, which
// recognises it at once — at the cold start and while the app runs (the adapter is mocked; its own test covers both).
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { toast } from '@postxl/ui-components'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from '../../api'
import { RecipeFromPhoto } from '../../pages/RecipeFromPhoto'
import { setLeaveGuard } from '../../editor/leaveGuard'
import type { SharedItem } from '../../native/shareTarget'
import { NativeShareListener } from './NativeShareListener'

const m = vi.hoisted(() => ({ handler: null as ((item: SharedItem) => void) | null }))
vi.mock('../../native/shareTarget', () => ({
  onShare: (handler: (item: SharedItem) => void) => {
    m.handler = handler
    return () => {}
  },
}))
vi.mock('../../catalog/CatalogProvider', () => ({ useIngredients: () => ({ byId: {}, status: 'ready' }) }))

function Probe() {
  const { pathname, search } = useLocation()
  return <p data-testid="location">{pathname + search}</p>
}

function renderApp() {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/recipes']}>
      <NativeShareListener />
      <Routes>
        <Route path="/recipes/new/photo" element={<RecipeFromPhoto />} />
        <Route path="*" element={<Probe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const share = (item: SharedItem) => act(() => m.handler!(item))

beforeEach(() => {
  m.handler = null
  URL.createObjectURL = vi.fn(() => 'blob:photo')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => vi.restoreAllMocks())

it('sends a shared text to /share', () => {
  renderApp()
  share({ kind: 'text', text: 'Schau mal https://example.org/r' })
  expect(screen.getByTestId('location').textContent).toBe(
    `/share?${new URLSearchParams({ text: 'Schau mal https://example.org/r' }).toString()}`,
  )
})

it('opens „Rezept aus Foto“ with a shared photo and recognises it, also a second one on the same page', async () => {
  const recognize = vi
    .spyOn(foodly, 'recognizeRecipe')
    .mockResolvedValueOnce({ name: 'Linsensuppe', ingredients: [], steps: [] })
    .mockResolvedValueOnce({ name: 'Kürbissuppe', ingredients: [], steps: [] })
  renderApp()
  const first = new Blob(['a'], { type: 'image/jpeg' })
  share({ kind: 'image', photo: first })

  await waitFor(() => expect(recognize).toHaveBeenCalledTimes(1))
  expect(recognize).toHaveBeenCalledWith(first)
  expect(await screen.findByRole('img', { name: 'Rezeptfoto' })).toBeTruthy()

  const second = new Blob(['b'], { type: 'image/jpeg' })
  share({ kind: 'image', photo: second })
  await waitFor(() => expect(recognize).toHaveBeenCalledTimes(2))
  expect(recognize).toHaveBeenLastCalledWith(second)
  // The second photo's result, not the first one's fields.
  await waitFor(() => expect((screen.getByLabelText('Titel') as HTMLInputElement).value).toBe('Kürbissuppe'))
})

it('drops a result that arrives after a newer photo was shared', async () => {
  let finishFirst!: (r: { name: string; ingredients: string[]; steps: string[] }) => void
  vi.spyOn(foodly, 'recognizeRecipe')
    .mockReturnValueOnce(new Promise((r) => (finishFirst = r)))
    .mockResolvedValueOnce({ name: 'Kürbissuppe', ingredients: [], steps: [] })
  renderApp()
  share({ kind: 'image', photo: new Blob(['a'], { type: 'image/jpeg' }) })
  await screen.findByRole('img', { name: 'Rezeptfoto' })
  share({ kind: 'image', photo: new Blob(['b'], { type: 'image/jpeg' }) })
  await waitFor(() => expect((screen.getByLabelText('Titel') as HTMLInputElement).value).toBe('Kürbissuppe'))
  await act(async () => finishFirst({ name: 'Linsensuppe', ingredients: [], steps: [] }))
  expect((screen.getByLabelText('Titel') as HTMLInputElement).value).toBe('Kürbissuppe')
})

it('says so when the photo could not be taken over', () => {
  const error = vi.spyOn(toast, 'error')
  renderApp()
  share({ kind: 'error', reason: 'too-large' })
  expect(error).toHaveBeenCalledWith('Das Foto ist zu groß (höchstens 20 MB).')
  expect(screen.getByTestId('location').textContent).toBe('/recipes')
})

it('asks the leave guard first (a draft at risk)', () => {
  let held: (() => void) | null = null
  const release = setLeaveGuard((proceed) => {
    held = proceed
  })
  renderApp()
  share({ kind: 'text', text: 'https://example.org/r' })
  expect(screen.getByTestId('location').textContent).toBe('/recipes')
  act(() => held!())
  expect(screen.getByTestId('location').textContent).toMatch(/^\/share\?/)
  release()
})
