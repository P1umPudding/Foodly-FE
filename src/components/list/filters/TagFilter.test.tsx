import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { afterAll, afterEach, describe, it, expect, vi } from 'vitest'
import { checkboxLabels } from '../../../test/checkboxes'
import { TagFilter } from './TagFilter'
import { resetTagIconCache } from '../../../api/assets'
import type { ListState } from '../../../list/state'
import type { Tag } from '../../../api/protocol'

// The mode is read when the modules load, so pin mock mode before the imports run (vi.hoisted): there the icon
// src is known at once, without a fetch.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))

afterEach(() => resetTagIconCache())
afterAll(() => vi.unstubAllEnvs())

const tags: Tag[] = ['schnell', 'günstig', 'vegan', 'vegetarisch', 'scharf'].map((id) => ({ id }) as Tag)

function Stateful({ set }: { set: (patch: Partial<ListState>) => void }) {
  const [selected, setSelected] = useState<string[]>([])
  return (
    <TagFilter
      tags={tags}
      selected={selected}
      set={(patch) => {
        set(patch)
        if (patch.tags) setSelected(patch.tags)
      }}
    />
  )
}

describe('TagFilter', () => {
  it('moves a selected tag to the top', () => {
    const set = vi.fn()
    render(<Stateful set={set} />)
    expect(checkboxLabels()[0]).toBe('günstig')
    fireEvent.click(screen.getByRole('checkbox', { name: 'vegan' }))
    expect(set).toHaveBeenCalledWith({ tags: ['vegan'] })
    expect(checkboxLabels()).toEqual(['vegan', 'günstig', 'scharf', 'schnell', 'vegetarisch'])
    expect(screen.getByRole('checkbox', { name: 'vegan' })).toHaveProperty('checked', true)
  })

  it('filters the list by the search', () => {
    render(<TagFilter tags={tags} selected={[]} set={() => {}} />)
    fireEvent.change(screen.getByPlaceholderText('Tag suchen'), { target: { value: 'veg' } })
    expect(checkboxLabels()).toEqual(['vegan', 'vegetarisch'])
  })

  it('lists an old id (#973) by its name and filters by the id', () => {
    const old = `Eigen~svg:${'a'.repeat(64)}`
    const set = vi.fn()
    render(<TagFilter tags={[{ id: old, name: 'Eigen', icon: `svg:${'a'.repeat(64)}` }]} selected={[]} set={set} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Eigen' }))
    expect(set).toHaveBeenCalledWith({ tags: [old] })
  })

  it('says so when nothing matches', () => {
    render(<TagFilter tags={tags} selected={[]} set={() => {}} />)
    fireEvent.change(screen.getByPlaceholderText('Tag suchen'), { target: { value: 'xyz' } })
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.getByText('Keine Treffer')).toBeTruthy()
  })
})

describe('TagFilter, order and hint', () => {
  it('shows the mockup hint', () => {
    render(<TagFilter tags={tags} selected={[]} set={() => {}} />)
    expect(screen.getByText('Mehrere = Rezept hat alle.')).toBeTruthy()
  })

  it('keeps the unselected order from when it opened (toggling refetches the list)', () => {
    const { rerender } = render(<TagFilter tags={tags} selected={[]} set={() => {}} />)
    rerender(<TagFilter tags={[...tags].reverse()} selected={['vegan']} set={() => {}} />)
    expect(checkboxLabels()).toEqual(['vegan', 'günstig', 'scharf', 'schnell', 'vegetarisch'])
  })

  it('shows at most 40 tags without a search', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ id: `t${i}` }) as Tag)
    render(<TagFilter tags={many} selected={[]} set={() => {}} />)
    expect(checkboxLabels()).toHaveLength(40)
  })
})

describe('TagFilter, icons', () => {
  it('shows the icon of a tag in its row, decorative next to the name', () => {
    const withIcon = [{ id: 'vegan', icon: 'fluent:1f331' }, { id: 'scharf' }] as Tag[]
    render(<TagFilter tags={withIcon} selected={[]} set={() => {}} />)

    expect(checkboxLabels()).toEqual(['scharf', 'vegan'])
    const icon = (name: string) =>
      Array.from(screen.getByRole<HTMLInputElement>('checkbox', { name }).labels ?? [])
        .map((label) => label.querySelector('img'))
        .find(Boolean)
    expect(icon('vegan')?.getAttribute('alt')).toBe('')
    expect(icon('scharf')).toBeUndefined()
  })
})

describe('TagFilter with tag variants (#766)', () => {
  it('shows and searches a variant by its name, and selects it by its id', () => {
    const set = vi.fn()
    render(<TagFilter tags={[{ id: 'Vegan~fluent:1f331' }, ...tags]} selected={[]} set={set} />)
    const search = screen.getByPlaceholderText('Tag suchen')
    fireEvent.change(search, { target: { value: 'veg' } })
    expect(checkboxLabels()).toEqual(['vegan', 'Vegan', 'vegetarisch'])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Vegan' }))
    expect(set).toHaveBeenCalledWith({ tags: ['Vegan~fluent:1f331'] })
  })

  it('finds nothing for a symbol ref', () => {
    render(<TagFilter tags={[{ id: 'Vegan~fluent:1f331' }, ...tags]} selected={[]} set={vi.fn()} />)
    for (const q of ['fluent', '1f331']) {
      fireEvent.change(screen.getByPlaceholderText('Tag suchen'), { target: { value: q } })
      expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    }
  })
})

describe('TagFilter lists every variant on its own (#774)', () => {
  const variants: Tag[] = [
    { id: 'Vegan~lucide:leaf' },
    { id: 'Scharf' },
    { id: 'Vegan~fluent:1f331' },
    { id: 'Vegan', icon: 'fluent:1f331' },
    { id: 'Apfel' },
  ]
  it('sorts by name, the variant without a symbol first, then by ref, each labelled with the name', () => {
    render(<TagFilter tags={variants} selected={[]} set={() => {}} />)
    expect(checkboxLabels()).toEqual(['Apfel', 'Scharf', 'Vegan', 'Vegan', 'Vegan'])
  })

  it('selects exactly the one variant', () => {
    const set = vi.fn()
    render(<TagFilter tags={variants} selected={[]} set={set} />)
    const [plain, fluent, lucide] = screen.getAllByRole('checkbox', { name: 'Vegan' })
    fireEvent.click(plain)
    fireEvent.click(fluent)
    fireEvent.click(lucide)
    expect(set.mock.calls.map(([patch]) => patch.tags)).toEqual([
      ['Vegan'],
      ['Vegan~fluent:1f331'],
      ['Vegan~lucide:leaf'],
    ])
  })
})
