import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TooltipProvider } from '@postxl/ui-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecipeComments } from './RecipeComments'
import { ApiError, foodly } from '../../api'
import type { RecipeComment } from '../../api/comments'
import type { Recipe } from '../../api/protocol'

const session = vi.hoisted(() => ({ me: 1 }))
vi.mock('../../catalog/CatalogProvider', () => ({
  useCurrentUserId: () => session.me,
  useUser: (id: number) => ({ id, name: { 1: 'Kolja', 2: 'Mara' }[id] ?? `U${id}`, profilePicture: null }),
}))

const recipe = (owner: number) => ({ id: 5, owner, editors: [], viewers: [] }) as unknown as Recipe

// A tiny in-memory stand-in for the stub storage, so a remount reads what was written ("after reload").
let stored: RecipeComment[]
let seq = 0

beforeEach(() => {
  session.me = 1
  stored = [{ id: 'm', user: 2, createdAt: '2026-11-20T10:00:00Z', text: 'Von Mara' }]
  vi.spyOn(foodly, 'listComments').mockImplementation(async () => [...stored])
  vi.spyOn(foodly, 'addComment').mockImplementation(async (_id, text) => {
    const c = { id: `n${++seq}`, user: session.me, createdAt: new Date().toISOString(), text: text.trim() }
    stored = [...stored, c]
    return c
  })
  vi.spyOn(foodly, 'deleteComment').mockImplementation(async (_id, commentId) => {
    stored = stored.filter((c) => c.id !== commentId)
  })
})

afterEach(() => vi.restoreAllMocks())

const renderComments = (owner: number) =>
  render(
    <TooltipProvider>
      <RecipeComments recipe={recipe(owner)} />
    </TooltipProvider>,
  )

describe('RecipeComments', () => {
  // Must stay first: React warns about a ref only once per component and file, so a delete button rendered by an
  // earlier test would let this pass without the fix.
  it('renders the delete button without a ref warning', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderComments(1)
    await screen.findByRole('button', { name: 'Kommentar löschen' })
    expect(error).not.toHaveBeenCalled()
  })

  it('keeps the heading and a skeleton while loading', () => {
    vi.mocked(foodly.listComments).mockReturnValue(new Promise(() => {}))
    renderComments(2)
    const heading = screen.getByRole('heading', { name: 'Kommentare' })
    expect(heading.closest('section')!.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByTestId('comments-skeleton')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Kommentar schreiben' })).toBeNull()
  })

  it('offers a retry when loading fails', async () => {
    vi.mocked(foodly.listComments).mockRejectedValueOnce(new Error('weg'))
    renderComments(2)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Kommentare konnten nicht geladen werden')
    expect(alert.textContent).toContain('weg')
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(screen.getByTestId('comments-skeleton')).toBeTruthy()
    expect(await screen.findByText('Von Mara')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Kommentare (1)' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(foodly.listComments).toHaveBeenCalledTimes(2)
  })

  it('shows a sent comment right away and again after a remount', async () => {
    const { unmount } = renderComments(2)
    expect(await screen.findByRole('heading', { name: 'Kommentare (1)' })).toBeTruthy()
    const send = screen.getByRole('button', { name: 'Senden' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)

    fireEvent.change(screen.getByRole('textbox', { name: 'Kommentar schreiben' }), { target: { value: 'Super!' } })
    fireEvent.click(send)
    expect(await screen.findByText('Super!')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Kommentare (2)' })).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'Kommentar schreiben' }) as HTMLTextAreaElement).value).toBe('')
    unmount()

    renderComments(2)
    expect(await screen.findByText('Super!')).toBeTruthy()
  })

  // #453: the reply cleared the field, dropping whatever was typed while sending.
  it('keeps the field read-only while sending and clears it on success', async () => {
    let reply!: (c: RecipeComment) => void
    vi.mocked(foodly.addComment).mockReturnValueOnce(
      new Promise((r) => {
        reply = r
      }),
    )
    renderComments(2)
    await screen.findByText('Von Mara')
    const field = screen.getByRole('textbox', { name: 'Kommentar schreiben' }) as HTMLTextAreaElement
    fireEvent.change(field, { target: { value: 'Super!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Senden' }))

    await waitFor(() => expect(field.readOnly).toBe(true))
    expect(field.getAttribute('aria-busy')).toBe('true')
    fireEvent.change(field, { target: { value: 'Super! Und noch' } })
    expect(field.value).toBe('Super!')

    reply({ id: 'n', user: 1, createdAt: '2026-12-08T10:00:00Z', text: 'Super!' })
    await waitFor(() => expect(field.readOnly).toBe(false))
    expect(field.value).toBe('')
  })

  it('keeps the text when sending fails', async () => {
    vi.mocked(foodly.addComment).mockRejectedValueOnce(new Error('kaputt'))
    renderComments(2)
    await screen.findByText('Von Mara')
    const field = screen.getByRole('textbox', { name: 'Kommentar schreiben' }) as HTMLTextAreaElement
    fireEvent.change(field, { target: { value: 'Super!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Senden' }))

    expect((await screen.findByRole('alert')).textContent).toContain('kaputt')
    expect(field.value).toBe('Super!')
    expect(field.readOnly).toBe(false)
  })

  it('offers delete on my own comment only, unless I own the recipe', async () => {
    stored.push({ id: 'k', user: 1, createdAt: '2026-11-21T10:00:00Z', text: 'Von mir' })
    const { unmount } = renderComments(2)
    await screen.findByText('Von mir')
    expect(screen.getAllByRole('button', { name: 'Kommentar löschen' })).toHaveLength(1)
    const mine = screen.getByText('Von mir').closest('li')!
    expect(within(mine).getByRole('button', { name: 'Kommentar löschen' })).toBeTruthy()
    unmount()

    renderComments(1)
    await screen.findByText('Von Mara')
    expect(screen.getAllByRole('button', { name: 'Kommentar löschen' })).toHaveLength(2)
  })

  it('deletes after confirming and shows the empty state', async () => {
    renderComments(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Kommentar löschen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    expect(await screen.findByText('Noch keine Kommentare')).toBeTruthy()
    expect(foodly.deleteComment).toHaveBeenCalledWith(5, 'm')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('explains a refusal by the server (403)', async () => {
    vi.mocked(foodly.deleteComment).mockRejectedValue(new ApiError('Access denied', 403, 'FORBIDDEN', true))
    renderComments(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Kommentar löschen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    const dialog = await screen.findByRole('alertdialog')
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Du darfst diesen Kommentar nicht löschen.')
  })

  it('keeps the dialog open with the error when deleting fails', async () => {
    vi.mocked(foodly.deleteComment).mockRejectedValue(new Error('Nicht erlaubt'))
    renderComments(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Kommentar löschen' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
    const dialog = await screen.findByRole('alertdialog')
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Nicht erlaubt')
    expect(screen.getByText('Von Mara')).toBeTruthy()
  })
})
