import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as motion from '../lib/reducedMotion'
import { setViewport } from '../test/viewport'
import { SLIDE_OUT_MS, useSlideOut } from './useSlideOut'

beforeEach(() => {
  vi.useFakeTimers()
  setViewport(390)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function leaving() {
  const then = vi.fn()
  const hook = renderHook(() => useSlideOut())
  act(() => hook.result.current.leave(then))
  return { then, ...hook }
}

describe('useSlideOut', () => {
  it('lets the sheet slide out before the caller hears of it', () => {
    const { then, result } = leaving()
    expect(result.current.leaving).toBe(true)
    expect(then).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(SLIDE_OUT_MS))
    expect(then).toHaveBeenCalledTimes(1)
  })

  it('tells the caller at once with reduced motion', () => {
    vi.spyOn(motion, 'reducedMotion').mockReturnValue(true)
    expect(leaving().then).toHaveBeenCalledTimes(1)
  })

  it('tells the caller at once on the desktop', () => {
    setViewport(1200)
    expect(leaving().then).toHaveBeenCalledTimes(1)
  })

  it('says nothing once it is gone', () => {
    const { then, unmount } = leaving()
    unmount()
    act(() => void vi.advanceTimersByTime(SLIDE_OUT_MS))
    expect(then).not.toHaveBeenCalled()
  })
})
