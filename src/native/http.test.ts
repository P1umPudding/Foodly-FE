import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { get } }))

import { nativeGetText } from './http'

beforeEach(() => get.mockReset())

describe('nativeGetText', () => {
  it('gets the page as text through CapacitorHttp, with timeouts', async () => {
    get.mockResolvedValue({ status: 200, data: '<html></html>', headers: {}, url: 'https://example.com/r' })

    await expect(nativeGetText('https://example.com/r', 15000)).resolves.toEqual({ status: 200, data: '<html></html>' })
    expect(get).toHaveBeenCalledWith({
      url: 'https://example.com/r',
      responseType: 'text',
      connectTimeout: 15000,
      readTimeout: 15000,
    })
  })

  it('turns an already parsed JSON body back into text', async () => {
    get.mockResolvedValue({ status: 200, data: { '@type': 'Recipe' }, headers: {}, url: '' })

    await expect(nativeGetText('https://example.com/r.json', 15000)).resolves.toEqual({
      status: 200,
      data: '{"@type":"Recipe"}',
    })
  })
})
