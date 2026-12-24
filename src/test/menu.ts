import { fireEvent, screen } from '@testing-library/react'

// Opens a ResponsiveMenu in either variant: Radix' dropdown listens for keys and presses, the phone's sheet for clicks.
export function openResponsiveMenu(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'Enter' })
  if (!screen.queryByRole('menu')) fireEvent.click(trigger)
  return screen.findByRole('menu')
}
