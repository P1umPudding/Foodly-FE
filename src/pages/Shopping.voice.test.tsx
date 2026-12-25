// „Artikel einsprechen“ on the shopping page (#837), with a simulated speech recognition.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Toaster, TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import type { ShoppingList } from '../api/protocol'
import type { SpeechEngine, SpeechHandlers } from '../native/speech'
import { toSummary } from '../shopping/lists'
import { forgetDoubts } from '../shopping/sendItems'
import { setCoarsePointer, setViewport } from '../test/viewport'
import { Shopping } from './Shopping'

vi.mock('../catalog/CatalogProvider', () => {
  const byId = { 5: { id: 5, name: 'Butter', plural: null, aliases: [], category: 'milchprodukte_eier' } }
  return {
    useCurrentUserId: () => 1,
    useIngredients: () => ({ byId, status: 'ready' }),
    useTags: () => ({ byId: {} }),
    useUser: (id: number) => ({ id, name: 'Kolja' }),
  }
})
const speech = vi.hoisted(() => ({ engine: null as SpeechEngine | null }))
vi.mock('../native/speech', () => ({ speechEngine: () => Promise.resolve(speech.engine) }))

let server: ShoppingList
const start = vi.fn<SpeechEngine['start']>()
const stop = vi.fn()
const cancel = vi.fn()
/** What the running recording reports. */
const report = (tell: (on: SpeechHandlers) => void) => act(() => tell(start.mock.lastCall![0]))

beforeEach(() => {
  localStorage.clear()
  setViewport(390)
  forgetDoubts()
  for (const mock of [start, stop, cancel]) mock.mockReset()
  start.mockReturnValue({ stop, cancel })
  speech.engine = { start }
  server = {
    id: 4,
    name: 'WG',
    groupId: null,
    version: 3,
    createdBy: 1,
    updatedAt: '2026-12-16T18:00:00+00:00',
    items: [],
  }
  vi.spyOn(foodly, 'listGroups').mockResolvedValue([])
  vi.spyOn(foodly.shopping, 'lists').mockImplementation(async () => [toSummary(server)])
  vi.spyOn(foodly.shopping, 'get').mockImplementation(async () => server)
  vi.spyOn(foodly.shopping, 'getLive').mockImplementation(async () => server)
  vi.spyOn(foodly.shopping, 'addItems').mockImplementation(async () => server)
})
afterEach(() => {
  vi.restoreAllMocks()
  setCoarsePointer(false)
})

async function renderPage() {
  const page = render(
    <MemoryRouter useTransitions={false} initialEntries={['/shopping/4']}>
      <TooltipProvider>
        <Routes>
          <Route path="/shopping/:id" element={<Shopping />} />
        </Routes>
        <Toaster />
      </TooltipProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1, name: /WG/ })
  await act(async () => {})
  return page
}
const mic = () => screen.getByRole('button', { name: 'Artikel einsprechen' })
async function record() {
  const page = await renderPage()
  fireEvent.click(mic())
  const dialog = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
  await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
  return { page, dialog, text: dialog.getByRole<HTMLTextAreaElement>('textbox', { name: 'Artikel' }) }
}
const button = (dialog: { getByRole: typeof screen.getByRole }, name: string) => dialog.getByRole('button', { name })
const off = (element: HTMLElement) => element.getAttribute('aria-disabled')

it.each([1200, 390])(
  'records at one tap, shows the items while speaking and sends only on request (%i px)',
  async (w) => {
    setViewport(w)
    setCoarsePointer(w === 390)
    const { dialog, text } = await record()
    const stopButton = button(dialog, 'Stopp')
    expect(document.activeElement).toBe(stopButton)
    report((on) => on.onListening())
    dialog.getByText(/^Foodly hört zu/)
    report((on) => on.onText('Milch'))
    expect(text.value).toBe('Milch')
    expect(text.readOnly).toBe(true)
    report((on) => on.onText('Milch und zwei Butter'))
    dialog.getByText('2 Artikel erkannt')
    // While recording the items still change.
    expect(off(button(dialog, '2 Artikel hinzufügen'))).toBe('true')
    fireEvent.submit(text.form!)

    fireEvent.click(stopButton)
    expect(stop).toHaveBeenCalledTimes(1)
    report((on) => on.onEnd(null))
    dialog.getByText('Aufnahme beendet, 2 Artikel erkannt.')
    expect(document.activeElement).toBe(button(dialog, 'Artikel einsprechen'))
    expect(foodly.shopping.addItems).not.toHaveBeenCalled()

    fireEvent.click(button(dialog, '2 Artikel hinzufügen'))
    await waitFor(() => expect(foodly.shopping.addItems).toHaveBeenCalledTimes(1))
    expect(vi.mocked(foodly.shopping.addItems).mock.calls[0][1]).toEqual([
      { name: 'Milch' },
      { name: 'Butter', ingredientId: 5, amount: 2 },
    ])
  },
)

