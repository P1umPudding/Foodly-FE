import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearOfflineStore, offlineGet, offlineKeys, offlinePut, offlinePutImage } from '../../api/offline'
import { foodly } from '../../api'
import { OfflineSettings, formatMb } from './OfflineSettings'

const KEY = 'foodly.offline.settings'
const modeSwitch = () => screen.getByRole('switch', { name: 'Offline-Modus' })
const slider = () => screen.getByRole('slider', { name: 'Speicher-Limit' })
const field = () => screen.getByRole('textbox', { name: 'Speicher-Limit in MB' }) as HTMLInputElement
const usage = () => screen.getByTestId('offline-usage')
const EMPTY = 'Rezepte 0 MB·Bilder 0 MB·Einkaufslisten 0 MB'
const enable = () => localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
// Lets the usage read (IndexedDB) settle when its row is hidden and can't be awaited.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const HINT = 'Rezepte und Einkaufslisten auf diesem Gerät speichern, damit du sie ohne Netz nutzen kannst.'

afterEach(async () => {
  cleanup()
  localStorage.clear()
  await clearOfflineStore()
})

describe('OfflineSettings', () => {
  it('#549: starts off, showing only the switch and what offline mode does', async () => {
    render(<OfflineSettings />)
    await settle()
    expect(modeSwitch().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText(HINT).id).toBe(modeSwitch().getAttribute('aria-describedby'))
    for (const name of ['Laden', 'Hochladen', 'Bilder speichern'])
      expect(screen.queryByRole('group', { name })).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Jetzt synchronisieren' })).toBeNull()
    expect(screen.queryByTestId('offline-usage')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cache leeren' })).toBeNull()
  })

  it('#549: switching on shows every setting with its defaults, switching off hides them again', async () => {
    render(<OfflineSettings />)
    fireEvent.click(modeSwitch())
    expect(screen.queryByText(HINT)).toBeNull()
    const download = screen.getByRole('group', { name: 'Laden' })
    expect(within(download).getByRole('radio', { name: 'Nur WLAN' }).getAttribute('aria-checked')).toBe('true')
    const images = screen.getByRole('group', { name: 'Bilder speichern' })
    expect(within(images).getByRole('radio', { name: 'Nur WLAN' }).getAttribute('aria-checked')).toBe('true')
    // The slider remounts: its thumb gets name and value text again.
    expect(slider().getAttribute('aria-valuetext')).toBe('1 GB')
    screen.getByRole('button', { name: 'Jetzt synchronisieren' })
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
    screen.getByRole('button', { name: 'Cache leeren' })

    fireEvent.click(modeSwitch())
    screen.getByText(HINT)
    expect(screen.queryByRole('group', { name: 'Laden' })).toBeNull()
    expect(screen.queryByTestId('offline-usage')).toBeNull()
  })

  it('#556: picks how many recipes stay offline, 50 by default, „Alle“ possible', async () => {
    enable()
    render(<OfflineSettings />)
    const select = () => screen.getByRole('combobox', { name: 'Rezepte offline behalten' })
    expect(select().textContent).toBe('50')
    expect(select().getAttribute('aria-describedby')).toBe('offline-max-recipes-hint')
    screen.getByText(/bis zu 50 Rezepte offline bereit, zuletzt geöffnete zuerst, dann deine neuesten/)

    fireEvent.keyDown(select(), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: 'Alle' }))
    expect(JSON.parse(localStorage.getItem(KEY)!).maxRecipes).toBeNull()
    expect(select().textContent).toBe('Alle')
    screen.getByText(/alle Rezepte offline bereit/)

    fireEvent.keyDown(select(), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('option', { name: '250' }))
    expect(JSON.parse(localStorage.getItem(KEY)!).maxRecipes).toBe(250)
    await settle()
  })

  it('#549: the settings fade in only without reduced motion', () => {
    enable()
    render(<OfflineSettings />)
    const block = screen
      .getByRole('group', { name: 'Laden' })
      .closest('.motion-safe\\:transition-\\[opacity\\,translate\\]')
    expect(block).not.toBeNull()
    expect(block!.className).not.toMatch(/(^| )(transition|starting:)/)
    return settle()
  })

  it('cannot be switched off while changes wait for upload', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
    vi.spyOn(foodly.offline, 'queueState').mockReturnValue({ pending: 2, failed: null })
    render(<OfflineSettings />)
    expect(modeSwitch().hasAttribute('disabled')).toBe(true)
    expect(screen.getByText('Ausschalten erst nach dem Hochladen möglich (2 Änderungen warten).')).toBeTruthy()
    fireEvent.click(screen.getByText('Offline-Modus'))
    expect(modeSwitch().getAttribute('aria-checked')).toBe('true')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ enabled: true })
    await waitFor(() => expect(usage().textContent).not.toBe(''))
    vi.restoreAllMocks()
  })

  it('#432: tapping the label toggles the switch once', async () => {
    render(<OfflineSettings />)
    expect(screen.getByText('Offline-Modus').getAttribute('for')).toBe(modeSwitch().id)
    fireEvent.click(screen.getByText('Offline-Modus'))
    expect(modeSwitch().getAttribute('aria-checked')).toBe('true')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ enabled: true })
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it("#439: the limit slider's box carries the touch tap-target classes for its thumb", async () => {
    enable()
    render(<OfflineSettings />)
    const box = slider().closest('[data-slot=slider]')!.parentElement!
    expect(box.className.split(' ')).toEqual(
      expect.arrayContaining([
        'touch:py-3',
        '[&_[role=slider]]:touch:after:absolute',
        '[&_[role=slider]]:touch:after:-inset-3',
      ]),
    )
    expect(box.querySelectorAll('[role=slider]')).toHaveLength(1)
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it('#432: switch and buttons get a 40 px tap target on touch', async () => {
    enable()
    render(<OfflineSettings />)
    const classes = (el: HTMLElement) => el.className.split(' ')
    expect(classes(modeSwitch())).toEqual(
      expect.arrayContaining(['relative', 'touch:after:-inset-x-1', 'touch:after:-inset-y-3']),
    )
    for (const name of ['Jetzt synchronisieren', 'Cache leeren'])
      expect(classes(screen.getByRole('button', { name }))).toEqual(expect.arrayContaining(['touch:h-10']))
    fireEvent.click(screen.getByRole('button', { name: 'Cache leeren' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Cache leeren?' })
    for (const name of ['Abbrechen', 'Leeren'])
      expect(classes(within(dialog).getByRole('button', { name }))).toEqual(expect.arrayContaining(['touch:h-10']))
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it('keeps the choices after a reload', async () => {
    render(<OfflineSettings />)
    fireEvent.click(modeSwitch())
    fireEvent.click(within(screen.getByRole('group', { name: 'Hochladen' })).getByRole('radio', { name: 'Auch mobil' }))
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Bilder speichern' })).getByRole('radio', { name: 'Immer' }),
    )
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
    cleanup()

    render(<OfflineSettings />)
    expect(modeSwitch().getAttribute('aria-checked')).toBe('true')
    const upload = screen.getByRole('group', { name: 'Hochladen' })
    expect(within(upload).getByRole('radio', { name: 'Auch mobil' }).getAttribute('aria-checked')).toBe('true')
    const images = screen.getByRole('group', { name: 'Bilder speichern' })
    expect(within(images).getByRole('radio', { name: 'Immer' }).getAttribute('aria-checked')).toBe('true')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ enabled: true, upload: 'mobile', images: 'always' })
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it('limits the storage slider to 200 MB – 5 GB, 1 GB by default', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
    render(<OfflineSettings />)
    expect(slider().getAttribute('aria-valuemin')).toBe('200')
    expect(slider().getAttribute('aria-valuemax')).toBe('5000')
    expect(slider().getAttribute('aria-valuenow')).toBe('1000')
    expect(field().value).toBe('1000')
    expect(slider().getAttribute('aria-valuetext')).toBe('1 GB')
    // One value only (#745): the field, no second readout beside it.
    expect(screen.queryByText('1 GB')).toBeNull()
    fireEvent.keyDown(slider(), { key: 'End' })
    expect(slider().getAttribute('aria-valuenow')).toBe('5000')
    expect(field().value).toBe('5000')
    expect(JSON.parse(localStorage.getItem(KEY)!).limitMb).toBe(5000)
    fireEvent.keyDown(slider(), { key: 'Home' })
    expect(field().value).toBe('200')
    expect(JSON.parse(localStorage.getItem(KEY)!).limitMb).toBe(200)
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it('#549: „Cache leeren“ stays reachable with offline mode off while the store holds data', async () => {
    await offlinePut('recipes', '1', { id: 1, name: 'x'.repeat(300_000) })
    render(<OfflineSettings />)
    await waitFor(() => expect(usage().textContent).toBe('Rezepte 0,3 MB·Bilder 0 MB·Einkaufslisten 0 MB'))

    fireEvent.click(screen.getByRole('button', { name: 'Cache leeren' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Cache leeren?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    expect(await offlineGet('recipes', '1')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Cache leeren' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Cache leeren?' })
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Leeren' })))
    // Empty now, so the row goes with offline mode off.
    await waitFor(() => expect(screen.queryByTestId('offline-usage')).toBeNull())
    expect(await offlineGet('recipes', '1')).toBeUndefined()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cache leeren' })).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(modeSwitch()))
  })

  it('#549: switching off with data in the store keeps usage and „Cache leeren“', async () => {
    enable()
    render(<OfflineSettings />)
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
    // Written behind the page's back, as a background sync would.
    await offlinePut('recipes', '1', { id: 1, name: 'x'.repeat(300_000) })
    fireEvent.click(modeSwitch())
    expect(screen.queryByRole('group', { name: 'Laden' })).toBeNull()
    await waitFor(() => expect(usage().textContent).toBe('Rezepte 0,3 MB·Bilder 0 MB·Einkaufslisten 0 MB'))
    screen.getByRole('button', { name: 'Cache leeren' })
  })
})

describe('Speicher-Limit als Texteingabe', () => {
  const saved = () => JSON.parse(localStorage.getItem(KEY)!).limitMb as number | undefined
  const type = (text: string) => {
    fireEvent.focus(field())
    fireEvent.change(field(), { target: { value: text } })
  }
  const enter = () => fireEvent.keyDown(field(), { key: 'Enter' })

  // The usage read uses IndexedDB (fake-indexeddb needs the real setImmediate), so it settles before timers are
  // faked; only setTimeout is faked, and no waitFor runs while it is.
  async function renderEnabled() {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
    render(<OfflineSettings />)
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  }
  afterEach(() => vi.useRealTimers())

  it('takes a typed value on Enter, rounded to the step, and moves the slider', async () => {
    await renderEnabled()
    expect(field().value).toBe('1000')
    type('1550')
    enter()
    expect(field().value).toBe('1600')
    expect(slider().getAttribute('aria-valuenow')).toBe('1600')
    expect(saved()).toBe(1600)
    expect(slider().getAttribute('aria-valuetext')).toBe('1,6 GB')
  })

  it('takes a typed value on blur, and accepts both ends of the range', async () => {
    await renderEnabled()
    type('1549')
    fireEvent.blur(field())
    expect(saved()).toBe(1500)
    type('200')
    fireEvent.blur(field())
    expect(saved()).toBe(200)
    type('5000')
    enter()
    expect(saved()).toBe(5000)
    expect(slider().getAttribute('aria-valuenow')).toBe('5000')
  })

  it('saves once for Enter followed by blur', async () => {
    await renderEnabled()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    type('1500')
    enter()
    fireEvent.blur(field())
    expect(setItem.mock.calls.filter(([key]) => key === KEY)).toHaveLength(1)
    expect(field().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText('200 MB bis 5 GB')).toBeNull()
    setItem.mockRestore()
  })

  it('accepts only digits', async () => {
    await renderEnabled()
    type('1a5b0c0')
    expect(field().value).toBe('1500')
  })

  it.each(['150', '199', '6000', '', 'abc'])(
    'refuses %j, shows the range and goes back to the last value',
    async (text) => {
      await renderEnabled()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      type(text)
      enter()
      expect(field().getAttribute('aria-invalid')).toBe('true')
      const hint = screen.getByText('200 MB bis 5 GB')
      expect(field().getAttribute('aria-describedby')).toBe(hint.id)
      // Enter during the flash does nothing (it doesn't restart the flash either).
      act(() => {
        vi.advanceTimersByTime(300)
      })
      enter()
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(field().value).toBe('1000')
      expect(field().getAttribute('aria-invalid')).toBeNull()
      expect(screen.getByText('200 MB bis 5 GB')).toBe(hint)
      expect(slider().getAttribute('aria-valuenow')).toBe('1000')
      expect(saved()).toBeUndefined()
    },
  )

  it('refuses on blur too', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('150')
    fireEvent.blur(field())
    expect(field().getAttribute('aria-invalid')).toBe('true')
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(field().value).toBe('1000')
    expect(saved()).toBeUndefined()
  })

  it('selects the restored value while the field keeps focus, so a new try replaces it', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    field().focus()
    type('150')
    enter()
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(field().value).toBe('1000')
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 4])
  })

  it('does not bring the hint back when the slider returns to the old value', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('150')
    enter()
    act(() => {
      vi.advanceTimersByTime(600)
    })
    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    fireEvent.keyDown(slider(), { key: 'ArrowLeft' })
    expect(slider().getAttribute('aria-valuenow')).toBe('1000')
    expect(screen.queryByText('200 MB bis 5 GB')).toBeNull()
  })

  it('keeps what is typed during the flash', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('150')
    enter()
    fireEvent.change(field(), { target: { value: '1500' } })
    expect(screen.queryByText('200 MB bis 5 GB')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(field().value).toBe('1500')
    enter()
    expect(saved()).toBe(1500)
  })

  it('follows the slider, which also hides the hint', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('9')
    enter()
    act(() => {
      vi.advanceTimersByTime(600)
    })
    screen.getByText('200 MB bis 5 GB')
    fireEvent.keyDown(slider(), { key: 'End' })
    expect(field().value).toBe('5000')
    expect(screen.queryByText('200 MB bis 5 GB')).toBeNull()
    expect(field().getAttribute('aria-describedby')).toBeNull()
  })

  it('Escape drops the typed value and the hint', async () => {
    await renderEnabled()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('150')
    enter()
    fireEvent.keyDown(field(), { key: 'Escape' })
    expect(field().value).toBe('1000')
    expect(field().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText('200 MB bis 5 GB')).toBeNull()
    expect(saved()).toBeUndefined()
  })

  it('is hidden while offline mode is off', async () => {
    render(<OfflineSettings />)
    expect(screen.queryByRole('textbox', { name: 'Speicher-Limit in MB' })).toBeNull()
    await settle()
  })
})

describe('Jetzt synchronisieren', () => {
  afterEach(() => vi.restoreAllMocks())

  it('runs the sync and shows when it last ran', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true }))
    const sync = vi.spyOn(foodly.offline, 'sync').mockResolvedValue('done')
    vi.spyOn(foodly.offline, 'syncedAt').mockResolvedValue(undefined)
    render(<OfflineSettings />)
    await waitFor(() => expect(screen.getByTestId('offline-synced').textContent).toBe('Noch nie synchronisiert'))

    vi.spyOn(foodly.offline, 'syncedAt').mockResolvedValue(new Date(2026, 10, 28, 17, 5).getTime())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Jetzt synchronisieren' })))
    expect(sync).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByTestId('offline-synced').textContent).toBe('Zuletzt: 28.11.26, 17:05'))
  })

  it('#549: explains when and in which order it syncs', async () => {
    enable()
    vi.spyOn(foodly.offline, 'syncedAt').mockResolvedValue(undefined)
    render(<OfflineSettings />)
    const help = screen.getByText(/^Foodly gleicht automatisch ab/)
    expect(screen.getByRole('button', { name: 'Jetzt synchronisieren' }).getAttribute('aria-describedby')).toBe(help.id)
    expect(help.textContent).toContain('Zuerst werden deine Änderungen hochgeladen, dann die gespeicherten Rezepte')
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
  })

  it('is hidden while offline mode is off', async () => {
    render(<OfflineSettings />)
    expect(screen.queryByRole('button', { name: 'Jetzt synchronisieren' })).toBeNull()
    await settle()
  })
})

