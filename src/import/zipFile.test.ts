import { Inflate, strFromU8, strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { isZip, readZip } from './zipFile'

const blob = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>])
const sample = () =>
  zipSync({ 'a.txt': strToU8('Hallo Käse'), 'images/b.bin': [new Uint8Array([1, 2, 3]), { level: 0 }] })

describe('readZip', () => {
  it('reads deflated and stored entries one at a time', async () => {
    const entries = await readZip(blob(sample()))
    expect(entries.map((e) => e.path)).toEqual(['a.txt', 'images/b.bin'])
    expect(strFromU8(await entries[0].read(100))).toBe('Hallo Käse')
    expect([...(await entries[1].read(100))]).toEqual([1, 2, 3])
  })

  it('finds the directory behind an archive comment', async () => {
    const zip = sample()
    const comment = strToU8('ein Kommentar')
    zip[zip.length - 2] = comment.length
    expect(await readZip(blob(new Uint8Array([...zip, ...comment])))).toHaveLength(2)
  })

  it('stops an entry at the limit, however small the directory says it is', async () => {
    const zip = zipSync({ 'bomb.txt': new Uint8Array(3_000_000) })
    expect(zip.length).toBeLessThan(10_000)
    const view = new DataView(zip.buffer)
    // The uncompressed size in the directory entry, right before the end record.
    const directory = view.getUint32(zip.length - 22 + 16, true)
    view.setUint32(directory + 24, 10, true)
    const [entry] = await readZip(blob(zip))
    await expect(entry.read(1_000_000)).rejects.toMatchObject({ kind: 'too-large' })
    expect(await entry.read(3_000_000)).toHaveLength(3_000_000)
  })

  it('stops a bomb before it fills the memory', async () => {
    const [entry] = await readZip(blob(zipSync({ 'bomb.txt': new Uint8Array(60_000_000) })))
    const pushed = vi.spyOn(Inflate.prototype, 'push')
    await expect(entry.read(1_000_000)).rejects.toMatchObject({ kind: 'too-large' })
    // At most 1032 times as much comes out before the limit is checked.
    expect(Math.max(...pushed.mock.calls.map(([piece]) => piece.length))).toBeLessThanOrEqual(16 * 1024)
    pushed.mockRestore()
  })

  it('refuses a stored entry over the limit, an encrypted one and broken files', async () => {
    const [, stored] = await readZip(blob(sample()))
    await expect(stored.read(2)).rejects.toMatchObject({ kind: 'too-large' })

    const locked = sample()
    const view = new DataView(locked.buffer)
    view.setUint16(view.getUint32(locked.length - 22 + 16, true) + 8, 1, true)
    const [entry] = await readZip(blob(locked))
    await expect(entry.read(100)).rejects.toMatchObject({ kind: 'encrypted' })

    await expect(readZip(blob(sample().slice(0, 60)))).rejects.toMatchObject({ kind: 'broken' })
    // The end is there, the start is missing: offsets point nowhere sensible.
    await expect(readZip(blob(sample().slice(40)))).rejects.toMatchObject({ kind: 'broken' })
  })

  it('tells a ZIP by its first bytes', async () => {
    expect(await isZip(blob(sample()))).toBe(true)
    expect(await isZip(new Blob(['{"a":1}']))).toBe(false)
    expect(await isZip(new Blob([]))).toBe(false)
  })
})
