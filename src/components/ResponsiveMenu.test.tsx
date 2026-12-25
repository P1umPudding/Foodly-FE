import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { forwardRef, type ComponentPropsWithoutRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Camera, FilePlus } from 'lucide-react'
import { ResponsiveMenu, type MenuItem } from './ResponsiveMenu'
import { setViewport } from '../test/viewport'

const Trigger = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<'button'>>(function Trigger(props, ref) {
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

  it.each(['✕', 'Escape', 'outside'])(
    'closing the sheet by %s runs nothing and leads back to the trigger',
    async (by) => {
      setViewport(375)
      const { first, items } = entries()
      const trigger = setup(items)
      fireEvent.click(trigger)
      const sheet = await screen.findByRole('dialog')
      if (by === '✕') fireEvent.click(within(sheet).getByRole('button', { name: 'Schließen' }))
      else if (by === 'Escape') fireEvent.keyDown(sheet, { key: 'Escape' })
      else {
        // Radix listens for outside presses only from the next tick on.
        await act(() => new Promise((done) => setTimeout(done)))
        fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' })
      }
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(trigger))
      expect(first).not.toHaveBeenCalled()
    },
  )

  it('ignores further taps while the sheet slides out', async () => {
    setViewport(375)
    const [first, second, toggle] = [vi.fn(), vi.fn(), vi.fn()]
    // The sheet stays mounted for its exit animation.
    const style = document.createElement('style')
    style.textContent = '[role=dialog][data-state=closed] { animation-name: out !important }'
    document.head.append(style)
    // Radix escapes the animation's name; jsdom has neither `CSS` nor AnimationEvent.
    vi.stubGlobal('CSS', { escape: (name: string) => name })
    onTestFinished(() => {
      style.remove()
      vi.unstubAllGlobals()
    })
    fireEvent.click(
      setup([
        { label: 'Nach unten', onSelect: first },
        { label: 'Nach oben', onSelect: second },
        { label: 'Abhaken', onSelect: toggle, state: 'toggle', checked: false },
      ]),
    )
    const menu = await screen.findByRole('menu')
    const [down, up] = within(menu).getAllByRole('menuitem')
    fireEvent.click(down)
    expect(down.isConnected).toBe(true)
    fireEvent.click(up)
    fireEvent.click(within(menu).getByRole('menuitemcheckbox'))
    const ended = Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'out' })
    fireEvent(screen.getByRole('dialog', { hidden: true }), ended)
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1))
    expect(second).not.toHaveBeenCalled()
    expect(toggle).not.toHaveBeenCalled()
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

  const openMenu = async (trigger: HTMLElement, width: number) => {
    if (width > 760) fireEvent.keyDown(trigger, { key: 'Enter' })
    else fireEvent.click(trigger)
    return screen.findByRole('menu')
  }

  describe.each([1200, 375])('at %i px', (width) => {
    beforeEach(() => setViewport(width))

    it('reaches a blocked entry and reads its hint, but does not run it', async () => {
      const onSelect = vi.fn()
      const menu = await openMenu(
        setup([{ label: 'Kopieren', icon: FilePlus, onSelect, blocked: true, describedBy: 'hint' }]),
        width,
      )
      const entry = within(menu).getByRole('menuitem', { name: 'Kopieren' })
      expect(entry.getAttribute('aria-disabled')).toBe('true')
      expect(entry.getAttribute('aria-describedby')).toBe('hint')
      expect(entry.hasAttribute('disabled') || entry.hasAttribute('data-disabled')).toBe(false)
      fireEvent.click(entry)
      expect(onSelect).not.toHaveBeenCalled()
    })

    it('shows a toggle on and off and stays open', async () => {
      const onSelect = vi.fn()
      const menu = await openMenu(
        setup([
          { label: 'An', onSelect, state: 'toggle', checked: true },
          { label: 'Aus', onSelect, state: 'toggle', checked: false },
        ]),
        width,
      )
      const states = within(menu).getAllByRole('menuitemcheckbox')
      expect(states.map((s) => s.getAttribute('aria-checked'))).toEqual(['true', 'false'])
      expect([...menu.querySelectorAll('[role=switch]')].map((s) => s.getAttribute('data-state'))).toEqual([
        'checked',
        'unchecked',
      ])
      fireEvent.click(states[1])
      expect(onSelect).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('menu')).toBe(menu)
    })

    it('marks the chosen radio entry; entries with the same name stay apart', async () => {
      const second = vi.fn()
      const menu = await openMenu(
        setup([
          { key: '1', label: 'Familie', onSelect: vi.fn(), state: 'radio', checked: true },
          { key: '2', label: 'Familie', onSelect: second, state: 'radio', checked: false },
        ]),
        width,
      )
      const entries = within(menu).getAllByRole('menuitemradio', { name: 'Familie' })
      expect(entries.map((e) => e.getAttribute('aria-checked'))).toEqual(['true', 'false'])
      fireEvent.click(entries[1])
      await waitFor(() => expect(second).toHaveBeenCalledTimes(1))
    })

    it('returns the focus to the trigger, unless the entry places it', async () => {
      const order: string[] = []
      const trigger = setup([
        { label: 'Nach oben', onSelect: () => order.push('hoch') },
        { label: 'Entfernen', onSelect: () => order.push('weg'), focus: () => order.push('Fokus') },
      ])
      fireEvent.click(within(await openMenu(trigger, width)).getByRole('menuitem', { name: 'Nach oben' }))
      await waitFor(() => expect(document.activeElement).toBe(trigger))
      expect(order).toEqual(['hoch'])

      const focus = vi.spyOn(trigger, 'focus')
      fireEvent.click(within(await openMenu(trigger, width)).getByRole('menuitem', { name: 'Entfernen' }))
      await waitFor(() => expect(order).toEqual(['hoch', 'weg', 'Fokus']))
      expect(focus).not.toHaveBeenCalled()
    })

    it('does nothing when disabled', () => {
      render(
        <ResponsiveMenu
          disabled
          trigger={<Trigger>Zu</Trigger>}
          title="Zu"
          items={[{ label: 'Eintrag', onSelect: vi.fn() }]}
        />,
      )
      const trigger = screen.getByRole('button', { name: 'Zu' })
      fireEvent.keyDown(trigger, { key: 'Enter' })
      fireEvent.click(trigger)
      expect(screen.queryByRole('menu')).toBeNull()
    })
  })

  // On the phone the entries are buttons, which the browser clicks on these keys.
  it.each(['Enter', ' '])('switches a toggle by keyboard on the desktop (%j) and keeps the menu open', async (key) => {
    setViewport(1200)
    const onSelect = vi.fn()
    const menu = await openMenu(setup([{ label: 'An', onSelect, state: 'toggle', checked: true }]), 1200)
    fireEvent.keyDown(within(menu).getByRole('menuitemcheckbox'), { key })
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('menu')).toBe(menu)
  })

  it('stays open across the breakpoint', async () => {
    setViewport(1200)
    await openMenu(setup(entries().items), 1200)
    setViewport(375)
    expect(await screen.findByRole('dialog', { name: 'Neues Rezept' })).toBeTruthy()
  })
})
