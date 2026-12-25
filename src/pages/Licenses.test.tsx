import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ native: false, openExternal: vi.fn() }))
vi.mock('../native/platform', async (actual) => ({
  ...(await actual<typeof import('../native/platform')>()),
  isNative: () => m.native,
}))
vi.mock('../native/openExternal', () => ({ openExternal: m.openExternal }))

import license from '../../LICENSE?raw'
import { flushLeft, licenses } from '../content/licenses'
import { Licenses } from './Licenses'

afterEach(() => {
  m.native = false
  m.openExternal.mockReset()
})

const renderPage = () =>
  render(
    <TooltipProvider>
      <MemoryRouter useTransitions={false}>
        <Licenses />
      </MemoryRouter>
    </TooltipProvider>,
  )

const entry = (name: string) => screen.getByRole('region', { name })

describe('Licenses (#775)', () => {
  it('lists Foodly itself, the four sources and the QR code library with licence and project link', () => {
    renderPage()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Foodly',
      'Lucide',
      'Tabler Icons',
      'Fluent Emoji',
      'Unicode Emoji / CLDR',
      'uqr',
    ])
    within(entry('Lucide')).getByText('Lizenz: ISC, Teile MIT (Feather)')
    within(entry('Unicode Emoji / CLDR')).getByText('Lizenz: Unicode License v3')
    const link = within(entry('Tabler Icons')).getByRole('link', { name: /^tabler\.io\/icons\s*\(neuer Tab\)$/ })
    expect(link.getAttribute('href')).toBe('https://tabler.io/icons')
    expect(link.getAttribute('target')).toBe('_blank')
  })

  it('folds the full text out and back in', () => {
    renderPage()
    const lucide = entry('Lucide')
    expect(within(lucide).queryByText(/Permission to use, copy, modify/)).toBeNull()
    fireEvent.click(within(lucide).getByRole('button', { name: /^Lizenztext anzeigen\s*– Lucide$/ }))
    // ISC and Feather's MIT part, from lucide-static's LICENSE.
    within(lucide).getByText(/ISC License[\s\S]*The MIT License \(MIT\)/)
    fireEvent.click(within(lucide).getByRole('button', { name: /^Lizenztext ausblenden\s*– Lucide$/ }))
    expect(within(lucide).queryByText(/Permission to use, copy, modify/)).toBeNull()
  })

  it('has a full text for every entry', () => {
    renderPage()
    for (const button of screen.getAllByRole('button', { name: /^Lizenztext anzeigen/ })) fireEvent.click(button)
    within(entry('Tabler Icons')).getByText(/MIT License/)
    within(entry('Fluent Emoji')).getByText(/MIT License/)
    within(entry('Unicode Emoji / CLDR')).getByText(/COPYRIGHT AND PERMISSION NOTICE/)
    within(entry('uqr')).getByText(/MIT License[\s\S]*Project Nayuki/)
    // Fluent's file is indented by four spaces: the page shows it flush left.
    expect(within(entry('Fluent Emoji')).getByText(/MIT License/).textContent).toMatch(/^MIT License\n\nCopyright/)
  })

  it("shows Foodly's own licence in full (#895)", () => {
    renderPage()
    const foodly = entry('Foodly')
    within(foodly).getByText('Lizenz: PolyForm Noncommercial 1.0.0')
    fireEvent.click(within(foodly).getByRole('button', { name: /^Lizenztext anzeigen/ }))
    const text = within(foodly).getByText(/PolyForm Noncommercial License 1\.0\.0/).textContent
    expect(text).toBe(license.trim())
    expect(text).toMatch(/^Required Notice: Copyright \(c\) 2026 Foodly \(P1umPudding, Stortox\)\n/)
  })

  it('opens the project in the in-app browser in the app', () => {
    m.native = true
    renderPage()
    fireEvent.click(within(entry('Fluent Emoji')).getByRole('link'))
    expect(m.openExternal).toHaveBeenCalledWith('https://github.com/microsoft/fluentui-emoji')
  })

  it('has a text for every entry of licenses.json', () => {
    expect(licenses).toHaveLength(4)
    for (const entry of licenses) expect(entry.text.length, entry.id).toBeGreaterThan(200)
  })
})

describe('flushLeft', () => {
  it('drops the shared indentation, CR line ends and the blank lines around', () => {
    expect(flushLeft('\r\n    MIT License\r\n\r\n      indented\r\n    Copyright\r\n\r\n')).toBe(
      'MIT License\n\n  indented\nCopyright',
    )
    expect(flushLeft('Title\n\ttab')).toBe('Title\n    tab')
    expect(flushLeft('  \n ')).toBe('')
  })
})
