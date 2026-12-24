// Separate from TagPicker.test.tsx: that file mocks the catalog; here the real CatalogProvider loads the tags.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CatalogProvider } from '../../catalog/CatalogProvider'
import { TagPicker } from './TagPicker'

const listTags = vi.fn()
vi.mock('../../api', () => ({
  foodly: {
    listTags: () => listTags(),
    searchTags: () => Promise.resolve([]),
    me: () => Promise.resolve({ id: 1, name: 'Kolja', profilePicture: null }),
    listIngredients: () => Promise.resolve([]),
    listCategories: () => Promise.resolve([]),
    offline: { onSynced: () => () => {} },
    getUsers: () => Promise.resolve([]),
  },
}))

describe('TagPicker when the tag catalog failed', () => {
  it('says so, keeps the chips and loads the tags again on retry', async () => {
    let answer: (tags: unknown[]) => void = () => {}
    listTags
      .mockReturnValueOnce(Promise.reject(new Error('HTTP 503')))
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const onChange = vi.fn()
    render(
      <CatalogProvider>
        <TagPicker inputId="tags" value={['Vegan']} onChange={onChange} onReplace={() => {}} />
      </CatalogProvider>,
    )

    await screen.findByText('Tags konnten nicht geladen werden.')
    fireEvent.click(screen.getByRole('button', { name: 'Vegan entfernen' }))
    expect(onChange).toHaveBeenCalledWith([])

    const retry = screen.getByRole('button', { name: 'Erneut versuchen' })
    retry.focus()
    fireEvent.click(retry)
    await screen.findByText('Tags werden geladen …')
    // Focus goes back to the field instead of <body>, without opening the suggestions.
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
    expect(screen.getByRole('combobox').getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Tags werden geladen …').closest('[role=status]')).not.toBeNull()
    expect(screen.getByRole('combobox')).toBeTruthy()
    await act(async () => answer([{ id: 'Scharf', svg: null }]))
    expect(screen.queryByText('Tags konnten nicht geladen werden.')).toBeNull()
    expect(screen.queryByText('Tags werden geladen …')).toBeNull()
    expect(listTags).toHaveBeenCalledTimes(2)

    fireEvent.focus(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: 'Scharf' })).toBeTruthy()
  })
})
