import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, foodly } from '../../api'
import type { ShareInvite, ShareTarget } from '../../api/protocol'
import * as qr from '../../lib/qrCode'
import { inviteLink } from '../../lib/shareLink'
import { setViewport } from '../../test/viewport'
import { InviteLinks } from './InviteLinks'
import { useLinks } from './useLinks'

vi.mock('../../catalog/CatalogProvider', () => ({
  useUserLookup: (id: number) => ({ user: id === 2 ? { id, name: 'Mara' } : undefined, unknown: id !== 2 }),
}))
const shareLink = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('../../lib/shareLink', async (original) => ({
  ...(await original<typeof import('../../lib/shareLink')>()),
  shareLink,
}))
const offline = vi.hoisted(() => ({ value: false }))
vi.mock('../../hooks/useOffline', () => ({ useOffline: () => offline.value }))

const NOW = new Date(2026, 11, 24, 15, 30)
const IN_7_DAYS = new Date(2026, 11, 31, 15, 30).toISOString()
const TARGET: ShareTarget = { kind: 'recipe', id: 5 }
const invite = (over: Partial<ShareInvite> = {}): ShareInvite => ({
  id: 1,
  token: 'abc',
  role: 'viewer',
  createdAt: '2026-12-01T12:00:00Z',
  createdBy: 2,
  expiresAt: null,
  maxUses: null,
  uses: 0,
  ...over,
})

const onPendingChange = vi.fn()
const submit = vi.fn((e: React.FormEvent) => e.preventDefault())
function Section() {
  const links = useLinks(() => foodly.invites.list(TARGET), [])
  // In the dialog it stands inside the form that saves people and groups.
  return (
    <form onSubmit={submit}>
      <InviteLinks target={TARGET} title="Suppe" links={links} onPendingChange={onPendingChange} locked={false} />
      <button type="submit">Speichern</button>
    </form>
  )
}
function renderLinks(links: ShareInvite[] = []) {
  vi.spyOn(foodly.invites, 'list').mockResolvedValue(links)
  return render(<Section />)
}
const createButton = () => screen.getByRole('button', { name: 'Link erstellen' })
async function choose(field: string, name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: field }), { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' })
}

