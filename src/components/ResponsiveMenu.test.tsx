import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Camera, FilePlus } from 'lucide-react'
import { ResponsiveMenu, type MenuItem } from './ResponsiveMenu'
import { setViewport } from '../test/viewport'

const Trigger = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(function Trigger(props, ref) {
  // eslint-disable-next-line no-restricted-syntax -- a bare ref-forwarding trigger for the test
  return <button ref={ref} type="button" {...props} />
})

function setup(items: MenuItem[]) {
  render(<ResponsiveMenu trigger={<Trigger>Öffnen</Trigger>} title="Neues Rezept" items={items} />)
  return screen.getByRole('button', { name: 'Öffnen' })
}

const entries = () => {
  const first = vi.fn()
  const second = vi.fn()
  return {
    first,
    second,
    items: [
      { label: 'Leer anlegen', icon: FilePlus, onSelect: first },
      { label: 'Aus Foto', icon: Camera, onSelect: second, disabled: true },
    ],
  }
}

afterEach(() => setViewport(1024))

describe('ResponsiveMenu', () => {
  it('is a dropdown on the desktop and runs the chosen entry', async () => {
    setViewport(1200)
    const { first, items } = entries()
    const trigger = setup(items)
    fireEvent.keyDown(trigger, { key: 'Enter' })

    // Radix names the dropdown after its trigger.
    const menu = await screen.findByRole('menu', { name: 'Öffnen' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Leer anlegen', 'Aus Foto'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Leer anlegen' }))

    expect(first).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('is a sheet with the same entries on the phone; the entry runs once the sheet has closed', async () => {
    setViewport(375)
    const { first, items } = entries()
    fireEvent.click(setup(items))

    const sheet = await screen.findByRole('dialog', { name: 'Neues Rezept' })
    const menu = within(sheet).getByRole('menu', { name: 'Neues Rezept' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent),
    ).toEqual(['Leer anlegen', 'Aus Foto'])
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Leer anlegen' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(first).toHaveBeenCalledTimes(1)
  })

  it.each([1200, 375])('does not run a disabled entry (%i px)', async (width) => {
    setViewport(width)
    const { second, items } = entries()
    const trigger = setup(items)
    if (width > 760) fireEvent.keyDown(trigger, { key: 'Enter' })
    else fireEvent.click(trigger)

    const item = (await screen.findAllByRole('menuitem')).find((i) => i.textContent === 'Aus Foto')!
    fireEvent.click(item)
    expect(second).not.toHaveBeenCalled()
  })
})
