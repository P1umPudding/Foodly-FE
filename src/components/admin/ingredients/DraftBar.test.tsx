// The bar „Änderungsliste“ (#710) on „Freitexte“, against the mock data: counts, Ansehen with removing, Kopieren,
// Herunterladen, Verwerfen, and the clean-up on load.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../../api'
import type { AdminIngredientText, Ingredient } from '../../../api/protocol'
import { DRAFT_STORAGE_KEY, emptyDraft, loadDraft, toJson, type CatalogDraftV1 } from '../../../admin/catalogDraft'
import textsData from '../../../mocks/data/adminIngredientTexts.json'
import { setViewport } from '../../../test/viewport'
import { downloadName } from './DraftBar'
import { TextsView } from './TextsView'

const texts = textsData as AdminIngredientText[]

vi.mock('../../../catalog/CatalogProvider', async () => {
  const data = (await import('../../../mocks/data/ingredients.json')).default as unknown as Ingredient[]
  const byId = Object.fromEntries(data.map((i) => [i.id, i]))
  return { useIngredients: () => ({ byId, status: 'ready', retry: () => {} }) }
})
vi.mock('../../../hooks/useOffline', () => ({ useOffline: () => true }))
vi.mock('@postxl/ui-components', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@postxl/ui-components')>()
  return { ...actual, toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }
})

const DRAFT: CatalogDraftV1 = {
  ...emptyDraft('2026-12-17T10:00:00Z'),
  newEntries: [{ name: 'Tahin', plural: null, category: 'gewuerze', aliases: ['Tahina'] }],
  newAliases: [{ ingredient: 'Zwiebel', alias: 'Zwibeln' }],
  links: [{ key: 'zwibeln', ingredient: 'Zwiebel', displayName: 'Zwibeln', suffix: null }],
  ignored: ['salz und pfeffer'],
}
const seed = (d: CatalogDraftV1) => localStorage.setItem(DRAFT_STORAGE_KEY, toJson(d))

const view = () =>
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/admin?tab=ingredients']}>
      <TooltipProvider>
        <TextsView />
      </TooltipProvider>
    </MemoryRouter>,
  )
// hidden: the bar is aria-hidden behind an open dialog, and its counts still change there.
const bar = () => screen.findByRole('region', { name: 'Änderungsliste', hidden: true })

// jsdom has neither; defined once so the download test can spy on them.
URL.createObjectURL ??= () => ''
URL.revokeObjectURL ??= () => {}

