import { describe, expect, it } from 'vitest'
import { dragSteps, momentumSteps, pad2, parseWheelText, stepValue } from './wheel'

const minutes = { max: 59, wrap: true }
const hours = { max: 99, wrap: false }

describe('stepValue', () => {
  it('wraps minutes and seconds around 59/00', () => {
    expect(stepValue(59, 1, minutes)).toBe(0)
    expect(stepValue(0, -1, minutes)).toBe(59)
    expect(stepValue(55, 10, minutes)).toBe(5)
  })
  it('stops hours at 0 and 99', () => {
    expect(stepValue(0, -1, hours)).toBe(0)
    expect(stepValue(95, 10, hours)).toBe(99)
    expect(stepValue(3, 1, hours)).toBe(4)
  })
})

describe('dragSteps', () => {
  it('snaps to whole rows, upward = larger', () => {
    expect(dragSteps(-41)).toBe(1)
    expect(dragSteps(-19)).toBe(0)
    expect(dragSteps(-61)).toBe(2)
    expect(dragSteps(80)).toBe(-2)
  })
})

describe('momentumSteps', () => {
  it('adds steps against the flick direction, capped at 10', () => {
    expect(momentumSteps(-0.5)).toBe(4)
    expect(momentumSteps(0.5)).toBe(-4)
    expect(momentumSteps(-5)).toBe(10)
    expect(momentumSteps(0.01)).toBe(0)
  })
})

describe('parseWheelText', () => {
  it('accepts up to two digits within the range, empty as 0', () => {
    expect(parseWheelText('7', 59)).toBe(7)
    expect(parseWheelText('07', 59)).toBe(7)
    expect(parseWheelText('', 59)).toBe(0)
    expect(parseWheelText('99', 99)).toBe(99)
  })
  it('rejects out-of-range values and non-digits', () => {
    expect(parseWheelText('60', 59)).toBeNull()
    expect(parseWheelText('100', 99)).toBeNull()
    expect(parseWheelText('a', 59)).toBeNull()
    expect(parseWheelText('-1', 59)).toBeNull()
  })
})

it('pads to two digits', () => {
  expect(pad2(5)).toBe('05')
  expect(pad2(42)).toBe('42')
})
