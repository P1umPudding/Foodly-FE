import { describe, expect, it } from 'vitest'
import { remainingQuantity, totalQuantity, type Quantity } from './shopping'

const q = (amount: number | null, unit: string | null = null): Quantity => ({ amount, unit })
const UNKNOWN = q(null)

// The backend's own cases (Foodly-FE #886).
describe('amounts per recipe', () => {
  it('add up, or are unknown', () => {
    expect(totalQuantity([])).toEqual(UNKNOWN)
    expect(totalQuantity([q(200, 'g'), q(0.3, 'kg')])).toEqual(q(500, 'g'))
    expect(totalQuantity([UNKNOWN, q(5, 'g'), q(5, 'g')])).toEqual(UNKNOWN)
    expect(totalQuantity([q(1, 'g'), q(1, 'Stück'), q(1, 'g')])).toEqual(UNKNOWN)
  })

  it('come off again, converted', () => {
    expect(remainingQuantity(q(500, 'g'), q(200, 'g'))).toEqual(q(300, 'g'))
    expect(remainingQuantity(q(300, 'g'), q(0.2, 'KG'))).toEqual(q(100, 'g'))
    expect(remainingQuantity(q(1, 'l'), q(250, 'ml'))).toEqual(q(750, 'ml'))
    // 1 kg + 0,0625 kg is stored as 1,063 kg.
    expect(remainingQuantity(q(1.063, 'kg'), q(0.0625, 'kg'))).toEqual(q(1, 'kg'))
    expect(remainingQuantity(q(3), q(1))).toEqual(q(2))
    for (const part of [UNKNOWN, q(2, 'Stück'), q(2)]) expect(remainingQuantity(q(150, 'g'), part)).toBeNull()
    expect(remainingQuantity(UNKNOWN, q(2))).toBeNull()
  })
})
