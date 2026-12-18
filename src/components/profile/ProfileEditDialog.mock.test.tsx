// „Profil bearbeiten“ (#576) end to end in mock mode: the real catalog, the profile page and the sidebar's profile row.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const network = vi.hoisted(() => ({ offline: false }))
vi.mock('../../hooks/useOffline', async (original) => ({
  ...(await original<typeof import('../../hooks/useOffline')>()),
  useOffline: () => network.offline,
}))
// The fresh import would bring its own ThemeProvider context, so the segment is left out here.
vi.mock('../ThemeMenu', () => ({ ThemeSegment: () => null }))

// Radix shows an AvatarImage only once the browser reports it loaded; jsdom never loads images.
class LoadedImage extends EventTarget {
  complete = true
  naturalWidth = 1
  src = ''
}

class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return { fillRect: () => {}, drawImage: () => {} }
  }
  convertToBlob({ type }: { type: string }) {
    return Promise.resolve(new Blob([new Uint8Array(40_000)], { type }))
  }
}

let api: typeof import('../../api')
let catalog: typeof import('../../catalog/CatalogProvider')
let Profile: typeof import('../../pages/Profile').Profile
let ProfileLink: typeof import('../shell/ProfileLink').ProfileLink
let mocks: typeof import('../../mocks')
let snapshot: import('../../api/protocol').User[]
let urls: number

beforeEach(async () => {
  network.offline = false
  urls = 0
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  vi.stubGlobal('Image', LoadedImage)
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 800, height: 600, close: () => {} }))
  URL.createObjectURL = () => `blob:photo-${++urls}`
  URL.revokeObjectURL = () => {}
  api = await import('../../api')
  catalog = await import('../../catalog/CatalogProvider')
  ;({ Profile } = await import('../../pages/Profile'))
  ;({ ProfileLink } = await import('../shell/ProfileLink'))
  mocks = await import('../../mocks')
  snapshot = structuredClone(mocks.mockData.users)
  await api.bootstrap()
})
afterEach(() => {
  mocks.mockData.users.splice(0, mocks.mockData.users.length, ...snapshot)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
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
          <nav aria-label="Seitenleiste">
            <ProfileLink variant="row" />
          </nav>
          <Profile />
        </CatalogProvider>
      </TooltipProvider>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 2, name: 'Kolja' }, { timeout: 5000 })
}

const nav = () => within(screen.getByRole('navigation', { name: 'Seitenleiste' }))
const description = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
const avatarSources = () => [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))

async function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }))
  return within(await screen.findByRole('dialog', { name: 'Profil bearbeiten' }))
}

