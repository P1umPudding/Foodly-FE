import { describe, expect, it } from 'vitest'
import { handOverPhoto, handedPhoto, releasePhoto } from './photoHandoff'

describe('photoHandoff', () => {
  it('keeps one photo by its id until released', () => {
    const photo = new Blob(['a'], { type: 'image/jpeg' })
    const id = handOverPhoto(photo)
    expect(handedPhoto(id)).toBe(photo)
    expect(handedPhoto(id)).toBe(photo)
    releasePhoto(id)
    expect(handedPhoto(id)).toBeNull()
  })

  it('a newer photo replaces one never used', () => {
    const first = handOverPhoto(new Blob(['a']))
    const second = handOverPhoto(new Blob(['b']))
    expect(handedPhoto(first)).toBeNull()
    expect(handedPhoto(second)).not.toBeNull()
    releasePhoto(first)
    expect(handedPhoto(second)).not.toBeNull()
  })
})
