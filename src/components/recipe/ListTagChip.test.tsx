import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ListTagChip } from './ListTagChip'
import { resetTagIconCache } from '../../api/assets'

afterEach(() => resetTagIconCache())

const show = (ui: ReactElement) => render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>)

describe('ListTagChip with tag variants (#765)', () => {
  it('names a variant by its name, label and tooltip, never by its id', async () => {
    const id = 'Vegan~fluent:1f331'
    show(<ListTagChip id={id} tag={{ id }} />)
    const symbol = screen.getByTestId('list-tag-symbol')
    expect(symbol.getAttribute('aria-label')).toBe('Vegan')
    fireEvent.focus(symbol)
    expect((await screen.findByRole('tooltip')).textContent).toContain('Vegan')
  })

  it('shows an old operator symbol as the name alone, with or without a catalog entry (#973)', () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const hash = 'ab'.repeat(32)
    const id = `Vegan~svg:${hash}`
    const sent = { id, name: 'Vegan', icon: `svg:${hash}`, svg: hash }
    for (const tag of [undefined, sent]) {
      const { unmount } = show(<ListTagChip id={id} tag={tag} />)
      expect(screen.getByTestId('list-tag-text').textContent).toBe('Vegan')
      expect(screen.queryByTestId('list-tag-symbol')).toBeNull()
      unmount()
    }
    expect(spy).not.toHaveBeenCalled()
  })

  it('shows a ref with a symbol file (#768) as the symbol, named by the name', () => {
    show(<ListTagChip id="Vegan~fluent:1f331" tag={undefined} />)
    expect(screen.getByTestId('list-tag-symbol').getAttribute('aria-label')).toBe('Vegan')
  })

  it('an id without a valid ref stays the name as it is', () => {
    show(<ListTagChip id="A~b" tag={undefined} />)
    expect(screen.getByTestId('list-tag-text').textContent).toBe('A~b')
  })
})