it('adds a second recording to the text instead of replacing it', async () => {
  const { dialog, text } = await record()
  report((on) => on.onText('500 g Reis'))
  report((on) => on.onEnd(null))
  fireEvent.click(button(dialog, 'Artikel einsprechen'))
  report((on) => on.onText('drei'))
  report((on) => on.onText('drei Eier'))
  expect(text.value).toBe('500 g Reis\ndrei Eier')
  dialog.getByText('2 Artikel erkannt')
})

it.each([
  ['denied', /darf das Mikrofon nicht benutzen\. Erlaube es in den Einstellungen deines Browsers/],
  ['nothing', /^Nichts verstanden/],
  ['network', /nicht erreichbar/],
  ['failed', /funktioniert gerade nicht/],
] as const)('keeps the text and goes on with typing after: %s', async (error, hint) => {
  const { dialog, text } = await record()
  report((on) => on.onText('Brot'))
  report((on) => on.onEnd(null))
  fireEvent.click(button(dialog, 'Artikel einsprechen'))
  report((on) => on.onEnd(error))
  expect(dialog.getAllByRole('status').some((s) => hint.test(s.textContent))).toBe(true)
  expect(text.value).toBe('Brot')
  expect(text.readOnly).toBe(false)
  fireEvent.change(text, { target: { value: 'Brot, Käse' } })
  expect(off(button(dialog, '2 Artikel hinzufügen'))).toBeNull()
})

it('gives the recording up when the dialog closes or the page goes, and has the focus on the microphone again', async () => {
  const { dialog, page } = await record()
  fireEvent.click(button(dialog, 'Fertig'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(cancel).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(document.activeElement).toBe(mic()))

  fireEvent.click(mic())
  await waitFor(() => expect(start).toHaveBeenCalledTimes(2))
  page.unmount()
  expect(cancel).toHaveBeenCalledTimes(2)
})

it('switches to a single item only after the recording', async () => {
  const { dialog } = await record()
  fireEvent.click(button(dialog, 'Einzeln eingeben'))
  dialog.getByRole('textbox', { name: 'Artikel' })
  report((on) => on.onEnd(null))
  fireEvent.click(button(dialog, 'Einzeln eingeben'))
  dialog.getByRole('combobox', { name: 'Name' })
})

it('has the same button in „Mehrere auf einmal“ from the plus, which does not record by itself', async () => {
  await renderPage()
  fireEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Neuer Artikel' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Artikel hinzufügen' }))
  expect(dialog.queryByRole('button', { name: 'Artikel einsprechen' })).toBeNull()
  fireEvent.click(button(dialog, 'Mehrere auf einmal'))
  await act(async () => {})
  expect(start).not.toHaveBeenCalled()
  fireEvent.click(button(dialog, 'Artikel einsprechen'))
  expect(start).toHaveBeenCalledTimes(1)
})

it.each([1200, 390])('has no button without speech recognition (%i px)', async (width) => {
  setViewport(width)
  speech.engine = null
  await renderPage()
  screen.getByRole('button', { name: 'Hinzufügen' })
  expect(screen.queryByRole('button', { name: 'Artikel einsprechen' })).toBeNull()
})

it('is off offline, and above the plus on the phone with room for both under the list', async () => {
  vi.spyOn(foodly.offline, 'isOffline').mockReturnValue(true)
  await renderPage()
  expect(off(mic())).toBe('true')
  fireEvent.click(mic())
  expect(screen.queryByRole('dialog')).toBeNull()
  const plus = screen.getByRole('button', { name: 'Hinzufügen' })
  expect(mic().compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(document.querySelector('.phone\\:pb-24 .phone\\:pb-16')).not.toBeNull()
})