describe('InviteLinks (#874)', () => {
  let create: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    offline.value = false
    setViewport(1280)
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    create = vi
      .spyOn(foodly.invites, 'create')
      .mockImplementation((_target, input) => Promise.resolve(invite({ id: 9, token: 'neu', ...input })))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    shareLink.mockClear()
    submit.mockClear()
  })

  it('creates a viewer link for 7 days without a limit when nothing was touched, and lists it', async () => {
    renderLinks()
    fireEvent.click(createButton())
    expect(await screen.findByText('Betrachter · läuft ab am 31.12.2026')).toBeTruthy()
    expect(create).toHaveBeenCalledExactlyOnceWith(TARGET, { role: 'viewer', expiresAt: IN_7_DAYS, maxUses: null })
  })

  it.each([
    ['Rolle', 'Bearbeiter', { role: 'editor' }],
    ['Ablauf', '1 Tag', { expiresAt: new Date(2026, 11, 25, 15, 30).toISOString() }],
    ['Ablauf', '30 Tage', { expiresAt: new Date(2027, 0, 23, 15, 30).toISOString() }],
    ['Ablauf', 'Nie', { expiresAt: null }],
    ['Ablauf', 'Eigenes Datum', { expiresAt: new Date(2026, 11, 31, 23, 59, 59).toISOString() }],
    ['Begrenzung', '1 Person', { maxUses: 1 }],
  ])('sends the choice %s „%s“', async (field, option, sent) => {
    renderLinks()
    await choose(field, option)
    fireEvent.click(createButton())
    await waitFor(() =>
      expect(create).toHaveBeenCalledExactlyOnceWith(TARGET, {
        role: 'viewer',
        expiresAt: IN_7_DAYS,
        maxUses: null,
        ...sent,
      }),
    )
  })

  it('takes an own limit from 1 to 100; Enter creates the link and does not submit the dialog', async () => {
    renderLinks()
    await choose('Begrenzung', 'Eigene Zahl')
    const field = screen.getByRole('textbox', { name: 'Höchstens so viele Personen' })
    for (const bad of ['', '0', '101', '2,5', 'x']) {
      fireEvent.change(field, { target: { value: bad } })
      expect(screen.queryByRole('alert')).toBeNull()
      fireEvent.click(createButton())
      expect(screen.getByRole('alert').textContent).toBe('Gib eine Zahl von 1 bis 100 ein.')
    }
    expect(create).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: '100' } })
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    await waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(create.mock.calls[0][1]).toMatchObject({ maxUses: 100 })
    expect(submit).not.toHaveBeenCalled()
  })

  it('lists role, expiry, uses and creator, and shares the invite address', async () => {
    renderLinks([
      invite({ role: 'editor', maxUses: 5, uses: 2 }),
      invite({ id: 2, token: 'def', uses: 2, createdBy: null, expiresAt: new Date(2027, 0, 5, 12).toISOString() }),
    ])
    const [first, second] = await screen.findAllByRole('listitem')
    expect(first.textContent).toContain('Bearbeiter · läuft nicht ab')
    expect(first.textContent).toContain('2 von 5 angenommen · erstellt von Mara')
    expect(second.textContent).toContain('Betrachter · läuft ab am 05.01.2027')
    expect(second.textContent).toContain('2 angenommen · erstellt von einem gelöschten Konto')
    fireEvent.click(within(second).getByRole('button', { name: 'Link teilen' }))
    expect(shareLink).toHaveBeenCalledWith({ url: `${window.location.origin}/invite/def`, title: 'Suppe' })
  })

  it('takes a link back only after the confirmation, which says that people stay', async () => {
    const revoke = vi.spyOn(foodly.invites, 'revoke').mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce()
    renderLinks([invite()])
    fireEvent.click(await screen.findByRole('button', { name: 'Zurückziehen' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Link zurückziehen?' })
    expect(dialog.textContent).toContain('Wer ihn schon angenommen hat, bleibt dabei.')
    expect(revoke).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zurückziehen' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Zurückziehen hat nicht geklappt.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zurückziehen' }))
    await waitFor(() => expect(screen.queryByRole('listitem')).toBeNull())
    expect(revoke).toHaveBeenLastCalledWith(TARGET, 1)
    await waitFor(() => expect(document.activeElement).toBe(createButton()))
  })

  it.each([
    [409, 'Mehr als 20 aktive Einladungslinks gehen nicht. Zieh zuerst einen zurück.'],
    [403, 'Du kannst für dieses Rezept keine Links mehr verwalten.'],
    [500, 'Der Link konnte nicht erstellt werden. Bitte versuch es noch einmal.'],
  ])('explains a %i', async (status, text) => {
    create.mockRejectedValueOnce(new ApiError('x', status))
    renderLinks()
    fireEvent.click(createButton())
    expect((await screen.findByRole('alert')).textContent).toBe(text)
  })

  it('shows loading, then a retry when the list fails', async () => {
    const list = vi
      .spyOn(foodly.invites, 'list')
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValueOnce([invite()])
    render(<Section />)
    expect(screen.getByTestId('links-skeleton')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByRole('listitem')).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(2)
    expect(submit).not.toHaveBeenCalled()
  })

  it('changes nothing offline', async () => {
    offline.value = true
    renderLinks([invite()])
    fireEvent.click(await screen.findByRole('button', { name: 'Zurückziehen' }))
    fireEvent.click(createButton())
    expect(create).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('shows the QR code of the invite address with role and expiry (#875)', async () => {
    const code = vi.spyOn(qr, 'qrCode')
    renderLinks([invite({ expiresAt: IN_7_DAYS })])
    fireEvent.click(await screen.findByRole('button', { name: 'QR-Code' }))
    const dialog = await screen.findByRole('dialog', { name: 'QR-Code' })
    expect(within(dialog).getByText('Betrachter, läuft ab am 31.12.2026')).toBeTruthy()
    expect(await within(dialog).findByRole('img', { name: 'QR-Code zu „Suppe“' })).toBeTruthy()
    expect(code).toHaveBeenCalledWith(inviteLink('abc'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(submit).not.toHaveBeenCalled()
  })
})
