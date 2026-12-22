const native = vi.hoisted(() => ({
  on: false,
  write: vi.fn<(file: Blob, name: string) => Promise<string>>(),
  share: vi.fn<(o: object) => Promise<boolean>>(),
}))
vi.mock('../native/platform', () => ({ isNative: () => native.on }))
vi.mock('../native/cacheFile', () => ({ writeCacheFile: native.write }))
vi.mock('../native/share', () => ({ shareNativeFile: native.share }))

import { saveFile } from './saveFile'

const file = new Blob(['x'])
const { signal } = new AbortController()
let clicked: { href: string; download: string }[]

beforeEach(() => {
  clicked = []
  native.on = false
  native.write.mockReset().mockResolvedValue('file:///cache/a.zip')
  native.share.mockReset().mockResolvedValue(true)
  URL.createObjectURL = () => 'blob:a'
  URL.revokeObjectURL = () => {}
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download })
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

it('downloads on the web', async () => {
  await saveFile(file, 'a.zip', 'Rezepte', signal)
  expect(clicked).toEqual([{ href: 'blob:a', download: 'a.zip' }])
  expect(native.write).not.toHaveBeenCalled()
})

it('saves and shares in the app', async () => {
  native.on = true
  await saveFile(file, 'a.zip', 'Rezepte', signal)
  expect(native.write).toHaveBeenCalledWith(file, 'a.zip', signal)
  expect(native.share).toHaveBeenCalledWith({ uri: 'file:///cache/a.zip', title: 'Rezepte' })
  expect(clicked).toEqual([])
})
