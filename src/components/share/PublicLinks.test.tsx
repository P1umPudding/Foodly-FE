import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicLinks } from './PublicLinks'
import { ApiError, foodly } from '../../api'
import type { PublicLink } from '../../api/protocol'
import { setViewport } from '../../test/viewport'

vi.mock('../../catalog/CatalogProvider', () => ({
  useUserLookup: (id: number) => ({ user: id === 2 ? { id, name: 'Mara' } : undefined, unknown: id !== 2 }),
}))
const shareLink = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('../../lib/shareLink', async (original) => ({
  ...(await original<typeof import('../../lib/shareLink')>()),
  shareLink,
}))
vi.mock('@postxl/ui-components', async (original) => ({
  ...(await original<typeof import('@postxl/ui-components')>()),
  toast: { success: vi.fn() },
}))
const offline = vi.hoisted(() => ({ value: false }))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => offline.value }))

const link = (over: Partial<PublicLink> = {}): PublicLink => ({
  id: 1,
  token: 'abc',
  createdAt: '2026-12-01T12:00:00Z',
  createdBy: 2,
  expiresAt: null,
  ...over,
})
const NOW = new Date(2026, 11, 24, 15, 30)

function renderLinks(links: PublicLink[] = []) {
  vi.spyOn(foodly, 'listPublicLinks').mockResolvedValue(links)
  return render(
    <PublicLinks target={{ kind: 'recipe', id: 5 }} title="Suppe" onPendingChange={onPendingChange} locked={false} />,
  )
}
const onPendingChange = vi.fn()
const createButton = () => screen.getByRole('button', { name: 'Link erzeugen' })
async function choose(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Ablauf' }), { key: 'Enter' })
  const option = await screen.findByRole('option', { name })
  fireEvent.keyDown(option, { key: 'Enter' })
}

describe('PublicLinks (#516)', () => {
  let create: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    offline.value = false
    setViewport(1280)
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    create = vi
      .spyOn(foodly, 'createPublicLink')
      .mockImplementation((_id, expiresAt) => Promise.resolve(link({ id: 9, token: 'neu', expiresAt })))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    shareLink.mockClear()
  })

  it('creates a link for 7 days without touching the choice, and lists it', async () => {
    renderLinks()
    fireEvent.click(createButton())
    expect(await screen.findByText('läuft ab am 31.12.2026')).toBeTruthy()
    expect(create).toHaveBeenCalledExactlyOnceWith(5, new Date(2026, 11, 31, 15, 30).toISOString())
  })

  it.each([
    ['1 Tag', new Date(2026, 11, 25, 15, 30).toISOString()],
    ['30 Tage', new Date(2027, 0, 23, 15, 30).toISOString()],
    ['Nie', null],
  ])('creates a link with the expiry „%s“', async (label, expected) => {
    renderLinks()
    await choose(label)
    fireEvent.click(createButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith(5, expected))
  })

  it('takes an own date until the end of that local day, and none in the past', async () => {
    renderLinks()
    await choose('Eigenes Datum')
    fireEvent.click(screen.getByRole('button', { name: 'Tag: 31.12.2026' }))
    expect(await screen.findByRole('button', { name: /^Mi 23\.12\./ })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: /^Do 24\.12\./ }))
    fireEvent.click(createButton())
    await waitFor(() => expect(create).toHaveBeenCalledWith(5, new Date(2026, 11, 24, 23, 59, 59).toISOString()))
    // The dialog stayed open past midnight.
    create.mockClear()
    vi.setSystemTime(new Date(2026, 11, 25, 0, 1))
    fireEvent.click(createButton())
    expect((await screen.findByRole('alert')).textContent).toContain('Das Datum muss in der Zukunft liegen.')
    expect(create).not.toHaveBeenCalled()
  })

  it('lists every link with its expiry and creator, and shares its public address', async () => {
    renderLinks([
      link(),
      link({ id: 2, token: 'def', createdBy: null, expiresAt: new Date(2027, 0, 5, 12).toISOString() }),
    ])
    const [first, second] = await screen.findAllByRole('listitem')
    expect(first.textContent).toContain('läuft nicht ab')
    expect(first.textContent).toContain('erstellt von Mara')
    expect(second.textContent).toContain('läuft ab am 05.01.2027')
    expect(second.textContent).toContain('erstellt von einem gelöschten Konto')
    fireEvent.click(within(second).getByRole('button', { name: 'Link teilen' }))
    expect(shareLink).toHaveBeenCalledWith({ url: `${window.location.origin}/r/def`, title: 'Suppe' })
  })

  it('deletes only after the confirmation and keeps the link when that fails', async () => {
    const del = vi.spyOn(foodly, 'deletePublicLink').mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce()
    renderLinks([link()])
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    expect(del).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('alertdialog', { name: 'Link löschen?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Löschen hat nicht geklappt.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(screen.queryByText('läuft nicht ab')).toBeNull())
    expect(del).toHaveBeenLastCalledWith(5, 1)
    await waitFor(() => expect(document.activeElement).toBe(createButton()))
  })

  it('explains the limit of 20 links', async () => {
    create.mockRejectedValueOnce(new ApiError('x', 409))
    renderLinks()
    fireEvent.click(createButton())
    expect((await screen.findByRole('alert')).textContent).toContain('Mehr als 20 aktive Links gehen nicht.')
  })

  it('changes nothing offline', async () => {
    offline.value = true
    renderLinks([link()])
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    fireEvent.click(createButton())
    expect(create).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('creates one link on a double click, and reports that it is busy meanwhile', async () => {
    let answer = (_: PublicLink) => {}
    create.mockImplementationOnce(() => new Promise<PublicLink>((resolve) => (answer = resolve)))
    renderLinks()
    fireEvent.click(createButton())
    fireEvent.click(createButton())
    expect(create).toHaveBeenCalledOnce()
    expect(onPendingChange).toHaveBeenLastCalledWith(true)
    answer(link({ id: 9 }))
    await screen.findByText('läuft nicht ab')
    expect(onPendingChange).toHaveBeenLastCalledWith(false)
  })

  it('deletes once on a double click, and Abbrechen returns to the row', async () => {
    const del = vi.spyOn(foodly, 'deletePublicLink').mockReturnValue(new Promise(() => {}))
    renderLinks([link()])
    const row = await screen.findByRole('button', { name: 'Löschen' })
    fireEvent.click(row)
    fireEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(document.activeElement).toBe(row))
    fireEvent.click(row)
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(del).toHaveBeenCalledOnce()
  })

  it('drops the limit message once a link is deleted', async () => {
    create.mockRejectedValueOnce(new ApiError('x', 409))
    vi.spyOn(foodly, 'deletePublicLink').mockResolvedValue()
    renderLinks([link()])
    fireEvent.click(createButton())
    await screen.findByText(/Mehr als 20 aktive Links/)
    fireEvent.click(screen.getByRole('button', { name: 'Löschen' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(screen.queryByText(/Mehr als 20 aktive Links/)).toBeNull())
  })

  it('shows the QR code of a link and gives the focus back (#875)', async () => {
    renderLinks([link()])
    const button = await screen.findByRole('button', { name: 'QR-Code' })
    fireEvent.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'QR-Code' })
    expect(within(dialog).getByText('Öffentlicher Link, läuft nicht ab')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(document.activeElement).toBe(button))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
