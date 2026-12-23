const fs = vi.hoisted(() => ({
  rmdir: vi.fn<(o: object) => Promise<void>>(),
  writeFile: vi.fn<(o: { data: string }) => Promise<object>>(),
  appendFile: vi.fn<(o: { data: string }) => Promise<void>>(),
  getUri: vi.fn<(o: { path: string }) => Promise<{ uri: string }>>(),
}))
vi.mock('@capacitor/filesystem', () => ({ Filesystem: fs, Directory: { Cache: 'CACHE' } }))

import { CHUNK_BYTES, writeCacheFile } from './cacheFile'

beforeEach(() => {
  fs.rmdir.mockReset().mockRejectedValue(new Error('Folder does not exist'))
  fs.writeFile.mockReset().mockResolvedValue({})
  fs.appendFile.mockReset().mockResolvedValue()
  fs.getUri.mockReset().mockImplementation(({ path }) => Promise.resolve({ uri: `file:///cache/${path}` }))
})

const { signal } = new AbortController()
const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

it('writes the file in pieces that add up to it, after dropping earlier exports', async () => {
  const data = new Uint8Array(CHUNK_BYTES * 2 + 5).map((_, i) => i % 251)
  await expect(writeCacheFile(new Blob([data]), 'a.zip', signal)).resolves.toMatch(
    /^file:\/\/\/cache\/exports\/\d+\/a\.zip$/,
  )

  expect(fs.rmdir).toHaveBeenCalledWith({ path: 'exports', directory: 'CACHE', recursive: true })
  expect(fs.writeFile).toHaveBeenCalledWith(expect.objectContaining({ directory: 'CACHE', recursive: true }))
  expect(fs.appendFile).toHaveBeenCalledTimes(2)
  const pieces = [...fs.writeFile.mock.calls, ...fs.appendFile.mock.calls].map(([o]) => bytes(o.data))
  const written = new Uint8Array(await new Blob(pieces).arrayBuffer())
  expect(written.length).toBe(data.length)
  expect(written.every((b, i) => b === data[i])).toBe(true)
})

it('passes a failed write on', async () => {
  fs.writeFile.mockRejectedValue(new Error('disk full'))
  await expect(writeCacheFile(new Blob(['x']), 'a.zip', signal)).rejects.toThrow('disk full')
})

it('stops between two pieces once aborted', async () => {
  const controller = new AbortController()
  fs.appendFile.mockImplementationOnce(() => {
    controller.abort()
    return Promise.resolve()
  })
  const file = new Blob([new Uint8Array(CHUNK_BYTES * 4)])
  await expect(writeCacheFile(file, 'a.zip', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fs.appendFile).toHaveBeenCalledTimes(1)
})
