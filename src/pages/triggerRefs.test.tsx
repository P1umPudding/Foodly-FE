// #269: no "Function components cannot be given refs" on the pages with a ⋯ menu behind a tooltip, and that ⋯ still
// behaves (tooltip on focus, menu on click, Escape returns focus). The real app in mock mode, like Categories.mock.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { openResponsiveMenu } from '../test/menu'
import { setViewport } from '../test/viewport'

let App: typeof import('../App').default

// React warns once per JSX line for the whole file (resetModules doesn't reset react-dom), so one spy collects
// everything and each route test only looks at what its own render added. No restoreAllMocks: it would drop the spy.
let consoleError: MockInstance<typeof console.error>
beforeAll(() => {
  const realError = console.error.bind(console)
  consoleError = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (!args.map(String).join(' ').includes('cannot be given refs')) realError(...args)
  })
})
afterAll(() => consoleError.mockRestore())

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '1')
  vi.resetModules()
  const api = await import('../api')
  ;({ default: App } = await import('../App'))
  await api.bootstrap()
  setViewport(1200)
})
afterEach(() => vi.unstubAllEnvs())

// Each mock call waits 250 ms, and the first render pays for the fresh module graph.
const SLOW = 10_000

// On a desktop the recipe's owner has only „Löschen“, which then is its own button (#520); on a phone „Zutaten
// abhaken“ joins it in ⋯.
const PHONE = 390

function renderAt(path: string, width = 1200) {
  setViewport(width)
  render(
    <MemoryRouter useTransitions={false} initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

const refWarnings = (from: number) =>
  consoleError.mock.calls
    .slice(from)
    .map((args) => args.map(String).join(' '))
    .filter((message) => message.includes('cannot be given refs'))

const findTrigger = (name: string) => screen.findByRole('button', { name }, { timeout: 3000 })
const titleField = () => screen.findByLabelText('Titel', undefined, { timeout: 3000 })

// Ahead of the behaviour tests: each ⋯ must render for the first time here, or React would already have warned.
describe('no ref warning on render', () => {
  it.each([
    ['/recipes/2', PHONE, () => findTrigger('Weitere Aktionen')],
    ['/recipes/2', 1200, () => findTrigger('Weitere Aktionen')],
    ['/categories', 1200, () => findTrigger('Aktionen für „Favoriten“')],
    ['/recipes/new', 1200, titleField],
    ['/recipes/2/edit', 1200, titleField],
  ])(
    '%s (width %i)',
    async (path, width, ready) => {
      const before = consoleError.mock.calls.length
      renderAt(path, width)
      await ready()
      expect(refWarnings(before)).toEqual([])
    },
    SLOW,
  )
})

describe('the ⋯ behind a tooltip', () => {
  it.each([
    ['/recipes/2', PHONE, 'Weitere Aktionen', 'Weitere Aktionen'],
    ['/categories', 1200, 'Aktionen für „Favoriten“', 'Aktionen'],
  ])(
    '%s: tooltip on focus, the menu replaces it on click',
    async (path, width, name, tooltip) => {
      renderAt(path, width)
      const trigger = await findTrigger(name)
      fireEvent.focus(trigger)
      const tip = await screen.findByRole('tooltip')
      expect(tip.textContent).toContain(tooltip)
      expect(trigger.getAttribute('aria-describedby')).toBe(tip.id)
      fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
      fireEvent.click(trigger)
      await screen.findByRole('menu')
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull())
    },
    SLOW,
  )

  // Categories has this already (Categories.mock.test).
  it.each(['/recipes/2'])(
    '%s: Escape closes the menu and returns focus to ⋯',
    async (path) => {
      renderAt(path, PHONE)
      const trigger = await findTrigger('Weitere Aktionen')
      fireEvent.keyDown(await openResponsiveMenu(trigger), { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(trigger))
    },
    SLOW,
  )
})
