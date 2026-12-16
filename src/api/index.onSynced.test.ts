// foodly.offline.onSynced (#636): one notice per finished sync pass, whoever started it, none for a skipped one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { seedSession } from '../test/auth'

const h = vi.hoisted(() => ({ pass: null as Promise<'done' | 'skipped'> | null }))

vi.mock('./offline/sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./offline/sync')>()),
  syncOffline: () => h.pass,
}))

let foodly: typeof import('.').foodly

beforeEach(async () => {
  vi.stubEnv('VITE_MOCK', '')
  vi.resetModules()
  localStorage.clear()
  seedSession({ userId: 1 })
  ;({ foodly } = await import('.'))
})
afterEach(() => vi.unstubAllEnvs())

it('notifies once per finished pass, also when two callers join it', async () => {
  const handler = vi.fn()
  const stop = foodly.offline.onSynced(handler)
  h.pass = Promise.resolve('done')
  await Promise.all([foodly.offline.sync(), foodly.offline.sync()])
  await Promise.resolve()
  expect(handler).toHaveBeenCalledTimes(1)

  stop()
  h.pass = Promise.resolve('done')
  await foodly.offline.sync()
  await Promise.resolve()
  expect(handler).toHaveBeenCalledTimes(1)
})

it('does not notify a skipped or failed pass', async () => {
  const handler = vi.fn()
  foodly.offline.onSynced(handler)
  h.pass = Promise.resolve('skipped')
  await foodly.offline.sync()
  h.pass = Promise.reject(new Error('boom'))
  await expect(foodly.offline.sync()).rejects.toThrow('boom')
  await Promise.resolve()
  expect(handler).not.toHaveBeenCalled()
})
