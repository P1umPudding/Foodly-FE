import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TouchSwitch } from './TouchSwitch'

const classes = (el: HTMLElement) => el.className.split(/\s+/)

describe('TouchSwitch', () => {
  it('#440: gets the 40 px tap target on touch and keeps its own classes', () => {
    render(<TouchSwitch aria-label="Schalter" className="ml-2" />)
    expect(classes(screen.getByRole('switch', { name: 'Schalter' }))).toEqual(
      expect.arrayContaining([
        'relative',
        'touch:after:absolute',
        'touch:after:-inset-x-1',
        'touch:after:-inset-y-3',
        'ml-2',
      ]),
    )
  })

  it('passes id, labelling and changes through to the switch', () => {
    const onCheckedChange = vi.fn()
    render(
      <>
        <span id="label">Nur meine</span>
        <TouchSwitch id="mine" aria-labelledby="label" checked={false} onCheckedChange={onCheckedChange} />
      </>,
    )
    const sw = screen.getByRole('switch', { name: 'Nur meine' })
    expect(sw.id).toBe('mine')
    fireEvent.click(sw)
    expect(onCheckedChange).toHaveBeenCalledWith(true)
  })
})
