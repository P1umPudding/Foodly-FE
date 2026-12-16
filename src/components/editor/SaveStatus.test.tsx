// #536: on the phone the status shows its text next to the icon (no more phone:sr-only), and never wraps or shrinks,
// so the header title gives way instead. Desktop keeps its old classes. jsdom has no layout, so the classes are what we can pin here.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SaveStatusIndicator } from './SaveStatus'

const noop = () => {}

describe('SaveStatusIndicator', () => {
  it.each([
    ['idle', 'Gespeichert'],
    ['saving', 'Speichert …'],
  ] as const)('%s: text visible on every width, icon in front, no wrapping', (state, text) => {
    const { container } = render(<SaveStatusIndicator status={{ state, at: null, error: null }} onRetry={noop} />)
    const label = screen.getByText(text)
    expect(label.className).not.toMatch(/sr-only|hidden/)
    const root = container.firstElementChild as HTMLElement
    expect(root.firstElementChild?.tagName.toLowerCase()).toBe('svg')
    expect(root.className).toContain('phone:whitespace-nowrap')
    expect(root.className).toContain('phone:shrink-0')
    expect(root.className).toContain('text-muted-foreground')
  })

  it('error: the phone shows the short "Fehler", screen readers keep "Nicht gespeichert", retry stays an icon button', () => {
    render(<SaveStatusIndicator status={{ state: 'error', at: null, error: new Error('offline') }} onRetry={noop} />)
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('phone:whitespace-nowrap')
    expect(alert.className).toContain('text-destructive')
    expect(screen.getByText('Nicht gespeichert').className).toContain('phone:sr-only')
    const short = screen.getByText('Fehler')
    expect(short.getAttribute('aria-hidden')).toBe('true')
    expect(short.className).toContain('phone:inline')
    expect(screen.getByRole('button', { name: 'Erneut versuchen' }).className).toContain('phone:size-10')
  })
})
