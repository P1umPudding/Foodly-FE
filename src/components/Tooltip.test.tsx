import { act, fireEvent, render, screen } from '@testing-library/react'
import { Button, TooltipProvider } from '@postxl/ui-components'
import { afterEach, expect, it } from 'vitest'
import { Tooltip, TooltipContent, TooltipTrigger } from './Tooltip'
import { setCoarsePointer } from '../test/viewport'

afterEach(() => setCoarsePointer(false))

function IconButton({ open }: { open?: boolean }) {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open}>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Zurück">
            ‹
          </Button>
        </TooltipTrigger>
        <TooltipContent>Zurück</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

const button = () => screen.getByRole('button', { name: 'Zurück' })
const tooltip = () => screen.queryByRole('tooltip')

it('opens on focus and hover on the desktop', () => {
  render(<IconButton />)
  act(() => button().focus())
  expect(tooltip()?.textContent).toBe('Zurück')
  act(() => button().blur())
  expect(tooltip()).toBeNull()

  fireEvent.pointerMove(button(), { pointerType: 'mouse' })
  expect(tooltip()?.textContent).toBe('Zurück')
})

it('never opens on touch: not on focus, tap or hover', () => {
  setCoarsePointer(true)
  render(<IconButton />)
  act(() => button().focus())
  expect(tooltip()).toBeNull()
  fireEvent.pointerDown(button(), { pointerType: 'touch' })
  fireEvent.pointerUp(button(), { pointerType: 'touch' })
  fireEvent.click(button())
  fireEvent.pointerMove(button(), { pointerType: 'mouse' })
  expect(tooltip()).toBeNull()
})

it('follows a live change of the pointer query', () => {
  render(<IconButton />)
  setCoarsePointer(true)
  act(() => button().focus())
  expect(tooltip()).toBeNull()
  act(() => button().blur())

  setCoarsePointer(false)
  act(() => button().focus())
  expect(tooltip()?.textContent).toBe('Zurück')
})

it('leaves a controlled tooltip open on touch', () => {
  setCoarsePointer(true)
  render(<IconButton open />)
  expect(tooltip()?.textContent).toBe('Zurück')
})

it('does not come back after a switch to touch and back while it was open', () => {
  render(<IconButton />)
  act(() => button().focus())
  expect(tooltip()?.textContent).toBe('Zurück')
  setCoarsePointer(true)
  expect(tooltip()).toBeNull()
  act(() => button().blur())
  setCoarsePointer(false)
  expect(tooltip()).toBeNull()
})
