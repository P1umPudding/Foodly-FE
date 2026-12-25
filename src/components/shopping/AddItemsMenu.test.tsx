import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { AddItemsMenu } from './AddItemsMenu'
import { setViewport } from '../../test/viewport'

afterEach(() => setViewport(1024))

it.each([1200, 375])('closes offline and stays closed once online again (%i px)', async (width) => {
  setViewport(width)
  const onAdd = vi.fn()
  const menu = (offline: boolean) => (
    <TooltipProvider>
      <AddItemsMenu offline={offline} offlineHintId="hint" onAdd={onAdd} />
    </TooltipProvider>
  )
  const { rerender } = render(menu(false))
  const trigger = screen.getByRole('button', { name: 'Hinzufügen' })
  const open = () => (width > 760 ? fireEvent.keyDown(trigger, { key: 'Enter' }) : fireEvent.click(trigger))
  open()
  await screen.findByRole('menu')
  rerender(menu(true))
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  open()
  expect(screen.queryByRole('menu')).toBeNull()
  rerender(menu(false))
  expect(screen.queryByRole('menu')).toBeNull()

  open()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Aus Rezept' }))
  await waitFor(() => expect(onAdd).toHaveBeenCalledExactlyOnceWith('recipe'))
})
