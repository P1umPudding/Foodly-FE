import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TagIcon, TagText } from './TagText'
import { iconUrl, resetTagIconCache } from '../api/assets'

// The mode is read when the modules load, so pin REST before the imports run
// (vi.hoisted), whatever the shell env or .env.local sets.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', ''))
vi.mock('../catalog/CatalogProvider', () => ({
  useTags: () => ({
    byId: { vegan: { id: 'vegan', svg: 'abc' }, Ofen: { id: 'Ofen', svg: null } },
    status: 'ready',
  }),
}))

function iconResponse(): Response {
  return { ok: true, status: 200, blob: async () => new Blob(['<svg/>'], { type: 'image/svg+xml' }) } as Response
}

const notFound = {
  ok: false,
  status: 404,
  json: async () => ({ error: { message: 'Tag has no icon' } }),
} as unknown as Response

const originalCreateObjectURL = URL.createObjectURL

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:vegan')
})

afterEach(() => {
  URL.createObjectURL = originalCreateObjectURL
  vi.restoreAllMocks()
  resetTagIconCache()
})

afterAll(() => vi.unstubAllEnvs())

describe('TagText tag icons in REST mode', () => {
  it('shows the name while the icon loads, then the icon', async () => {
    let resolve!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((r) => (resolve = r)))
    const { container } = render(<TagText value="Ganz {vegan}" />)
    expect(container.textContent).toBe('Ganz vegan')
    expect(screen.queryByRole('img')).toBeNull()

    resolve(iconResponse())
    const img = await screen.findByRole('img', { name: 'vegan' })
    expect(img.getAttribute('src')).toBe('blob:vegan')
    expect(container.textContent).toBe('Ganz ')
  })

  it('falls back to the name when the icon fails to load', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(notFound)
    const { container } = render(<TagText value="{vegan}" />)
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(container.textContent).toBe('vegan'))
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('falls back to the name when the image itself errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    const { container } = render(<TagText value="{vegan}" />)
    fireEvent.error(await screen.findByRole('img', { name: 'vegan' }))
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('vegan')
  })

  it('shows the name without a request for tags without an icon or forced names', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { container } = render(<TagText value="{Ofen} und {!vegan}" />)
    expect(container.textContent).toBe('Ofen und vegan')
    expect(spy).not.toHaveBeenCalled()
  })

  it('loads once under StrictMode and renders the icon', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    render(
      <StrictMode>
        <TagText value="{vegan} {vegan}" />
      </StrictMode>,
    )
    expect(await screen.findAllByRole('img', { name: 'vegan' })).toHaveLength(2)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('shows the icon for a second component mounted after the load settled', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    const { rerender } = render(<TagText value="{vegan}" />)
    await screen.findByRole('img', { name: 'vegan' })
    rerender(<TagText value="{Ofen} {vegan}" />)
    expect(screen.getByRole('img', { name: 'vegan' }).getAttribute('src')).toBe('blob:vegan')
  })

  it('drops the icon when the text no longer names the tag', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    const { container, rerender } = render(<TagText value="{vegan}" />)
    await screen.findByRole('img', { name: 'vegan' })
    rerender(<TagText value="{Ofen}" />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('Ofen')
  })

  it('remembers a broken image for every other use of the tag', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    const { container, rerender } = render(<TagText value="{vegan}" />)
    fireEvent.error(await screen.findByRole('img', { name: 'vegan' }))
    rerender(<TagText value="{vegan} {vegan}" />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('vegan vegan')
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('TagIcon', () => {
  const classes = (el: Element) => el.className.split(/\s+/).filter(Boolean)

  it('keeps the icon size and alignment per size', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    render(
      <>
        <TagText value="{vegan}" />
        <TagText value="{vegan}" size="xs" />
        <TagText value="{vegan}" size="md" />
        <TagText value="{vegan}" size="lg" />
      </>,
    )
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(4))
    const [sm, xs, md, lg] = screen.getAllByRole('img')
    expect(classes(sm)).toEqual(
      expect.arrayContaining(['inline-block', 'w-auto', 'shrink-0', 'h-[1.15em]', 'align-[-0.22em]']),
    )
    expect(classes(xs)).toEqual(expect.arrayContaining(['h-3.5'])) // chips: 14 px (#768)
    expect(classes(md)).toEqual(expect.arrayContaining(['h-[1.2em]', 'align-[-0.25em]']))
    expect(classes(lg)).toEqual(expect.arrayContaining(['h-[1.2em]', 'align-[-0.23em]']))
  })
})

describe('TagText with a tag the catalog does not have (#610)', () => {
  it('reads it as its name, without braces and `!`', () => {
    const { container } = render(<TagText value="{Backzeit} 30 min, {!Foo}" />)
    expect(container.textContent).toBe('Backzeit 30 min, Foo')
  })
})

