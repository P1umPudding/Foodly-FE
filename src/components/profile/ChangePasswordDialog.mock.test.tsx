// „Passwort ändern“ (#579, #685) in mock mode: the row in the edit dialog, the dialog's checks and the mock's 403 for „falsch“.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))
// The fresh import would bring its own ThemeProvider context, so the segment is left out here.
vi.mock('../ThemeMenu', () => ({ ThemeSegment: () => null }))
const toast = vi.hoisted(() => ({ success: vi.fn() }))
vi.mock('@postxl/ui-components', async (original) => ({
  ...(await original<typeof import('@postxl/ui-components')>()),
  toast,
}))

let api: typeof import('../../api')
let catalog: typeof import('../../catalog/CatalogProvider')
let Profile: typeof import('../../pages/Profile').Profile

beforeEach(async () => {
  network.offline = false
  toast.success.mockClear()
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  api = await import('../../api')
  catalog = await import('../../catalog/CatalogProvider')
  ;({ Profile } = await import('../../pages/Profile'))
  await api.bootstrap()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const SLOW = 15_000

async function renderPage() {
  const { CatalogProvider } = catalog
  const { TooltipProvider } = await import('@postxl/ui-components')
  render(
    <MemoryRouter useTransitions={false}>
      <TooltipProvider>
        <CatalogProvider>
          <Profile />
        </CatalogProvider>
      </TooltipProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 2, name: 'Kolja' }, { timeout: 5000 })
}

const description = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

async function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }))
  await screen.findByRole('dialog', { name: 'Profil bearbeiten' })
  fireEvent.click(screen.getByRole('button', { name: 'Passwort ändern…' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Profil bearbeiten' })).toBeNull())
  const dialog = within(await screen.findByRole('dialog', { name: 'Passwort ändern' }))
  return {
    dialog,
    current: dialog.getByLabelText('Aktuelles Passwort'),
    next: dialog.getByLabelText('Neues Passwort'),
    repeat: dialog.getByLabelText('Neues Passwort wiederholen'),
    save: dialog.getByRole('button', { name: 'Speichern' }),
  }
}

const type = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

it(
  'shows a differing repetition at the field and keeps „Speichern“ disabled',
  async () => {
    await renderPage()
    const change = vi.spyOn(api.foodly.auth, 'changePassword')
    const { current, next, repeat, save } = await openDialog()
    expect(current.getAttribute('autocomplete')).toBe('current-password')
    expect(next.getAttribute('autocomplete')).toBe('new-password')
    expect(save.getAttribute('aria-disabled')).toBe('true')
    type(current, 'altes-passwort')
    type(next, 'neues-passwort')
    type(repeat, 'neues-passwort!')
    expect(description(repeat)).toContain('Die Passwörter stimmen nicht überein.')
    expect(save.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(save)
    expect(change).not.toHaveBeenCalled()
  },
  SLOW,
)

it(
  'says a too short or unchanged new password at the field',
  async () => {
    await renderPage()
    const { current, next } = await openDialog()
    type(current, 'altes-passwort')
    type(next, 'kurz')
    expect(description(next)).toBe('Mindestens 8 Zeichen')
    type(next, 'altes-passwort')
    expect(description(next)).toBe('Das neue Passwort muss sich vom aktuellen unterscheiden.')
    // Fixing the current password clears it again.
    type(current, 'anderes-passwort')
    expect(description(next)).toBe('Mindestens 8 Zeichen')
  },
  SLOW,
)

it(
  'shows a wrong current password at that field and keeps the dialog open',
  async () => {
    await renderPage()
    const { dialog, current, next, repeat, save } = await openDialog()
    type(current, 'falsch')
    type(next, 'neues-passwort')
    type(repeat, 'neues-passwort')
    fireEvent.click(save)
    await waitFor(() => expect(description(current)).toBe('Das aktuelle Passwort stimmt nicht.'), { timeout: 3000 })
    expect(document.activeElement).toBe(current)
    dialog.getByRole('button', { name: 'Speichern' })
    expect(toast.success).not.toHaveBeenCalled()
  },
  SLOW,
)

it(
  'closes with a toast on success',
  async () => {
    await renderPage()
    const { current, next, repeat, save } = await openDialog()
    type(current, 'altes-passwort')
    type(next, 'neues-passwort')
    type(repeat, 'neues-passwort')
    expect(save.getAttribute('aria-disabled')).toBeNull()
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(toast.success).toHaveBeenCalledWith('Passwort geändert. Andere Geräte wurden abgemeldet.')
  },
  SLOW,
)

it(
  'shows 429 as too many attempts',
  async () => {
    await renderPage()
    vi.spyOn(api.foodly.auth, 'changePassword').mockRejectedValue(new api.ApiError('slow down', 429))
    const { dialog, current, next, repeat, save } = await openDialog()
    type(current, 'altes-passwort')
    type(next, 'neues-passwort')
    type(repeat, 'neues-passwort')
    fireEvent.click(save)
    expect((await dialog.findByRole('alert')).textContent).toContain('Zu viele Versuche')
  },
  SLOW,
)

it(
  'has no Passwort ändern row in the account card any more (#685)',
  async () => {
    await renderPage()
    expect(screen.queryByRole('button', { name: 'Passwort ändern' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Passwort ändern…' })).toBeNull()
  },
  SLOW,
)

it(
  'closes the edit dialog on the way, and the focus returns to „Bearbeiten“ when the password dialog closes (#685)',
  async () => {
    await renderPage()
    const { dialog } = await openDialog()
    expect(screen.queryByRole('dialog', { name: 'Profil bearbeiten' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Bearbeiten' })))
  },
  SLOW,
)

async function fillValid() {
  const opened = await openDialog()
  type(opened.current, 'altes-passwort')
  type(opened.next, 'neues-passwort')
  type(opened.repeat, 'neues-passwort')
  return opened
}

it(
  'keeps the server verdict on a blur, and drops it once the field is edited',
  async () => {
    await renderPage()
    vi.spyOn(api.foodly.auth, 'changePassword').mockRejectedValue(
      new api.ApiError('wrong', 403, 'PASSWORD_INVALID', true),
    )
    const { current, save } = await fillValid()
    fireEvent.click(save)
    await waitFor(() => expect(description(current)).toBe('Das aktuelle Passwort stimmt nicht.'))
    fireEvent.blur(current)
    expect(description(current)).toBe('Das aktuelle Passwort stimmt nicht.')
    type(current, 'anderes-passwort')
    expect(description(current)).toBe('')
  },
  SLOW,
)

it(
  'shows a 422 text at the new password and other failures as an alert',
  async () => {
    await renderPage()
    const { NetworkError } = await import('../../api/http')
    vi.spyOn(api.foodly.auth, 'changePassword')
      .mockRejectedValueOnce(new api.ApiError('password too weak', 422, 'UNPROCESSABLE', true))
      .mockRejectedValueOnce(new Error('boom'))
      .mockRejectedValueOnce(new NetworkError(new TypeError('failed')))
    const { dialog, next, save } = await fillValid()
    fireEvent.click(save)
    await waitFor(() => expect(description(next)).toBe('password too weak'))
    fireEvent.blur(next)
    expect(description(next)).toBe('password too weak')
    type(next, 'neues-passwort')
    fireEvent.click(save)
    expect((await dialog.findByRole('alert')).textContent).toContain('hat nicht geklappt')
    fireEvent.click(save)
    await waitFor(() => expect(dialog.getByRole('alert').textContent).toContain('Keine Antwort vom Server'))
  },
  SLOW,
)
