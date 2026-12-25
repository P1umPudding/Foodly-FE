import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearUserStorage } from '../api/userStorage'
import { setCookView, setTextSize, useCookView, useTextSize } from './settings'

afterEach(() => {
  vi.restoreAllMocks()
  // Also drops a value kept in memory by a failed write.
  setCookView('steps')
  setTextSize(2)
  localStorage.clear()
})

const read = () => renderHook(() => [useCookView(), useTextSize()] as const).result

describe('cook settings', () => {
  it('default to step by step in the middle size, also for invalid values', () => {
    expect(read().current).toEqual(['steps', 2])
    localStorage.setItem('foodly.cook.view', 'pages')
    localStorage.setItem('foodly.cook.textSize', '7')
    expect(read().current).toEqual(['steps', 2])
    localStorage.setItem('foodly.cook.textSize', '')
    expect(read().current).toEqual(['steps', 2])
  })

  it('are stored for the device and survive signing out', () => {
    const result = read()
    act(() => {
      setCookView('all')
      setTextSize(4)
    })
    expect(result.current).toEqual(['all', 4])
    clearUserStorage()
    expect(read().current).toEqual(['all', 4])
  })

  it('work until the reload without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const result = read()
    expect(result.current).toEqual(['steps', 2])
    act(() => {
      setCookView('all')
      setTextSize(0)
    })
    expect(result.current).toEqual(['all', 0])
  })
})