describe('TagText with tag variants (#765)', () => {
  const HEX = 'ab'.repeat(32)

  it('renders a token with a symbol ref from its id, without a catalog entry, never as the id', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { container } = render(
      <TagText value="A {Vegan~fluent:1f331} B {!Vegan~lucide:leaf} C {Unbekannt} D {x~lucide:}" />,
    )
    expect(container.textContent).toBe('A  B Vegan C Unbekannt D x~lucide:')
    expect(screen.getByRole('img', { name: 'Vegan' })).toBeTruthy()
    expect(spy).not.toHaveBeenCalled()
  })

  it('loads an `svg:` variant over the icon route, named by its name', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(iconResponse())
    const { container } = render(<TagText value={`{Portionen~svg:${HEX}}`} />)
    expect(container.textContent).toBe('Portionen')
    expect(await screen.findByRole('img', { name: 'Portionen' })).toBeTruthy()
    expect(String(spy.mock.calls[0][0])).toContain(`/tags/${encodeURIComponent(`Portionen~svg:${HEX}`)}/icon`)
  })
})

describe('TagIcon with symbol files (#768, sprites #793)', () => {
  const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

  // A sprite as the build writes it (#793): only the symbols in it count.
  const sprite = (...ids: string[]) =>
    new Response(
      `<svg xmlns="http://www.w3.org/2000/svg">${ids.map((id) => `<symbol id="${id}" viewBox="0 0 24 24"></symbol>`).join('')}</svg>`,
      {
        headers: { 'content-type': 'image/svg+xml' },
      },
    )

  it('draws a line symbol in the text colour through <use>, once its sprite holds it', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(sprite('i-lemon', 'i-leaf'))
    const { container } = render(<TagText value="{Vegan~lucide:leaf}" />)
    const svg = await screen.findByRole('img', { name: 'Vegan' })
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(container.querySelector('use')!.getAttribute('href')).toBe('/tag-icons/lucide/l.svg#i-leaf')
    expect(classes(svg)).toEqual(expect.arrayContaining(['size-[1.15em]', 'align-[-0.22em]']))
    expect(spy).toHaveBeenCalledWith('/tag-icons/lucide/l.svg')
  })

  it('reads each sprite once for all its symbols', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(sprite('i-leaf', 'i-lemon'))
    render(<TagText value="{Vegan~lucide:leaf} {Sauer~lucide:lemon} {Grün~lucide:leaf}" />)
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(3))
    expect(spy).toHaveBeenCalledOnce()
  })

  it('falls back when the sprite lacks the symbol (an unknown or renamed name)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sprite('i-leaf'))
    const { container } = render(<TagText value="{X~lucide:lost} {Vegan~lucide:leaf}" />)
    expect(await screen.findByRole('img', { name: 'Vegan' })).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(container.textContent).toBe('X ')
  })

  it('falls back when the sprite fails to load', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 404 }))
    const { container } = render(<TagText value="{Vegan~lucide:leaf}" />)
    await waitFor(() => expect(spy).toHaveBeenCalled())
    await waitFor(() => expect(container.textContent).toBe('Vegan'))
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('hides a decorative line symbol from screen readers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sprite('i-chef-hat'))
    const { container } = render(<TagIcon tag={{ id: 'Kochen~tabler:chef-hat', svg: null }} alt="" size="xs" />)
    await waitFor(() => expect(container.querySelector('svg')).not.toBeNull())
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('role')).toBeNull()
    expect(container.querySelector('use')!.getAttribute('href')).toBe('/tag-icons/tabler/c.svg#i-chef-hat')
    expect(classes(svg)).toEqual(expect.arrayContaining(['size-3.5']))
  })

  it('shows a Fluent emoji as a lazy <img>', () => {
    render(<TagText value="{Vegan~fluent:1f331}" />)
    const img = screen.getByRole('img', { name: 'Vegan' })
    expect(img.tagName.toLowerCase()).toBe('img')
    expect(img.getAttribute('src')).toBe('/tag-icons/fluent/1f331.svg')
    expect(img.getAttribute('loading')).toBe('lazy')
  })

  it('falls back for an unknown ref', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    expect(iconUrl('emoji:1f331')).toBeNull()
    expect(iconUrl('fluent:1f331')).toBe('/tag-icons/fluent/1f331.svg')
    expect(iconUrl('lucide:leaf')).toBe('/tag-icons/lucide/l.svg#i-leaf') // the symbol in the sprite (#793)
    expect(iconUrl('tabler:24-hours')).toBe('/tag-icons/tabler/2.svg#i-24-hours')
    // The backend's `icon` counts, not only the id.
    render(<TagIcon tag={{ id: 'Vegan~x', svg: null, icon: 'emoji:1f331' }} alt="Vegan" fallback="Vegan" />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('Vegan')).toBeTruthy()
    expect(spy).not.toHaveBeenCalled()
  })

  it("takes the symbol from the backend's `icon` field", () => {
    render(<TagIcon tag={{ id: 'Vegan', svg: null, icon: 'fluent:1f331' }} alt="Vegan" />)
    expect(screen.getByRole('img', { name: 'Vegan' }).getAttribute('src')).toBe('/tag-icons/fluent/1f331.svg')
  })

  it('falls back when the emoji file fails to load', () => {
    const { container } = render(<TagText value="x {Vegan~fluent:1f331}" />)
    fireEvent.error(screen.getByRole('img', { name: 'Vegan' }))
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('x Vegan')
  })

  it('falls back when the line symbol fails to load', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sprite('i-leaf'))
    const { container } = render(<TagText value="{Vegan~lucide:leaf}" />)
    await screen.findByRole('img', { name: 'Vegan' })
    fireEvent.error(container.querySelector('use')!)
    expect(screen.queryByRole('img')).toBeNull()
    expect(container.textContent).toBe('Vegan')
  })
})
