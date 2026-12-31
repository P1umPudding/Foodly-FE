import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ApiError, foodly } from '../api'
import { NetworkError } from '../api/http'
import type { PublicRecipe } from '../api/protocol'
import { ThemeProvider } from '../theme/ThemeProvider'
import { setViewport } from '../test/viewport'

const line = { amountPrefix: null, ingredient: null, unit: null, text: null, displayName: null }
const RECIPE: PublicRecipe = {
  name: 'Ofengemüse',
  author: { displayName: 'Anna' },
  tags: ['vegan'],
  source: 'https://example.com/ofen',
  workMinutes: 15,
  overallMinutes: 45,
  sizeNumber: 2,
  sizeText: '{Portionen}',
  sizeNote: null,
  notes: ['Schmeckt auch kalt'],
  mainImage: { id: 3, hash: 'ab12', name: null },
  images: [{ id: 4, hash: 'cd34', name: null }],
  sections: [
    {
      id: 1,
      name: null,
      ingredients: [{ ...line, id: 1, amount: '3', ingredient: { id: 9, name: 'Karotte' } }],
      steps: ['Mit {Salz} mischen', '20 Minuten backen'],
    },
  ],
  updatedAt: null,
}

function open(path = '/r/tok') {
  return render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false} initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('public recipe view (#516)', () => {
  beforeEach(() => setViewport(1280))
  afterEach(() => vi.restoreAllMocks())

  it('shows title, pictures, ingredients and steps without loading anything that needs a session', async () => {
    const read = vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(RECIPE)
    const me = vi.spyOn(foodly, 'me')
    const tags = vi.spyOn(foodly, 'listTags')
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })).toBeTruthy()
    expect(read).toHaveBeenCalledWith('tok')
    expect(screen.getByText('Mit Foodly geteilt von Anna')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Anmelden' })?.getAttribute('href')).toBe('/login')
    expect(screen.getByRole('button', { name: 'Foto groß ansehen' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Fotos' })).toBeTruthy()
    expect(screen.getByText('Karotte')).toBeTruthy()
    // Tags read as their names although no catalog is loaded.
    expect(screen.getByText('Portionen')).toBeTruthy()
    expect(screen.getByText(/Mit Salz mischen/)).toBeTruthy()
    expect(screen.getByText('vegan')).toBeTruthy()
    expect(screen.getByText('Schmeckt auch kalt')).toBeTruthy()
    expect(me).not.toHaveBeenCalled()
    expect(tags).not.toHaveBeenCalled()
  })

  it('has no nutrition, also when an older server sends some (#972)', async () => {
    const old = { ...RECIPE, nutrition: { kcal: 300, fat: 10, carbs: 40, protein: 8 } }
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(old)
    open()
    await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })
    expect(screen.queryByText('Nährwerte')).toBeNull()
  })

  it('leaves out everything of the signed-in page, timers included', async () => {
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(RECIPE)
    open()
    await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })
    expect(screen.getByText('20 Minuten backen')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Timer|Teilen|Bewert|Bearbeiten|Aktionen/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /Kochen|Bearbeiten/ })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Kommentare|Notiz/ })).toBeNull()
    expect(screen.queryByRole('navigation')).toBeNull()
  })

  it('shows the plural the answer brings, by the same rule as the app (#896)', async () => {
    const karotte = { id: 9, name: 'Karotte', plural: 'Karotten', weightPlural: true }
    const gurke = { id: 10, name: 'Gurke', plural: 'Gurken', weightPlural: false }
    const mehl = { id: 11, name: 'Mehl', plural: null, weightPlural: null }
    const ingredients = [
      { ...line, id: 1, amount: '3', ingredient: karotte },
      { ...line, id: 2, amount: '1', ingredient: karotte },
      { ...line, id: 3, amount: '200', unit: 'g', ingredient: karotte },
      { ...line, id: 4, amount: '200', unit: 'g', ingredient: gurke },
      { ...line, id: 5, amount: '3', ingredient: mehl },
      { ...line, id: 6, amount: '3', ingredient: karotte, displayName: 'Möhre' },
    ]
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue({
      ...RECIPE,
      sections: [{ ...RECIPE.sections[0], ingredients }],
    })
    open()
    await screen.findByText('Mehl')
    const rows = () => screen.getAllByRole('row').map((r) => r.textContent)
    expect(rows()).toEqual(['3Karotten', '1Karotte', '200 gKarotten', '200 gGurke', '3Mehl', '3Möhre'])
    // Follows the scaled amount.
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    expect(rows()[1]).toBe('2Karotten')
  })

  it('scales the amounts', async () => {
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(RECIPE)
    open()
    const row = (await screen.findByText('Karotte')).closest('tr')!
    expect(within(row).getByText('3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
    expect(within(row).getByText('6')).toBeTruthy()
  })

  it('shows the form of the size, not scaled', async () => {
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue({ ...RECIPE, sizeNote: '1 Blech' })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Mehr' }))
    expect(screen.getByText('1 Blech')).toBeTruthy()
  })

  it.each([
    [404, 'Diesen Link gibt es nicht.'],
    [410, 'Dieser Link ist abgelaufen oder wurde zurückgezogen.'],
  ])('says what is wrong with the link on %i, without a retry', async (status, text) => {
    vi.spyOn(foodly, 'publicRecipe').mockRejectedValue(new ApiError('x', status))
    open()
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Anmelden' })).toBeTruthy()
  })

  it('offers a retry on a network error', async () => {
    const read = vi.spyOn(foodly, 'publicRecipe').mockRejectedValueOnce(new NetworkError(new TypeError('x')))
    open()
    const retry = await screen.findByRole('button', { name: 'Erneut versuchen' })
    read.mockResolvedValueOnce(RECIPE)
    fireEvent.click(retry)
    expect(await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })).toBeTruthy()
  })

  it('is noindex only while it is open', async () => {
    vi.spyOn(foodly, 'publicRecipe').mockResolvedValue(RECIPE)
    const { unmount } = open()
    await screen.findByRole('heading', { level: 1, name: 'Ofengemüse' })
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex')
    unmount()
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()
  })
})
