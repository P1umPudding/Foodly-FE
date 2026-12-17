// The actions of „Freitexte“ (#708) against the mock data and the mock catalog: every one lands in the stored draft.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider, toast } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../../../api'
import type { AdminIngredientText, Ingredient } from '../../../api/protocol'
import { DRAFT_STORAGE_KEY, loadDraft } from '../../../admin/catalogDraft'
import { groupIngredientTexts } from '../../../admin/ingredientGrouping'
import textsData from '../../../mocks/data/adminIngredientTexts.json'
import ingredientsData from '../../../mocks/data/ingredients.json'
import { setViewport } from '../../../test/viewport'
import { takeAction } from './GroupActions'
import { prefill } from './NewEntryDialog'
import { TextsView } from './TextsView'

const texts = textsData as AdminIngredientText[]
const catalog = ingredientsData as unknown as Ingredient[]

vi.mock('../../../catalog/CatalogProvider', async () => {
  const data = (await import('../../../mocks/data/ingredients.json')).default as unknown as Ingredient[]
  const byId = Object.fromEntries(data.map((i) => [i.id, i]))
  return { useIngredients: () => ({ byId, status: 'ready', retry: () => {} }) }
})
vi.mock('../../../hooks/useOffline', () => ({ useOffline: () => true }))
vi.mock('@postxl/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@postxl/ui-components')>()),
  toast: vi.fn(),
}))

const view = () =>
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/admin?tab=ingredients']}>
      <TooltipProvider>
        <TextsView />
      </TooltipProvider>
    </MemoryRouter>,
  )

const keysOf = (lead: string) =>
  groupIngredientTexts(texts, catalog)
    .find((g) => g.lead.text === lead)!
    .members.map((m) => m.key)
const groupRow = async (lead: string) => {
  const table = await screen.findByRole('table', { name: 'Freitext-Gruppen' })
  return within(table)
    .queryAllByRole('row')
    .find((r) => r.querySelector('td span.font-medium')?.textContent === lead)
}
const choose = async (lead: string, item: string) => {
  await groupRow(lead)
  fireEvent.pointerDown(screen.getByRole('button', { name: `Aktionen für „${lead.replace(/\s+/g, ' ')}“` }), {
    button: 0,
    ctrlKey: false,
  })
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}
const stored = () => loadDraft()

