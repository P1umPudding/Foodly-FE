// #647 in the real app (mock mode): „Neues Rezept“ → „Aus Datei“ and Profil → Daten → „Rezepte importieren“.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { strToU8, zipSync } from 'fflate'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { lazyPageLoaded } from '../test/lazyRoutes'
import { setViewport } from '../test/viewport'
import { fieldText } from '../test/tagField'

// Mock mode is decided when src/api loads, so the app is imported fresh with VITE_MOCK=1.
let App: typeof import('../App').default
let ThemeProvider: typeof import('../theme/ThemeProvider').ThemeProvider
let api: typeof import('../api')

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../api')
  ;({ default: App } = await import('../App'))
  ;({ ThemeProvider } = await import('../theme/ThemeProvider'))
  await api.bootstrap()
  localStorage.clear()
  sessionStorage.clear()
  setViewport(1200)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  setViewport(1024)
})

const SLOW = { timeout: 30_000 }
const WAIT = { timeout: 5000 }

const Path = () => <output data-testid="path">{useLocation().pathname}</output>

async function open(path: string) {
  render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false} initialEntries={[path]}>
        <App />
        <Path />
      </MemoryRouter>
    </ThemeProvider>,
  )
  await lazyPageLoaded()
}
async function choose(file: File) {
  const dialog = within(await screen.findByRole('dialog', { name: 'Rezepte importieren' }, WAIT))
  fireEvent.change(dialog.getByLabelText('Datei auswählen'), { target: { files: [file] } })
}
const schema = (name: string, more: object = {}) => ({ '@type': 'Recipe', name, ...more })
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1])

it('a single recipe lands as a draft; its images go up at Anlegen, not before', SLOW, async () => {
  const upload = vi.spyOn(api.foodly, 'uploadImage')
  const create = vi.spyOn(api.foodly, 'createRecipe')
  await open('/recipes')
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Neues Rezept' }, WAIT), { key: 'Enter' })
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Aus Datei' }))
  const zip = zipSync({
    'recipes.json': strToU8(JSON.stringify(schema('Dateisuppe', { image: ['images/a.jpg', 'images/b.jpg'] }))),
    'images/a.jpg': JPEG,
    'images/b.jpg': JPEG,
  })
  await choose(new File([zip as Uint8Array<ArrayBuffer>], 'suppe.zip'))

  await waitFor(() => expect(fieldText(screen.getByLabelText('Titel'))).toBe('Dateisuppe'), WAIT)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('2 Bilder werden beim Anlegen hochgeladen.')).toBeTruthy()
  expect(upload).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()

  // A lost connection keeps the draft for a second try.
  upload.mockRejectedValueOnce(new Error('Keine Verbindung'))
  const anlegen = () => screen.getByRole('button', { name: 'Anlegen' })
  fireEvent.click(anlegen())
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(anlegen().getAttribute('aria-disabled')).not.toBe('true'))
  expect(create).not.toHaveBeenCalled()
  fireEvent.click(anlegen())
  await waitFor(() => expect(create).toHaveBeenCalled(), WAIT)
  expect(upload).toHaveBeenCalledTimes(3)
  const body = create.mock.calls[0][0]
  expect(body.mainImage).not.toBeNull()
  expect(body.images).toHaveLength(1)
})

it('several from the profile are created and end in the recipe list', SLOW, async () => {
  await open('/profile')
  fireEvent.click(await screen.findByRole('button', { name: 'Rezepte importieren' }, WAIT))
  await choose(new File([JSON.stringify([schema('Datei Eins'), schema('Datei Zwei')])], 'r.json'))
  fireEvent.click(await screen.findByRole('button', { name: 'Alle importieren' }, WAIT))

  await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/recipes'), WAIT)
  expect(screen.queryByRole('dialog')).toBeNull()
  const names = (await api.foodly.listRecipesForExport()).map((r) => r.name)
  expect(names).toEqual(expect.arrayContaining(['Datei Eins', 'Datei Zwei']))
})

it('cancelling goes back to where it was opened', SLOW, async () => {
  await open('/profile')
  fireEvent.click(await screen.findByRole('button', { name: 'Rezepte importieren' }, WAIT))
  const dialog = within(await screen.findByRole('dialog', { name: 'Rezepte importieren' }, WAIT))
  fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
  expect(await screen.findByRole('region', { name: 'Daten' }, WAIT)).toBeTruthy()
})
