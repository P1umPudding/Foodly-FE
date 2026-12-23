import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { foodly } from '../../api'
import type { Recipe } from '../../api/protocol'
import type { exportRecipes as ExportRecipes, ExportResult } from '../../export/exportRecipes'
import { recipe } from '../../export/testRecipes'
import { setViewport } from '../../test/viewport'
import { ExportRecipesDialog } from './ExportRecipesDialog'

vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => 1,
  useTags: () => ({ byId: {} }),
  useIngredients: () => ({ byId: {} }),
}))
const exporter = vi.hoisted(() => ({ run: vi.fn<typeof ExportRecipes>() }))
vi.mock('../../export/exportRecipes', () => ({ exportRecipes: exporter.run }))
const saveFile = vi.hoisted(() =>
  vi.fn<(file: Blob, name: string, title: string, signal: AbortSignal) => Promise<boolean>>(),
)
vi.mock('../../lib/saveFile', () => ({ saveFile }))
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }))
vi.mock('@postxl/ui-components', async (original) => ({ ...(await original<object>()), toast }))

const list = [
  recipe({ id: 1, name: 'Apfelkuchen', owner: 1, tags: [] }),
  recipe({ id: 2, name: 'Brot', owner: 9, tags: [] }),
  recipe({ id: 3, name: 'Curry', owner: 1, tags: [] }),
]
const file = new Blob(['x'])
const result = (over: Partial<ExportResult> = {}): ExportResult => ({
  file,
  name: 'a.zip',
  recipes: 2,
  skippedRecipes: 0,
  missingImages: 0,
  ...over,
})
const options = () => exporter.run.mock.calls[0][0]
const exportButton = () => screen.getByRole('button', { name: 'Exportieren' })

let online = true
beforeEach(() => {
  setViewport(1200)
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(foodly, 'listRecipesForExport').mockResolvedValue(list)
  exporter.run.mockReset().mockResolvedValue(result())
  saveFile.mockReset().mockResolvedValue(true)
  toast.success.mockClear()
  toast.warning.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

function open(preselected?: Recipe) {
  const onClose = vi.fn()
  render(
    <TooltipProvider>
      <ExportRecipesDialog recipe={preselected} onClose={onClose} />
    </TooltipProvider>,
  )
  return onClose
}

describe('ExportRecipesDialog', () => {
  it('exports the own recipes with images in the Foodly format by default', async () => {
    const onClose = open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(options()).toMatchObject({ ids: [1, 3], format: 'foodly', images: true, userId: 1 })
    expect(saveFile).toHaveBeenCalledWith(file, 'a.zip', 'Rezepte exportieren', options().signal)
    expect(toast.success).toHaveBeenCalledWith('2 Rezepte exportiert')
  })

  it('takes the shared ones too, without images, as schema.org', async () => {
    open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(screen.getByRole('radio', { name: 'Mit geteilten' }))
    screen.getByText('3 Rezepte')
    fireEvent.click(screen.getByRole('switch', { name: 'Bilder mit exportieren' }))
    fireEvent.click(screen.getByRole('radio', { name: 'schema.org' }))
    fireEvent.click(exportButton())
    await waitFor(() => expect(exporter.run).toHaveBeenCalled())
    expect(options()).toMatchObject({ ids: [1, 2, 3], format: 'schema', images: false })
  })

  it('picks certain recipes with search, „Alle“ and „Keine“', async () => {
    open()
    fireEvent.click(screen.getByRole('radio', { name: 'Bestimmte' }))
    const recipes = within(await screen.findByRole('group', { name: 'Rezepte' }))
    expect(recipes.getAllByRole('checkbox')).toHaveLength(3)
    expect(exportButton().getAttribute('aria-disabled')).toBe('true')
    screen.getByText('Wähle mindestens ein Rezept.')

    fireEvent.click(screen.getByRole('button', { name: 'Alle' }))
    screen.getByText('3 ausgewählt')
    fireEvent.click(screen.getByRole('button', { name: 'Keine' }))
    screen.getByText('0 ausgewählt')
    fireEvent.click(recipes.getByRole('checkbox', { name: 'Curry' }))

    // With a search „Alle“ adds its hits only.
    fireEvent.change(screen.getByRole('textbox', { name: 'Rezept suchen' }), { target: { value: 'brot' } })
    await waitFor(() => expect(recipes.getAllByRole('checkbox')).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Alle' }))
    fireEvent.click(exportButton())
    await waitFor(() => expect(exporter.run).toHaveBeenCalled())
    expect(options().ids).toEqual([3, 2])
  })

  it('from a recipe: only that one is picked, also before the list has loaded', async () => {
    vi.spyOn(foodly, 'listRecipesForExport').mockReturnValue(new Promise(() => {}))
    open(list[1])
    fireEvent.click(exportButton())
    await waitFor(() => expect(exporter.run).toHaveBeenCalled())
    expect(options().ids).toEqual([2])
  })

  it('from a recipe: lists it first', async () => {
    open(list[1])
    const recipes = within(await screen.findByRole('group', { name: 'Rezepte' }))
    expect(recipes.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).checked)).toEqual([
      true,
      false,
      false,
    ])
    expect(recipes.getAllByText(/Apfelkuchen|Brot|Curry/)[0].textContent).toBe('Brot')
  })

  it('shows the progress; „Abbrechen“ stops the export and returns to the form', async () => {
    exporter.run.mockReturnValue(new Promise(() => {}))
    const onClose = open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    act(() => options().onProgress({ phase: 'recipes', done: 12, total: 40 }))
    screen.getByText('12 von 40 Rezepten')
    act(() => options().onProgress({ phase: 'images', done: 3, total: 25 }))
    screen.getByText('3 von 25 Bildern')

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(options().signal.aborted).toBe(true)
    expect(exportButton()).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    expect(saveFile).not.toHaveBeenCalled()
  })

  it('can still be cancelled while the file is saved', async () => {
    saveFile.mockReturnValue(new Promise(() => {}))
    open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    await screen.findByText('Datei wird gespeichert …')
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(saveFile.mock.calls[0][3].aborted).toBe(true)
    expect(exportButton()).toBeTruthy()
  })

  it('reports nothing and stays open when the share sheet was closed', async () => {
    saveFile.mockResolvedValue(false)
    const onClose = open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    await waitFor(() => expect(saveFile).toHaveBeenCalled())
    await waitFor(() => expect(exportButton()).toBeTruthy())
    expect(onClose).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('names what is missing in the file', async () => {
    exporter.run.mockResolvedValue(result({ recipes: 1, skippedRecipes: 1, missingImages: 2 }))
    open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('1 Rezept exportiert', {
        description: '1 Rezept ohne Zugriff übersprungen, 2 Bilder nicht gefunden.',
      }),
    )
  })

  it('stays open with the error when it fails', async () => {
    exporter.run.mockRejectedValue(new Error('Kaputt'))
    const onClose = open()
    await screen.findByText('2 Rezepte')
    fireEvent.click(exportButton())
    expect((await screen.findByRole('alert')).textContent).toBe('Kaputt')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('needs the network, also with offline mode off', async () => {
    online = false
    open(list[0])
    screen.getByText('Exportieren geht nur mit Internetverbindung.')
    fireEvent.click(exportButton())
    expect(exporter.run).not.toHaveBeenCalled()

    online = true
    act(() => void window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(exportButton().getAttribute('aria-disabled')).toBeNull())
  })

  it('is a bottom sheet on the phone', async () => {
    setViewport(390)
    open()
    await screen.findByText('2 Rezepte')
    expect(screen.getByRole('button', { name: 'Schließen' })).toBeTruthy()
  })
})
