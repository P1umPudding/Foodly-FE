import { expect, it, vi } from 'vitest'
import { UploadCleanup, imageIdsOf } from './uploadCleanup'

const ref = (id: number) => ({ id, hash: `h${id}`, name: null })

function setup() {
  const remove = vi.fn().mockResolvedValue(undefined)
  return { remove, uploads: new UploadCleanup(remove) }
}

it('after a save deletes the uploads neither saved nor still in the draft, once', () => {
  const { remove, uploads } = setup()
  uploads.track(ref(1))
  uploads.track(ref(2))
  uploads.track(ref(3))
  uploads.observe([1, 2, 3])
  uploads.release([1], [2])
  expect(remove.mock.calls).toEqual([['h3']])
  uploads.release([1], [2])
  expect(remove).toHaveBeenCalledTimes(1)
})

it('a saved upload removed later goes with the next save without it', () => {
  const { remove, uploads } = setup()
  uploads.track(ref(1))
  uploads.observe([1])
  uploads.release([1])
  uploads.release([])
  expect(remove.mock.calls).toEqual([['h1']])
})

it('a save keeps an upload no rendered draft has shown yet; closing deletes it', () => {
  const { remove, uploads } = setup()
  uploads.track(ref(1))
  uploads.release([], [])
  expect(remove).not.toHaveBeenCalled()
  uploads.close([])
  expect(remove.mock.calls).toEqual([['h1']])
})

it('never deletes the loaded images, even when the same bytes were uploaded again', () => {
  const { remove, uploads } = setup()
  uploads.protect([5])
  uploads.track(ref(5))
  uploads.close([])
  expect(remove).not.toHaveBeenCalled()
})

it('close deletes what the last save lacks, and an upload landing afterwards at once', () => {
  const { remove, uploads } = setup()
  uploads.track(ref(1))
  uploads.track(ref(2))
  uploads.close([1])
  expect(remove.mock.calls).toEqual([['h2']])
  uploads.track(ref(3))
  expect(remove.mock.calls).toEqual([['h2'], ['h3']])
  uploads.reopen()
  uploads.track(ref(4))
  expect(remove).toHaveBeenCalledTimes(2)
})

it('ignores a failed delete', async () => {
  const remove = vi.fn().mockRejectedValue(new Error('404'))
  const uploads = new UploadCleanup(remove)
  uploads.track(ref(1))
  uploads.close([])
  await Promise.resolve()
  expect(remove).toHaveBeenCalledWith('h1')
})

it('imageIdsOf lists the Titelbild first', () => {
  expect(imageIdsOf({ mainImage: ref(2), images: [ref(1)] })).toEqual([2, 1])
  expect(imageIdsOf({ mainImage: null, images: [] })).toEqual([])
})
