import { afterEach, describe, expect, it, vi } from 'vitest'

const getPhoto = vi.fn()
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto },
  CameraResultType: { DataUrl: 'dataUrl' },
  CameraSource: { Prompt: 'PROMPT', Camera: 'CAMERA' },
}))

import { dataUrlToBlob, isCameraUnavailable, takeCameraPhoto, takeQrPhoto, takeRecipePhoto } from './camera'

afterEach(() => getPhoto.mockReset())

describe('takeRecipePhoto', () => {
  it('asks for camera or library and returns the photo as a Blob', async () => {
    getPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAEC' })
    const blob = await takeRecipePhoto()
    expect(getPhoto).toHaveBeenCalledWith(
      expect.objectContaining({ resultType: 'dataUrl', source: 'PROMPT', promptLabelHeader: 'Rezeptfoto' }),
    )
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

describe('takeCameraPhoto (#962)', () => {
  it('goes straight to the camera', async () => {
    getPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAEC' })
    expect((await takeCameraPhoto())?.size).toBe(3)
    expect(getPhoto).toHaveBeenCalledWith(expect.objectContaining({ resultType: 'dataUrl', source: 'CAMERA' }))
  })

  it('a cancelled camera is no error', async () => {
    getPhoto.mockRejectedValue(new Error('User cancelled photos app'))
    expect(await takeCameraPhoto()).toBeNull()
  })

  it('tells a refused or missing camera from other failures', () => {
    for (const message of [
      'User denied access to camera',
      "Device doesn't have a camera available",
      'Unable to resolve camera activity',
    ])
      expect(isCameraUnavailable(new Error(message))).toBe(true)
    expect(isCameraUnavailable(new Error('Unable to process image'))).toBe(false)
  })
})

describe('takeQrPhoto', () => {
  it('uses the same prompt, headed for the QR code', async () => {
    getPhoto.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAEC' })
    expect((await takeQrPhoto())?.size).toBe(3)
    expect(getPhoto).toHaveBeenCalledWith(expect.objectContaining({ source: 'PROMPT', promptLabelHeader: 'QR-Code' }))
  })

  it('a cancelled prompt is no error', async () => {
    getPhoto.mockRejectedValue(new Error('User cancelled photos app'))
    expect(await takeQrPhoto()).toBeNull()
  })
})

describe('dataUrlToBlob', () => {
  it('keeps the type', () => {
    expect(dataUrlToBlob('data:image/png;base64,AAAA').type).toBe('image/png')
  })
})