describe('OfflineSettings without IndexedDB', () => {
  // Unstubbed before the outer afterEach clears the store.
  afterEach(() => vi.unstubAllGlobals())

  it('says the store is unavailable and offers no clearing', () => {
    enable()
    vi.stubGlobal('indexedDB', undefined)
    render(<OfflineSettings />)
    expect(usage().textContent).toBe('nicht verfügbar')
    expect(screen.getByRole('button', { name: 'Cache leeren' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('formatMb', () => {
  it('shows MB below 1 GB and GB from there', () => {
    expect(formatMb(0)).toBe('0 MB')
    expect(formatMb(800)).toBe('800 MB')
    expect(formatMb(1000)).toBe('1 GB')
    expect(formatMb(1500)).toBe('1,5 GB')
  })
})

describe('#640: Rezepte und Bilder getrennt, „Nur Bilder löschen“', () => {
  const imagesButton = () => screen.queryByRole('button', { name: 'Nur Bilder löschen' })
  const TITLE = 'Bilder löschen und künftig keine Bilder mehr speichern?'
  const cached = {
    userId: 1,
    recipe: { id: 1, name: 'Suppe', mainImage: null, images: [] },
    lastOpened: 1,
    pinned: false,
    bytes: 0,
  }

  it('shows both parts and no image button while no images are stored', async () => {
    enable()
    await offlinePut('recipes', '1', { id: 1, name: 'x'.repeat(300_000) })
    render(<OfflineSettings />)
    await waitFor(() => expect(screen.getByTestId('offline-usage-recipes').textContent).toBe('Rezepte 0,3 MB'))
    expect(screen.getByTestId('offline-usage-images').textContent).toBe('Bilder 0 MB')
    expect(imagesButton()).toBeNull()
    screen.getByRole('button', { name: 'Cache leeren' })
  })

  it('asks first: cancelling keeps the images and the setting, confirming clears only them and sets „Aus“', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true, images: 'always' }))
    await offlinePut('recipes', '1:1', cached)
    await offlinePutImage('a', { type: 'image/png', data: new ArrayBuffer(200_000) })
    render(<OfflineSettings />)
    await waitFor(() => expect(screen.getByTestId('offline-usage-images').textContent).toBe('Bilder 0,2 MB'))

    fireEvent.click(imagesButton()!)
    const dialog = await screen.findByRole('alertdialog', { name: TITLE })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(await offlineKeys('images')).toEqual(['a'])
    expect(JSON.parse(localStorage.getItem(KEY)!).images).toBe('always')

    fireEvent.click(imagesButton()!)
    const confirm = await screen.findByRole('alertdialog', { name: TITLE })
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Bilder löschen' })))
    await waitFor(() => expect(screen.getByTestId('offline-usage-images').textContent).toBe('Bilder 0 MB'))
    expect(await offlineKeys('images')).toEqual([])
    expect((await offlineGet<typeof cached>('recipes', '1:1'))?.recipe).toEqual(cached.recipe)
    expect(JSON.parse(localStorage.getItem(KEY)!).images).toBe('off')
    const images = screen.getByRole('group', { name: 'Bilder speichern' })
    expect(within(images).getByRole('radio', { name: 'Aus' }).getAttribute('aria-checked')).toBe('true')
    expect(imagesButton()).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cache leeren' })))
  })

  it('„Cache leeren“ still empties everything, images included, and keeps the image setting', async () => {
    localStorage.setItem(KEY, JSON.stringify({ enabled: true, images: 'always' }))
    await offlinePut('recipes', '1:1', cached)
    await offlinePutImage('a', { type: 'image/png', data: new ArrayBuffer(200_000) })
    render(<OfflineSettings />)
    await waitFor(() => expect(imagesButton()).not.toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Cache leeren' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Cache leeren?' })
    await act(async () => fireEvent.click(within(confirm).getByRole('button', { name: 'Leeren' })))
    await waitFor(() => expect(usage().textContent).toBe(EMPTY))
    expect(await offlineKeys('images')).toEqual([])
    expect(await offlineGet('recipes', '1:1')).toBeUndefined()
    expect(JSON.parse(localStorage.getItem(KEY)!).images).toBe('always')
  })
})

describe('#827: Einkaufslisten', () => {
  const row = () => within(screen.getByRole('group', { name: 'Einkaufslisten speichern' }))
  const mode = () =>
    row()
      .getAllByRole('radio')
      .find((r) => r.getAttribute('aria-checked') === 'true')?.textContent
  const keep = () => offlinePut('shopping', '1:4', { userId: 1, list: { id: 4, name: 'x'.repeat(200_000), items: [] } })

  it('offers three modes, „Immer“ by default also for settings stored before', async () => {
    enable()
    render(<OfflineSettings />)
    expect(mode()).toBe('Immer')
    for (const [name, value] of [
      ['Nur WLAN', 'wifi'],
      ['Aus', 'off'],
      ['Immer', 'always'],
    ]) {
      fireEvent.click(row().getByRole('radio', { name }))
      expect(JSON.parse(localStorage.getItem(KEY)!).shoppingLists).toBe(value)
    }
    await settle()
  })

  it('shows their size apart and deletes only them', async () => {
    enable()
    vi.spyOn(foodly.auth, 'session').mockReturnValue({ userId: 1 } as ReturnType<typeof foodly.auth.session>)
    await keep()
    await offlinePut('recipes', '1:1', { name: 'Suppe' })
    await offlinePutImage('a', { type: 'image/png', data: new ArrayBuffer(10) })
    render(<OfflineSettings />)
    await waitFor(() => expect(screen.getByTestId('offline-usage-shopping').textContent).toBe('Einkaufslisten 0,2 MB'))
    fireEvent.click(screen.getByRole('button', { name: 'Nur Einkaufslisten löschen' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    dialog.getByText(/auf dem Server bleiben sie unverändert/)
    fireEvent.click(dialog.getByRole('button', { name: 'Einkaufslisten löschen' }))
    await waitFor(() => expect(screen.getByTestId('offline-usage-shopping').textContent).toBe('Einkaufslisten 0 MB'))
    expect(await offlineKeys('shopping')).toEqual([])
    expect(await offlineKeys('recipes')).toEqual(['1:1'])
    expect(await offlineKeys('images')).toEqual(['a'])
    expect(screen.queryByRole('button', { name: 'Nur Einkaufslisten löschen' })).toBeNull()
    vi.restoreAllMocks()
  })

  it('locks „Aus“ and deleting while ticks wait, and says why', async () => {
    enable()
    await keep()
    const ticks = new Map([[7, true]])
    vi.spyOn(foodly.offline, 'queuedTicks').mockReturnValue(ticks)
    render(<OfflineSettings />)
    const hint = screen.getByText('„Aus“ und Löschen erst nach dem Hochladen möglich (1 Haken wartet).')
    expect(row().getByRole('radio', { name: 'Aus' }).getAttribute('aria-describedby')).toBe(hint.id)
    expect(row().getByRole('radio', { name: 'Immer' }).hasAttribute('aria-describedby')).toBe(false)
    fireEvent.click(row().getByRole('radio', { name: 'Aus' }))
    expect(mode()).toBe('Immer')
    const clear = await screen.findByRole<HTMLButtonElement>('button', { name: 'Nur Einkaufslisten löschen' })
    expect(clear.disabled).toBe(true)
    expect(clear.getAttribute('aria-describedby')).toBe(hint.id)
    vi.restoreAllMocks()
  })
})
