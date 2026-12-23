const share = vi.hoisted(() =>
  vi.fn<(options: { url?: string; files?: string[]; title?: string; dialogTitle?: string }) => Promise<unknown>>(),
)
vi.mock('@capacitor/share', () => ({ Share: { share } }))

import { shareNative, shareNativeFile } from './share'

beforeEach(() => {
  share.mockReset().mockResolvedValue({})
})

describe('shareNative', () => {
  it('opens the share sheet with the link', async () => {
    await shareNative({ url: 'https://foodly.example/recipes/5', title: 'Pasta' })
    expect(share).toHaveBeenCalledWith({
      url: 'https://foodly.example/recipes/5',
      title: 'Pasta',
      dialogTitle: 'Pasta',
    })
  })

  it('treats a cancelled sheet as done', async () => {
    share.mockRejectedValueOnce(new Error('Share canceled'))
    await expect(shareNative({ url: 'https://foodly.example/recipes/5' })).resolves.toBeUndefined()
  })

  it('shares a file by its URI', async () => {
    await expect(shareNativeFile({ uri: 'file:///cache/exports/a.zip', title: 'Rezepte' })).resolves.toBe(true)
    expect(share).toHaveBeenCalledWith({
      files: ['file:///cache/exports/a.zip'],
      title: 'Rezepte',
      dialogTitle: 'Rezepte',
    })
  })

  it('tells when the sheet for a file was closed', async () => {
    share.mockRejectedValueOnce(new Error('Share canceled'))
    await expect(shareNativeFile({ uri: 'file:///a.zip', title: 'Rezepte' })).resolves.toBe(false)
  })

  it('passes other failures on', async () => {
    share.mockRejectedValueOnce(new Error('Share API not available'))
    await expect(shareNative({ url: 'https://foodly.example/recipes/5' })).rejects.toThrow('not available')
  })
})
