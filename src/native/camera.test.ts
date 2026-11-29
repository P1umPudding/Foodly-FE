import { afterEach, describe, expect, it, vi } from 'vitest'

const getPhoto = vi.fn()
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto },
  CameraResultType: { DataUrl: 'dataUrl' },
  CameraSource: { Prompt: 'PROMPT' },
}))

import { dataUrlToBlob, takeRecipePhoto } from './camera'

afterEach(() => getPhoto.mockReset())

describe('takeRecipePhoto', () => {
  it('asks for camera or library and returns the photo as a Blob', async () => {
    getPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAEC' })
    const blob = await takeRecipePhoto()
    expect(getPhoto).toHaveBeenCalledWith(expect.objectContaining({ resultType: 'dataUrl', source: 'PROMPT' }))
    expect(blob?.type).toBe('image/jpeg')
    expect(blob?.size).toBe(3)
  })

  it('a cancelled prompt is no error', async () => {
    getPhoto.mockRejectedValue(new Error('User cancelled photos app'))
    expect(await takeRecipePhoto()).toBeNull()
  })

  it('other failures reach the caller', async () => {
    getPhoto.mockRejectedValue(new Error('Camera unavailable'))
    await expect(takeRecipePhoto()).rejects.toThrow('Camera unavailable')
  })
})

describe('dataUrlToBlob', () => {
  it('keeps the type', () => {
    expect(dataUrlToBlob('data:image/png;base64,AAAA').type).toBe('image/png')
  })
})
