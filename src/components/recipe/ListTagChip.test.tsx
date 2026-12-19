import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { ListTagChip } from './ListTagChip'
import { resetTagIconCache } from '../../api/assets'

// Mock mode: an `svg` icon's src is known at once.
vi.hoisted(() => vi.stubEnv('VITE_MOCK', '1'))
afterEach(() => resetTagIconCache())
afterAll(() => vi.unstubAllEnvs())

const show = (ui: ReactElement) => render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>)

describe('ListTagChip with tag variants (#765)', () => {
  it('names a variant by its name, label and tooltip, never by its id', async () => {
    const id = `Vegan~svg:${'ab'.repeat(32)}`
    show(<ListTagChip id={id} tag={{ id, svg: 'vegan' }} />)
    const symbol = screen.getByTestId('list-tag-symbol')
    expect(symbol.getAttribute('aria-label')).toBe('Vegan')
    fireEvent.focus(symbol)
    expect((await screen.findByRole('tooltip')).textContent).toContain('Vegan')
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
