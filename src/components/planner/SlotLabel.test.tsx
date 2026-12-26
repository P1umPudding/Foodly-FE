import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { categoryColorVars } from '../../lib/categoryColor'
import { mealSlots } from '../../test/mealSlots'
import { SlotLabel } from './SlotLabel'

vi.mock('../../hooks/useTagIcon', () => ({ useTagIcon: () => '/icon.svg#x' }))

it('draws the icon in the slot’s colour, hidden from screen readers, before the name as text', () => {
  const [slot] = mealSlots
  const { container } = render(<SlotLabel name={slot.name} look={slot} />)
  screen.getByText(slot.name)
  expect(container.querySelector('svg use')).not.toBeNull()
  const box = container.querySelector<HTMLElement>('[data-cat]')!
  expect(box.getAttribute('aria-hidden')).toBe('true')
  expect(box.querySelector('svg')?.getAttribute('class')).toContain('text-cat-dot')
  const expected = categoryColorVars({ color: slot.color, colorLight: null, colorDark: null }).style
  expect(box.style.getPropertyValue('--cat-dot-l')).toBe((expected as Record<string, string>)['--cat-dot-l'])
  expect(container.textContent).toBe(slot.name)
})

it('has no icon without a look („Ohne Slot“)', () => {
  const { container } = render(<SlotLabel name="Ohne Slot" look={null} />)
  expect(container.querySelector('svg, [data-cat]')).toBeNull()
})

it('shows the rough time after the name (#850)', () => {
  const { container } = render(<SlotLabel name="Kaffee" suffix=" planen" look={{ ...mealSlots[0], time: '16:00' }} />)
  expect(container.textContent).toBe('Kaffee ~16 Uhr planen')
})