it(
  'saves a new name: the head and the navigation show it without a reload',
  async () => {
    await renderPage()
    screen.getByRole('link', { name: 'Verwaltung' })
    const dialog = await openDialog()
    const name = dialog.getByLabelText('Name')
    expect((name as HTMLInputElement).value).toBe('Kolja')
    fireEvent.change(name, { target: { value: '  Kolja M. ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    screen.getByRole('heading', { level: 2, name: 'Kolja M.' })
    nav().getByRole('link', { name: 'Kolja M. – Profil & Einstellungen' })
    expect(mocks.mockData.users[0].name).toBe('Kolja M.')
    // PATCH /users/me answers without isAdmin (Backend #602): the admin link stays (#603).
    screen.getByRole('link', { name: 'Verwaltung' })
  },
  SLOW,
)

it(
  'says so at the field when the name is empty, and sends nothing',
  async () => {
    await renderPage()
    const update = vi.spyOn(api.foodly, 'updateMe')
    const dialog = await openDialog()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: '   ' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    expect(description(dialog.getByLabelText('Name'))).toBe('Gib deinen Namen ein.')
    expect(update).not.toHaveBeenCalled()
  },
  SLOW,
)

it(
  'shows a 422 for the name at the field and any other failure as a general error to retry',
  async () => {
    await renderPage()
    const update = vi
      .spyOn(api.foodly, 'updateMe')
      .mockRejectedValueOnce(new api.ApiError('name too long', 422, 'UNPROCESSABLE', true))
      .mockRejectedValueOnce(new Error('boom'))
    const dialog = await openDialog()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Neu' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(description(dialog.getByLabelText('Name'))).toBe(
        'Dieser Name geht nicht. Er darf höchstens 60 Zeichen haben.',
      ),
    )
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await dialog.findByText('Speichern hat nicht geklappt. Bitte versuch es noch einmal.')
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(update).toHaveBeenCalledTimes(3)
    screen.getByRole('heading', { level: 2, name: 'Neu' })
  },
  SLOW,
)

it(
  'picks a photo, cuts it square, uploads 512 px and shows the new avatar everywhere; „Bild entfernen“ brings the initial back',
  async () => {
    await renderPage()
    expect(avatarSources()).toEqual([])
    const upload = vi.spyOn(api.foodly, 'setProfilePicture')
    let dialog = await openDialog()
    const file = new File([new Uint8Array(3_000_000)], 'foto.jpg', { type: 'image/jpeg' })
    fireEvent.change(dialog.getByLabelText('Foto wählen'), { target: { files: [file] } })
    const cropWindow = await dialog.findByRole('group', { name: /Bildausschnitt/ })
    // Zoom in once and move right: the cut must follow.
    fireEvent.keyDown(cropWindow, { key: '+' })
    fireEvent.keyDown(cropWindow, { key: 'ArrowRight' })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })

    expect(upload).toHaveBeenCalledTimes(1)
    const sent = upload.mock.calls[0][0]
    expect(sent.type).toBe('image/webp')
    const hash = mocks.mockData.users[0].profilePicture
    expect(hash).toMatch(/^mock-avatar-/)
    // Profile head and navigation both show it (the photo's own object URL is gone with the dialog).
    await waitFor(() => expect(avatarSources().filter((src) => src === `blob:photo-${urls}`)).toHaveLength(2))

    dialog = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Bild entfernen' }))
    expect(dialog.queryByRole('button', { name: 'Bild entfernen' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(mocks.mockData.users[0].profilePicture).toBeNull()
    await waitFor(() => expect(avatarSources()).toEqual([]))
    expect(screen.getAllByText('K')).toHaveLength(2)
  },
  SLOW,
)

it(
  'after a partial failure the retry only sends what is still open',
  async () => {
    await renderPage()
    const update = vi.spyOn(api.foodly, 'updateMe')
    const upload = vi.spyOn(api.foodly, 'setProfilePicture').mockRejectedValueOnce(new Error('boom'))
    const dialog = await openDialog()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Kim' } })
    fireEvent.change(dialog.getByLabelText('Foto wählen'), {
      target: { files: [new File([new Uint8Array(9)], 'a.jpg')] },
    })
    await dialog.findByRole('group', { name: /Bildausschnitt/ })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await dialog.findByText('Speichern hat nicht geklappt. Bitte versuch es noch einmal.')
    // The name went through and shows already (behind the modal, hence hidden).
    screen.getByRole('heading', { level: 2, name: 'Kim', hidden: true })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(update).toHaveBeenCalledTimes(1)
    expect(upload).toHaveBeenCalledTimes(2)
  },
  SLOW,
)

it(
  'a second photo gets its own centred cut; „Auswahl verwerfen“ keeps the current picture',
  async () => {
    mocks.mockData.users[0] = { ...mocks.mockData.users[0], profilePicture: 'old' }
    await renderPage()
    const sizes = [
      { width: 4000, height: 3000 },
      { width: 800, height: 600 },
    ]
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ ...sizes.shift(), close: () => {} }))
    const draw = vi.spyOn(await import('../../api/profilePicture'), 'renderProfilePicture')
    const remove = vi.spyOn(api.foodly, 'deleteProfilePicture')
    const dialog = await openDialog()
    const pick = () =>
      fireEvent.change(dialog.getByLabelText('Foto wählen'), {
        target: { files: [new File([new Uint8Array(9)], 'a.jpg')] },
      })
    pick()
    const cropWindow = await dialog.findByRole('group', { name: /Bildausschnitt/ })
    fireEvent.keyDown(cropWindow, { key: 'ArrowRight' })
    fireEvent.click(dialog.getByRole('button', { name: 'Auswahl verwerfen' }))
    dialog.getByRole('button', { name: 'Bild entfernen' })
    pick()
    await dialog.findByRole('group', { name: /Bildausschnitt/ })
    fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(draw.mock.calls[0][1]).toEqual({ x: 100, y: 0, size: 600 })
    expect(remove).not.toHaveBeenCalled()
  },
  SLOW,
)

it(
  'opens as a bottom sheet on the phone and saves there too',
  async () => {
    const { setViewport } = await import('../../test/viewport')
    setViewport(390)
    try {
      await renderPage()
      const dialog = await openDialog()
      fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Kim' } })
      fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
      screen.getByRole('heading', { level: 2, name: 'Kim' })
    } finally {
      setViewport(1024)
    }
  },
  SLOW,
)

it(
  'offline, the button is disabled with a hint and opens nothing',
  async () => {
    network.offline = true
    await renderPage()
    const button = screen.getByRole('button', { name: 'Bearbeiten' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(description(button)).toBe('Bearbeiten ist offline nicht möglich.')
    fireEvent.click(button)
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(screen.queryByRole('dialog')).toBeNull()
  },
  SLOW,
)

it(
  'offers Passwort ändern… only while nothing is edited: unsaved changes block it with a hint (#685)',
  async () => {
    await renderPage()
    const dialog = await openDialog()
    const row = dialog.getByRole('button', { name: 'Passwort ändern…' })
    expect(row.getAttribute('aria-disabled')).toBeNull()
    expect(dialog.queryByText('Erst speichern oder verwerfen')).toBeNull()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Kolja K.' } })
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(description(row)).toBe('Erst speichern oder verwerfen')
    fireEvent.click(row)
    expect(screen.getByRole('dialog', { name: 'Profil bearbeiten' })).toBeTruthy()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Kolja' } })
    expect(row.getAttribute('aria-disabled')).toBeNull()
  },
  SLOW,
)
