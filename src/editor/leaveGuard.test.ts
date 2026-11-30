import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardLeave, resetLeaveGuardForTests, setLeaveGuard } from './leaveGuard'

afterEach(() => resetLeaveGuardForTests())

describe('leaveGuard', () => {
  it('lets leaving through when nothing holds it', () => {
    expect(guardLeave(() => {})).toBe(false)
  })

  it('hands the way out to the guard', () => {
    const guard = vi.fn()
    setLeaveGuard(guard)
    const proceed = () => {}
    expect(guardLeave(proceed)).toBe(true)
    expect(guard).toHaveBeenCalledWith(proceed)
  })

  it('a release only clears its own guard', () => {
    const release = setLeaveGuard(() => {})
    const newer = vi.fn()
    setLeaveGuard(newer)
    release()
    expect(guardLeave(() => {})).toBe(true)
    expect(newer).toHaveBeenCalled()
  })
})
