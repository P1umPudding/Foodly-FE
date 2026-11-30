import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectionType, onConnectionTypeChange } from './network'

function setConnection(connection: unknown) {
  Object.defineProperty(navigator, 'connection', { value: connection, configurable: true })
}

describe('connectionType on the web', () => {
  afterEach(() => setConnection(undefined))

  it('counts Wi-Fi and Ethernet as Wi-Fi', async () => {
    setConnection({ type: 'wifi' })
    expect(await connectionType()).toBe('wifi')
    setConnection({ type: 'ethernet' })
    expect(await connectionType()).toBe('wifi')
  })

  it('counts cellular and other reported types as mobile', async () => {
    setConnection({ type: 'cellular' })
    expect(await connectionType()).toBe('mobile')
    setConnection({ type: 'none' })
    expect(await connectionType()).toBe('mobile')
  })

  it('counts a browser without a type as Wi-Fi (desktop)', async () => {
    setConnection({})
    expect(await connectionType()).toBe('wifi')
    setConnection(undefined)
    expect(await connectionType()).toBe('wifi')
  })

  it('reports no changes', () => {
    const fn = vi.fn()
    const unsubscribe = onConnectionTypeChange(fn)
    expect(typeof unsubscribe).toBe('function')
    unsubscribe()
    expect(fn).not.toHaveBeenCalled()
  })
})