beforeEach(() => {
  setViewport(1200)
  vi.spyOn(foodly.admin, 'ingredientTexts').mockResolvedValue(texts)
})
afterEach(() => {
  vi.mocked(toast).mockClear()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('helpers', () => {
  it('takes a sure suggestion directly, asks for an unsure one, opens the dialog for a new one', () => {
    const groups = groupIngredientTexts(texts, catalog)
    const by = (lead: string) => groups.find((g) => g.lead.text === lead)!
    expect(takeAction(by('Zwiebeln'))).toEqual({ kind: 'take', ingredientName: 'Zwiebel' })
    expect(takeAction(by('Salz und  Pfeffer'))).toEqual({
      kind: 'assign',
      initialName: 'Salz',
      saveAliasDefault: false,
    })
    expect(takeAction(by('Tahin'))).toEqual({ kind: 'new' })
  })

  it('fills a new entry from the group, synonyms only where free', () => {
    const tahin = groupIngredientTexts(texts, catalog).find((g) => g.lead.text === 'Tahin')!
    expect(prefill(tahin, catalog, loadDraft())).toEqual({ name: 'Tahin', plural: '', aliases: ['Tahina'] })
  })
})

describe('Freitexte actions', () => {
  it('„Übernehmen“ of a sure suggestion links every spelling without an amount, no synonym', async () => {
    view()
    await choose('Zwiebeln', 'Übernehmen')
    const draft = stored()
    const linked = keysOf('Zwiebeln').filter((k) => k !== '2 zwiebeln')
    expect(draft.links.map((l) => l.key).sort()).toEqual([...linked].sort())
    expect(draft.links.every((l) => l.ingredient === 'Zwiebel' && l.displayName === null)).toBe(true)
    expect(draft.newAliases).toEqual([])
    // „2 Zwiebeln“ stays open, so the group does too; its spellings say which are in the list.
    fireEvent.click(screen.getByRole('button', { name: 'Schreibweisen von „Zwiebeln“' }))
    const members = within(screen.getByRole('list', { name: 'Schreibweisen' })).getAllByRole('listitem')
    expect(members.filter((m) => m.textContent?.includes('in Liste'))).toHaveLength(linked.length)
  })

  it('„Zuordnen zu …“ stores the synonym with the box ticked, only the links without', async () => {
    view()
    await choose('Haushaltszwiebeln', 'Zuordnen zu …')
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Zutat' }), { target: { value: 'Zwieb' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Zwiebel' }))
    const box = within(dialog).getByRole('checkbox', { name: '„Haushaltszwiebel“ als Synonym speichern' })
    expect((box as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zuordnen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stored().newAliases).toEqual([{ ingredient: 'Zwiebel', alias: 'Haushaltszwiebel' }])
    expect(stored().links).toEqual([
      { key: 'haushaltszwiebeln', ingredient: 'Zwiebel', displayName: 'Haushaltszwiebel', suffix: null },
    ])

    localStorage.removeItem(DRAFT_STORAGE_KEY)
    fireEvent.click(screen.getByRole('switch'))
    await choose('Lauchzwiebeln', 'Zuordnen zu …')
    dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Zutat' }), { target: { value: 'Rote' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Rote Zwiebel' }))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /als Synonym speichern/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zuordnen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stored().newAliases).toEqual([{ ingredient: 'Zwiebel', alias: 'Haushaltszwiebel' }])
    expect(stored().links.find((l) => l.key === 'lauchzwiebeln')).toEqual({
      key: 'lauchzwiebeln',
      ingredient: 'Rote Zwiebel',
      displayName: null,
      suffix: null,
    })
  })

  it('asks about the synonym for an unsure suggestion, unticked; none for a spelling the target has', async () => {
    view()
    await choose('Lauchzwiebeln', 'Übernehmen')
    let dialog = await screen.findByRole('dialog')
    expect((within(dialog).getByRole('combobox', { name: 'Zutat' }) as HTMLInputElement).value).toBe('Frühlingszwiebel')
    const box = within(dialog).getByRole('checkbox', { name: '„Lauchzwiebeln“ als Synonym speichern' })
    expect((box as HTMLInputElement).checked).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // „Salz und Pfeffer“: the core „Salz“ is the target's name, so there is nothing to store.
    await choose('Salz und  Pfeffer', 'Übernehmen')
    dialog = await screen.findByRole('dialog')
    expect((within(dialog).getByRole('combobox', { name: 'Zutat' }) as HTMLInputElement).value).toBe('Salz')
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
  })

  it('a taken name in „Neuer Eintrag“ is a field error with „Stattdessen zu … zuordnen“', async () => {
    view()
    await choose('Kichererbsen', 'Neuer Eintrag')
    let dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'zwiebeln' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'In die Liste' }))
    expect(within(dialog).getByText('„zwiebeln“ gibt es schon (Plural von Zwiebel).')).toBeTruthy()
    expect(within(dialog).getByText('Wähle eine Kategorie.')).toBeTruthy()
    expect(stored().newEntries).toEqual([])

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stattdessen zu Zwiebel zuordnen' }))
    dialog = await screen.findByRole('dialog', { name: 'Zuordnen' })
    expect((within(dialog).getByRole('combobox', { name: 'Zutat' }) as HTMLInputElement).value).toBe('Zwiebel')
  })

  it('„Neuer Eintrag“ adds the entry with its synonyms and links the group to it', async () => {
    view()
    await choose('Tahin', 'Neuer Eintrag')
    const dialog = await screen.findByRole('dialog')
    expect(within(within(dialog).getByRole('list', { name: 'Synonyme' })).getAllByRole('listitem')).toHaveLength(1)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Synonyme' }), { target: { value: 'Sesammus' } })
    fireEvent.keyDown(within(dialog).getByRole('textbox', { name: 'Synonyme' }), { key: 'Enter' })
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Kategorie' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Saucen & Würzmittel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'In die Liste' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stored().newEntries).toEqual([
      { name: 'Tahin', plural: null, category: 'saucen_wuerzmittel', aliases: ['Tahina', 'Sesammus'] },
    ])
    expect(stored().links.map((l) => [l.key, l.ingredient, l.displayName])).toEqual([
      ['tahin', 'Tahin', null],
      ['tahina', 'Tahin', null],
    ])
  })

  it('„Ignorieren“ marks the group; the draft outlives a reload, done groups hide by default', async () => {
    const { unmount } = view()
    await choose('Salz und  Pfeffer', 'Ignorieren')
    expect(stored().ignored).toEqual(['salz und pfeffer'])
    expect(await groupRow('Salz und  Pfeffer')).toBeUndefined()
    unmount()

    view()
    expect(await groupRow('Salz und  Pfeffer')).toBeUndefined()
    fireEvent.click(screen.getByRole('switch', { name: 'Erledigte ausblenden' }))
    const row = (await groupRow('Salz und  Pfeffer'))!
    expect(within(row).getByText('ignoriert')).toBeTruthy()
  })

  it('says what an action did and moves the focus to the switch when the row goes', async () => {
    view()
    await choose('Salz und  Pfeffer', 'Ignorieren')
    expect(toast).toHaveBeenCalledWith('„Salz und  Pfeffer“ ignoriert.')
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Erledigte ausblenden' })),
    )
  })

  it('says so when every spelling has an amount and nothing could be linked', async () => {
    view()
    await choose('Prise Muskat', 'Zuordnen zu …')
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Zutat' }), { target: { value: 'Salz' } })
    fireEvent.click(within(dialog).getByRole('option', { name: 'Salz' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zuordnen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stored().links).toEqual([])
    expect(toast).toHaveBeenCalledWith('Nichts verknüpft: Jede Schreibweise enthält eine Menge.')
  })

  it('closes only the open suggestion list on Escape, offers no free text', async () => {
    view()
    await choose('Haushaltszwiebeln', 'Zuordnen zu …')
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('combobox', { name: 'Zutat' })
    fireEvent.change(field, { target: { value: 'Zwieb' } })
    expect(within(dialog).queryByRole('option', { name: /als Freitext/ })).toBeNull()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBe(dialog)
  })

  it('links to a new entry of the draft, chosen from the list or typed in any spelling', async () => {
    view()
    await choose('Tahin', 'Neuer Eintrag')
    let dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Kategorie' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Saucen & Würzmittel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'In die Liste' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    await choose('Rote Linsen', 'Zuordnen zu …')
    dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tahin' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zuordnen' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stored().links.find((l) => l.key === 'rote linsen')?.ingredient).toBe('Tahin')

    await choose('Prise Muskat', 'Zuordnen zu …')
    dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('combobox', { name: 'Zutat' })
    fireEvent.change(field, { target: { value: 'tahina' } })
    fireEvent.blur(field)
    expect(within(dialog).getByRole('button', { name: 'Tahin' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('offers „Stattdessen zuordnen“ for a taken plural too; editing a field clears its error', async () => {
    view()
    await choose('Kichererbsen', 'Neuer Eintrag')
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Plural (optional)' }), {
      target: { value: 'Kartoffeln' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'In die Liste' }))
    expect(within(dialog).getByText('„Kartoffeln“ gibt es schon (Plural von Kartoffel).')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Stattdessen zu Kartoffel zuordnen' })).toBeTruthy()
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Plural (optional)' }), {
      target: { value: 'Kichererbsen' },
    })
    expect(within(dialog).queryByText(/gibt es schon/)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Stattdessen/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Kategorie' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Hülsenfrüchte' }))
    expect(within(dialog).queryByText('Wähle eine Kategorie.')).toBeNull()
  })
})

