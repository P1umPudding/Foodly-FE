import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TagChips } from './TagChips'
import { resetTagIconCache } from '../../api/assets'

vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({
    byId: {
      vegan: { id: 'vegan', icon: 'fluent:1f331' },
      blatt: { id: 'blatt', icon: 'lucide:leaf' },
      scharf: { id: 'scharf' },
    },
    status: 'ready',
  }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  resetTagIconCache()
})

const chip = (name: string) => screen.getByText(name).parentElement!

describe('TagChips', () => {
  it('renders every tag as a grey chip with its name', () => {
    render(<TagChips tags={['vegan', 'scharf']} />)
    for (const name of ['vegan', 'scharf']) expect(chip(name).className).toContain('bg-tag')
  })

  it('puts an emoji in front of the name; a tag without a symbol gets no placeholder', () => {
    const { container } = render(<TagChips tags={['vegan', 'scharf']} />)
    expect(chip('vegan').querySelector('img')?.getAttribute('src')).toMatch(/tag-icons\/fluent\/1f331\.svg$/)
    expect(container.textContent).toBe('veganscharf')
    expect(chip('scharf').children).toHaveLength(1)
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })

  it('puts a line symbol in front of the name once its sprite is read', async () => {
    let resolve!: (r: Response) => void
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((r) => (resolve = r)))
    render(<TagChips tags={['blatt']} />)
    expect(chip('blatt').children).toHaveLength(1) // no slot while the sprite loads

    resolve(new Response('<svg><symbol id="i-leaf"></symbol></svg>'))
    await vi.waitFor(() =>
      expect(chip('blatt').querySelector('use')?.getAttribute('href')).toMatch(/lucide\/l\.svg#i-leaf$/),
    )
    expect(chip('blatt').textContent).toBe('blatt')
  })

  it('always names the tag, also next to its icon (#569)', () => {
    render(<TagChips tags={['vegan']} />)
    expect(chip('vegan').querySelector('img')?.getAttribute('alt')).toBe('')
    expect(chip('vegan').textContent).toBe('vegan')
  })

  it('drops a broken icon and keeps the name', () => {
    const { container } = render(<TagChips tags={['vegan']} />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('vegan')
    // No empty icon slot left behind (it would add a gap in front of the name).
    expect(chip('vegan').children).toHaveLength(1)
  })

  it('truncates a long name: within the row cap in lists, within the available width elsewhere', () => {
    const { unmount } = render(<TagChips tags={['scharf']} max={2} />)
    expect(screen.getByText('scharf').className).toContain('truncate')
    expect(chip('scharf').className).toContain('max-w-40')
    unmount()
    render(<TagChips tags={['scharf']} />)
    expect(chip('scharf').className).not.toContain('max-w-40')
    expect(chip('scharf').className).toContain('max-w-full')
  })

  it('caps the chips at `max`', () => {
    const { container } = render(<TagChips tags={['vegan', 'scharf', 'neu']} max={2} />)
    expect(container.textContent).toBe('veganscharf')
  })

  it('renders nothing without tags', () => {
    const { container } = render(<TagChips tags={[]} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('TagChips with tag variants (#766)', () => {
  it('names a variant chip by its name, never its id', () => {
    const { container } = render(<TagChips tags={['Vegan~fluent:1f331', 'scharf']} />)
    expect(container.textContent).toBe('Veganscharf')
  })
})
