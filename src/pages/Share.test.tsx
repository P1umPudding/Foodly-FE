// #645: /share, the target of the web app's share_target and of text shared to the Android app.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { Share } from './Share'
import { setViewport } from '../test/viewport'

function Probe() {
  const { pathname, search } = useLocation()
  return <p data-testid="location">{pathname + search}</p>
}

function renderAt(url: string) {
  render(
    <MemoryRouter useTransitions={false} initialEntries={['/recipes', url]} initialIndex={1}>
      <Routes>
        <Route path="/share" element={<Share />} />
        <Route path="*" element={<Probe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const importOf = (link: string) => `/recipes/new?${new URLSearchParams({ import: 'url', url: link }).toString()}`

afterEach(() => setViewport(1024))

describe('/share', () => {
  it('opens the import with the shared url', () => {
    renderAt(`/share?url=${encodeURIComponent('https://www.chefkoch.de/rezepte/1/a.html')}&title=Carbonara`)
    expect(screen.getByTestId('location').textContent).toBe(importOf('https://www.chefkoch.de/rezepte/1/a.html'))
  })

  it('finds the link inside a shared text', () => {
    renderAt(`/share?text=${encodeURIComponent('Schau mal https://example.org/rezept/7 !')}`)
    expect(screen.getByTestId('location').textContent).toBe(importOf('https://example.org/rezept/7'))
  })

  it('says so when nothing shared holds a link, and offers the „Neues Rezept“ menu', async () => {
    setViewport(1200)
    renderAt(`/share?text=${encodeURIComponent('Nur ein Gedanke zum Abendessen')}`)
    expect(screen.getByText('Kein Link gefunden')).toBeTruthy()
    expect(screen.queryByTestId('location')).toBeNull()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Neues Rezept' }), { key: 'Enter' })
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Aus Link' }))
    expect((await screen.findByTestId('location')).textContent).toBe('/recipes/new?import=url')
  })
})