beforeEach(() => {
  setViewport(1200)
  vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(toast).mockClear()
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.success).mockClear()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('Änderungsliste', () => {
  it('is hidden while the draft is empty and counts what an action adds', async () => {
    view()
    await screen.findByRole('table', { name: 'Freitext-Gruppen' })
    expect(screen.queryByRole('region', { name: 'Änderungsliste' })).toBeNull()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Aktionen für „Zwiebeln“' }), {
      button: 0,
      ctrlKey: false,
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Übernehmen' }))
    // Every spelling but „2 Zwiebeln“ (amount): 29 − 4 lines, 26 − 4 recipes.
    expect((await bar()).textContent).toContain(
      'Änderungsliste: 0 neue Einträge, 0 Synonyme, 25 Zeilen in bis zu 22 Rezepten',
    )
    expect((await bar()).textContent).toContain('nur auf diesem Gerät')
  })

  it('„Ansehen“ lists every point; removing one updates the counts', async () => {
    seed(DRAFT)
    view()
    expect((await bar()).textContent).toContain('1 neuer Eintrag, 2 Synonyme, 2 Zeilen in bis zu 2 Rezepten')
    fireEvent.click(within(await bar()).getByRole('button', { name: 'Ansehen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Änderungsliste' })
    expect(within(dialog).getByText(/Katalog-Änderungsliste umsetzen/)).toBeTruthy()
    const items = (name: string) =>
      within(within(dialog).getByRole('list', { name: new RegExp(`^${name}`) }))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    expect(items('Neue Einträge')).toEqual(['Tahin · Gewürze'])
    expect(items('Neue Synonyme')).toEqual(['„Tahina“ → Tahin', '„Zwibeln“ → Zwiebel'])
    expect(items('Verknüpfungen')).toEqual(['„Zwibeln“ → Zwiebel (als „Zwibeln“)'])
    expect(items('Ignoriert')).toEqual(['„Salz und  Pfeffer“'])

    fireEvent.click(within(dialog).getByRole('button', { name: '„Tahina“ → Tahin entfernen' }))
    expect((await bar()).textContent).toContain('1 neuer Eintrag, 1 Synonym, 2 Zeilen')
    expect(loadDraft().newEntries[0].aliases).toEqual([])
    // The focus goes on to the next point.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: '„Zwibeln“ → Zwiebel entfernen' }),
      ),
    )
    fireEvent.click(within(dialog).getByRole('button', { name: '„Salz und Pfeffer“ entfernen' }))
    expect(loadDraft().ignored).toEqual([])
  })

  it('„Kopieren“ writes the JSON, „Herunterladen“ saves it with the date', async () => {
    seed(DRAFT)
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    let blob: Blob | null = null
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob
      return 'blob:draft'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let anchor: HTMLAnchorElement | null = null
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      anchor = this
    })
    view()

    fireEvent.click(within(await bar()).getByRole('button', { name: 'Kopieren' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(toJson(DRAFT)))
    expect(toast.success).toHaveBeenCalledWith('Änderungsliste kopiert')

    fireEvent.click(within(await bar()).getByRole('button', { name: 'Herunterladen' }))
    expect(anchor!.download).toBe(downloadName(new Date()))
    expect(anchor!.href).toBe('blob:draft')
    expect(await blob!.text()).toBe(toJson(DRAFT))
    expect(downloadName(new Date(2026, 11, 7))).toBe('foodly-katalog-aenderungen-2026-12-07.json')
  })

  it('says so when copying fails', async () => {
    seed(DRAFT)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
    view()
    fireEvent.click(within(await bar()).getByRole('button', { name: 'Kopieren' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Kopieren hat nicht geklappt', {
        description: '„Herunterladen“ geht immer.',
      }),
    )
  })

  it('offers no download in the app shell, whose web view runs none', async () => {
    seed(DRAFT)
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true, getPlatform: () => 'android' })
    view()
    expect(within(await bar()).queryByRole('button', { name: 'Herunterladen' })).toBeNull()
    expect(within(await bar()).getByRole('button', { name: 'Kopieren' })).toBeTruthy()
  })

  it('emptied in „Ansehen“, the focus goes to the switch when the dialog closes', async () => {
    seed({ ...emptyDraft(), ignored: ['salz und pfeffer'] })
    view()
    fireEvent.click(within(await bar()).getByRole('button', { name: 'Ansehen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Änderungsliste' })
    fireEvent.click(within(dialog).getByRole('button', { name: '„Salz und Pfeffer“ entfernen' }))
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Schließen' })))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Erledigte ausblenden' })),
    )
  })

  it('stays when every text is linked, and „Verwerfen“ leaves the focus on the empty state', async () => {
    vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue([])
    seed(DRAFT)
    view()
    // The links and the ignored text are gone with their keys; the new entry and synonyms wait for „Verwerfen“.
    expect((await bar()).textContent).toContain('1 neuer Eintrag, 2 Synonyme, 0 Zeilen')
    fireEvent.click(within(await bar()).getByRole('button', { name: 'Verwerfen' }))
    fireEvent.click(
      within(await screen.findByRole('alertdialog', { name: 'Änderungsliste verwerfen?' })).getByRole('button', {
        name: 'Verwerfen',
      }),
    )
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Änderungsliste' })).toBeNull())
    await waitFor(() =>
      expect(document.activeElement?.textContent).toContain('Keine Freitext-Zutaten – alles ist verknüpft.'),
    )
  })

  it('„Verwerfen“ empties the list after confirming, and the bar goes', async () => {
    seed(DRAFT)
    view()
    fireEvent.click(within(await bar()).getByRole('button', { name: 'Verwerfen' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Änderungsliste verwerfen?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Abbrechen' }))
    expect(loadDraft().links).toHaveLength(1)

    fireEvent.click(within(await bar()).getByRole('button', { name: 'Verwerfen' }))
    fireEvent.click(
      within(await screen.findByRole('alertdialog', { name: 'Änderungsliste verwerfen?' })).getByRole('button', {
        name: 'Verwerfen',
      }),
    )
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Änderungsliste' })).toBeNull())
    const d = loadDraft()
    expect([d.newEntries, d.newAliases, d.links, d.ignored]).toEqual([[], [], [], []])
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Erledigte ausblenden' })),
    )
  })

  it('drops points whose key is gone on load and says how many', async () => {
    seed({
      ...DRAFT,
      links: [...DRAFT.links, { key: 'gibt es nicht mehr', ingredient: 'Zwiebel', displayName: null, suffix: null }],
      ignored: [...DRAFT.ignored, 'auch weg'],
    })
    view()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('2 Punkte waren schon erledigt und wurden entfernt.'))
    expect(loadDraft().links.map((l) => l.key)).toEqual(['zwibeln'])
    expect(loadDraft().ignored).toEqual(['salz und pfeffer'])
  })

  it('says nothing when nothing is gone', async () => {
    seed(DRAFT)
    view()
    await bar()
    expect(toast).not.toHaveBeenCalled()
  })
})
