import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { foodly } from '../api'
import { ThemeProvider } from '../theme/ThemeProvider'
import { Profile } from './Profile'

vi.mock('../catalog/CatalogProvider', () => ({
  useMe: () => ({ id: 1, name: 'Kolja', profilePicture: null }),
}))

type RequestMethod = Exclude<keyof typeof foodly, 'auth' | 'offline'>

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)))

function renderProfile() {
  render(
    <ThemeProvider>
      <MemoryRouter useTransitions={false}>
        <Profile />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.classList.remove('dark')
})

describe('Profile', () => {
  it('shows the signed-in user with their initial', () => {
    renderProfile()
    screen.getByRole('heading', { level: 1, name: 'Profil & Einstellungen' })
    screen.getByRole('heading', { name: 'Kolja' })
    screen.getByText('K')
  })

  // B19 (F4 = own recipes): the head counts them with one request, and the page asks nothing else.
  it('shows the own recipe count and sends no other request', async () => {
    const methods = (Object.keys(foodly) as (keyof typeof foodly)[]).filter(
      (k): k is RequestMethod => k !== 'auth' && k !== 'offline' && k !== 'countMyRecipes',
    )
    const spies = [
      // Typed loosely: spying on the full union of foodly's methods is too complex for tsc (TS2590).
      ...methods.map((k) => vi.spyOn(foodly as unknown as Record<RequestMethod, () => unknown>, k)),
      vi.spyOn(foodly.auth, 'signIn'),
      vi.spyOn(foodly.auth, 'signUp'),
      vi.spyOn(foodly.auth, 'signOut'),
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no request expected')),
    ]
    const count = vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(12)
    renderProfile()
    expect(await screen.findByText('12 Rezepte')).toBeTruthy()
    expect(count).toHaveBeenCalledTimes(1)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it.each([
    [1, '1 Rezept'],
    [0, 'Noch keine Rezepte'],
    [1234, '1.234 Rezepte'],
  ])('words a count of %i as „%s“', async (n, text) => {
    vi.spyOn(foodly, 'countMyRecipes').mockResolvedValue(n)
    renderProfile()
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('leaves the line out when the count fails, without an error box', async () => {
    vi.spyOn(foodly, 'countMyRecipes').mockRejectedValue(new Error('offline'))
    renderProfile()
    await flush()
    expect(document.body.textContent).not.toMatch(/Rezept/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('switches the theme from the Design segment', async () => {
    renderProfile()
    screen.getByRole('heading', { name: 'Darstellung' })
    fireEvent.click(within(screen.getByRole('group', { name: 'Design' })).getByRole('radio', { name: 'Dunkel' }))
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true))
    expect(localStorage.getItem('foodly-theme')).toBe('dark')
  })

  it('links to the categories and the glossary', () => {
    renderProfile()
    expect(screen.getByRole('link', { name: 'Kategorien' }).getAttribute('href')).toBe('/categories')
    expect(screen.getByRole('link', { name: 'Abkürzungen & Mengen' }).getAttribute('href')).toBe('/glossary')
  })

  it('signs out with Abmelden', () => {
    const signOut = vi.spyOn(foodly.auth, 'signOut').mockResolvedValue()
    renderProfile()
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
  it('asks first when offline changes would be lost', async () => {
    const signOut = vi.spyOn(foodly.auth, 'signOut').mockResolvedValue()
    vi.spyOn(foodly.offline, 'queueState').mockReturnValue({ pending: 2, failed: null })
    renderProfile()
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
    expect(signOut).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog.textContent).toContain('2 Änderungen wurden noch nicht hochgeladen')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trotzdem abmelden' }))
    expect(signOut).toHaveBeenCalledOnce()
  })
})