describe('Auftrennen and Verschieben (#709)', () => {
  const cells = async (lead: string) =>
    [...(await groupRow(lead))!.querySelectorAll('td')].slice(1, 3).map((td) => td.textContent)
  const memberMenu = async (lead: string, member: string, item: string) => {
    await groupRow(lead)
    const expand = screen.getByRole('button', { name: `Schreibweisen von „${lead}“` })
    if (expand.getAttribute('aria-expanded') !== 'true') fireEvent.click(expand)
    fireEvent.pointerDown(screen.getByRole('button', { name: `Aktionen für die Schreibweise „${member}“` }), {
      button: 0,
      ctrlKey: false,
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: item }))
  }
  const moveTo = async (search: string, lead: string) => {
    const dialog = await screen.findByRole('dialog', { name: 'Verschieben' })
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Gruppe' }), { target: { value: search } })
    fireEvent.click(within(dialog).getByRole('option', { name: new RegExp(`^${lead}`) }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verschieben' }))
  }

  it('„Auftrennen“ makes a group of its own; „Übernehmen“ there links only its key', async () => {
    view()
    expect(await cells('Zwiebeln')).toEqual(['29', 'bis zu 26'])
    await memberMenu('Zwiebeln', 'Zwiebel', 'Auftrennen')
    expect(toast).toHaveBeenCalledWith('„Zwiebel“ ist jetzt eine eigene Gruppe.')
    expect(await cells('Zwiebeln')).toEqual(['26', 'bis zu 23'])
    expect(await cells('Zwiebel')).toEqual(['3', '3'])
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „Zwiebel“' })),
    )

    await choose('Zwiebel', 'Übernehmen')
    expect(stored().links.map((l) => l.key)).toEqual(['zwiebel'])
  })

  it('„Verschieben“ changes both groups and their sums, also for a group of one spelling', async () => {
    view()
    await memberMenu('Zwiebeln', 'Zwibeln', 'Verschieben …')
    await moveTo('haushalt', 'Haushaltszwiebeln')
    expect(toast).toHaveBeenCalledWith('„Zwibeln“ nach „Haushaltszwiebeln“ verschoben.')
    expect(await cells('Zwiebeln')).toEqual(['27', 'bis zu 24'])
    expect(await cells('Haushaltszwiebeln')).toEqual(['5', 'bis zu 4'])
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Aktionen für „Haushaltszwiebeln“' })),
    )

    await choose('Lauchzwiebeln', 'Verschieben …')
    await moveTo('zwiebeln', 'Zwiebeln')
    expect(await groupRow('Lauchzwiebeln')).toBeUndefined()
    expect(await cells('Zwiebeln')).toEqual(['29', 'bis zu 26'])
  })

  it('a move needs a group from the list; its own group is not offered', async () => {
    view()
    await memberMenu('Zwiebeln', 'Zwibeln', 'Verschieben …')
    const dialog = await screen.findByRole('dialog', { name: 'Verschieben' })
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Gruppe' }), { target: { value: 'zwiebeln' } })
    expect(within(dialog).queryByRole('option', { name: /^Zwiebeln ·/ })).toBeNull()
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Gruppe' }), { target: { value: 'gibt es nicht' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verschieben' }))
    expect(within(dialog).getByText('Wähle eine Gruppe aus der Liste.')).toBeTruthy()
  })

  it('a partly done group acts on its open spellings only; a cancelled move gives the focus back', async () => {
    view()
    await memberMenu('Zwiebeln', 'Zwiebel', 'Auftrennen')
    await choose('Zwiebel', 'Übernehmen')
    await memberMenu('Zwiebeln', 'Zwibeln', 'Verschieben …')
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Verschieben' })).getByRole('button', { name: 'Abbrechen' }),
    )
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Aktionen für die Schreibweise „Zwibeln“' }),
      ),
    )
    // Together again, as after a reload: „Ignorieren“ leaves the linked „Zwiebel“ as it is.
    fireEvent.click(screen.getByRole('switch', { name: 'Erledigte ausblenden' }))
    await choose('Zwiebel', 'Verschieben …')
    await moveTo('zwiebeln', 'Zwiebeln')
    expect(within((await groupRow('Zwiebeln'))!).getByText('teilweise')).toBeTruthy()
    await choose('Zwiebeln', 'Ignorieren')
    expect(stored().links.map((l) => l.key)).toEqual(['zwiebel'])
    expect(stored().ignored).not.toContain('zwiebel')
    expect(stored().ignored).toContain('zwibeln')
  })

  it('after a reload split spellings are together again, linked keys stay done, the group is partly done', async () => {
    const { unmount } = view()
    await memberMenu('Zwiebeln', 'Zwiebel', 'Auftrennen')
    await choose('Zwiebel', 'Übernehmen')
    unmount()

    view()
    const row = (await groupRow('Zwiebeln'))!
    expect(await cells('Zwiebeln')).toEqual(['29', 'bis zu 26'])
    expect(within(row).getByText('teilweise')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Schreibweisen von „Zwiebeln“' }))
    const members = within(screen.getByRole('list', { name: 'Schreibweisen' })).getAllByRole('listitem')
    expect(members.filter((m) => m.textContent?.includes('in Liste')).map((m) => m.textContent)).toEqual([
      expect.stringMatching(/^Zwiebel ·/),
    ])
  })
})
