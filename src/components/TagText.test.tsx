import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TagText } from './TagText'
import { resetTagIconCache } from '../api/assets'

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
    expect(classes(xs)).toEqual(expect.arrayContaining(['h-3']))
    expect(classes(md)).toEqual(expect.arrayContaining(['h-[1.2em]', 'align-[-0.25em]']))
    expect(classes(lg)).toEqual(expect.arrayContaining(['h-[1.2em]', 'align-[-0.23em]']))
  })
})

describe('TagText with tag variants (#765)', () => {
  const HEX = 'ab'.repeat(32)

  it('renders a token with a symbol ref from its id, without a catalog entry, never as the id', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { container } = render(
      <TagText value="A {Vegan~fluent:1f331} B {!Vegan~lucide:leaf} C {Unbekannt} D {x~lucide:}" />,
    )
    // lucide/tabler/fluent have no files yet (#767/#768): the fallback, the name.
    expect(container.textContent).toBe('A Vegan B Vegan C {Unbekannt} D {x~lucide:}')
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
