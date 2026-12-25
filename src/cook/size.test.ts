import { describe, expect, it } from 'vitest'
import {
  FACTOR_SERIES,
  clampSize,
  cookHref,
  formatSize,
  parseSize,
  parseSizeInput,
  sizeLimits,
  stepFactor,
  stepServings,
  withSize,
  sizeOnly,
} from './size'

const params = (query: string) => new URLSearchParams(query)

describe('parseSize, portions recipe (sizeNumber 4)', () => {
  it('reads ?servings as a factor of the base', () => {
    expect(parseSize(params('servings=8'), 4)).toBe(2)
    expect(parseSize(params('servings=1'), 4)).toBe(0.25)
    expect(parseSize(params('servings=1.25'), 4)).toBe(1.25 / 4)
    expect(parseSize(params('servings=0.25'), 4)).toBe(0.25 / 4)
    expect(parseSize(params('servings=999'), 4)).toBe(999 / 4)
  })

  it.each(['', 'abc', '0', '007', '-2', '2,5', '2.555', '0.24', '999.01', '1e1', ' 3', '99999999999999999999'])(
    'treats servings=%j as factor 1',
    (value) => {
      expect(parseSize(params(`servings=${encodeURIComponent(value)}`), 4)).toBe(1)
    },
  )

  it('is factor 1 without a param', () => {
    expect(parseSize(params(''), 4)).toBe(1)
  })

  it('ignores ?factor, which belongs to fixed-size recipes', () => {
    expect(parseSize(params('factor=2'), 4)).toBe(1)
    expect(parseSize(params('factor=2&servings=2'), 4)).toBe(0.5)
  })
})

describe('parseSize, fixed-size recipe', () => {
  it.each(FACTOR_SERIES)('accepts the series value %s', (factor) => {
    expect(parseSize(params(`factor=${factor}`), null)).toBe(factor)
  })

  it.each([0.1, 1.25, 3, 7.5, 20])('accepts %s', (factor) => {
    expect(parseSize(params(`factor=${factor}`), null)).toBe(factor)
  })

  it.each(['', 'abc', '0', '-1', '1,3', '1.333', '0.09', '20.01', 'Infinity', 'NaN', '0x2', '2e0', '+1.5', ' 2'])(
    'treats factor=%j as factor 1',
    (value) => {
      expect(parseSize(params(`factor=${encodeURIComponent(value)}`), null)).toBe(1)
    },
  )

  it('ignores ?servings', () => {
    expect(parseSize(params('servings=8'), null)).toBe(1)
  })

  // Old data: a count of 0 or below is no portions recipe (hasPortions), so the factor applies.
  it.each([0, -2])('treats sizeNumber %s as fixed size', (sizeNumber) => {
    expect(parseSize(params('factor=2&servings=8'), sizeNumber)).toBe(2)
  })
})

describe('withSize', () => {
  it('writes servings for portions recipes and keeps other params', () => {
    expect(withSize(params('q=x'), 1.5, 4).toString()).toBe('q=x&servings=6')
  })

  it('writes factor for fixed-size recipes', () => {
    expect(withSize(params(''), 0.75, null).toString()).toBe('factor=0.75')
  })

  it('drops the size at factor 1 and replaces an old value', () => {
    expect(withSize(params('servings=6&factor=2&q=x'), 1, 4).toString()).toBe('q=x')
    expect(withSize(params('factor=2'), 0.5, null).toString()).toBe('factor=0.5')
  })

  it('round-trips every value the steppers produce', () => {
    for (const factor of FACTOR_SERIES) {
      expect(parseSize(withSize(params(''), factor, null), null)).toBe(factor)
    }
    for (let servings = 1; servings <= 12; servings++) {
      expect(parseSize(withSize(params(''), servings / 4, 4), 4)).toBe(servings / 4)
    }
  })

  it('round-trips typed decimals', () => {
    for (const value of [0.25, 1.25, 2.5, 12.75, 999]) {
      expect(withSize(params(''), value / 3, 3).toString()).toBe(`servings=${value}`)
      expect(parseSize(withSize(params(''), value / 3, 3), 3)).toBe(value / 3)
    }
    for (const factor of [0.1, 1.25, 3, 20]) {
      expect(parseSize(withSize(params(''), factor, null), null)).toBe(factor)
    }
  })

  it('round-trips whole servings for a fractional base', () => {
    expect(withSize(params(''), 3 / 2.5, 2.5).toString()).toBe('servings=3')
    expect(parseSize(params('servings=3'), 2.5)).toBe(3 / 2.5)
  })
})

describe('cookHref', () => {
  it('names the servings, also at the default', () => {
    expect(cookHref(5, 1, 4)).toBe('/recipes/5/cook?servings=4')
    expect(cookHref(5, 2, 4)).toBe('/recipes/5/cook?servings=8')
  })

  it('names a factor other than 1 for fixed-size recipes', () => {
    expect(cookHref(5, 1, null)).toBe('/recipes/5/cook')
    expect(cookHref(5, 1.5, null)).toBe('/recipes/5/cook?factor=1.5')
  })

  it('names a fractional default', () => {
    expect(cookHref(5, 1, 2.5)).toBe('/recipes/5/cook?servings=2.5')
    expect(cookHref(5, 1, 1200)).toBe('/recipes/5/cook?servings=1200')
  })

  // Old data can have more places than the URL; the rounded count still means the original size.
  it('reads the rounded default as factor 1', () => {
    expect(cookHref(5, 1, 2.333)).toBe('/recipes/5/cook?servings=2.33')
    expect(parseSize(params('servings=2.33'), 2.333)).toBe(1)
  })
})

describe('typed sizes', () => {
  it.each([
    ['1,25', 1.25],
    ['1.25', 1.25],
    [' 3 ', 3],
    [',5', 0.5],
    ['2,', 2],
    ['1,239', 1.239],
  ])('reads %j', (text, value) => {
    expect(parseSizeInput(text)).toBe(value)
  })

  it.each(['', ' ', '0', '0,0', '-2', 'abc', '1e3', '1,2,3', '1.000,5', '×3', ','])('rejects %j', (text) => {
    expect(parseSizeInput(text)).toBeNull()
  })

  it('rounds to two places and clamps to the limits', () => {
    expect(clampSize(1.239, 4)).toBe(1.24)
    expect(clampSize(0.001, 4)).toBe(0.25)
    expect(clampSize(1500, 4)).toBe(999)
    expect(clampSize(1.25, null)).toBe(1.25)
    expect(clampSize(0.01, null)).toBe(0.1)
    expect(clampSize(50, null)).toBe(20)
  })

  it("always allows the recipe's own size", () => {
    expect(sizeLimits(1200)).toEqual({ min: 0.25, max: 1200 })
    expect(sizeLimits(0.1)).toEqual({ min: 0.1, max: 999 })
  })

  it('shows a German comma without needless zeros', () => {
    expect(formatSize(1.25)).toBe('1,25')
    expect(formatSize(2.5)).toBe('2,5')
    expect(formatSize(3)).toBe('3')
    expect(formatSize(1200)).toBe('1200')
  })
})

describe('steppers', () => {
  it.each([
    [0.1, 0.25, 0.1],
    [0.25, 0.5, 0.25],
    [1, 1.5, 0.75],
    [1.25, 1.5, 1],
    [1.75, 2, 1.5],
    [2, 3, 1.5],
    [2.5, 3, 2],
    [3, 4, 2],
    [7.25, 8, 7],
    [19.5, 20, 19],
    [20, 20, 19],
  ])('factor ×%s goes up to ×%s and down to ×%s', (current, up, down) => {
    expect(stepFactor(current, 1)).toBe(up)
    expect(stepFactor(current, -1)).toBe(down)
  })

  it.each([
    [4, 5, 3],
    [1.25, 2, 1],
    [1, 2, 0.25],
    [0.25, 1, 0.25],
    [98.5, 99, 98],
  ])('%s servings go up to %s and down to %s', (current, up, down) => {
    expect(stepServings(current, 1, 4)).toBe(up)
    expect(stepServings(current, -1, 4)).toBe(down)
  })

  it('passes through a fractional base, so it stays reachable', () => {
    expect(stepServings(2.5, 1, 2.5)).toBe(3)
    expect(stepServings(3, -1, 2.5)).toBe(2.5)
    expect(stepServings(2.5, -1, 2.5)).toBe(2)
    expect(stepServings(2, 1, 2.5)).toBe(2.5)
    expect(stepServings(1, -1, 0.5)).toBe(0.5)
    expect(stepServings(0.5, 1, 0.5)).toBe(1)
  })
})

describe('sizeOnly', () => {
  it('keeps servings and factor and drops everything else', () => {
    expect(sizeOnly(new URLSearchParams('servings=4&foo=1')).toString()).toBe('servings=4')
    expect(sizeOnly(new URLSearchParams('factor=0.5&q=x')).toString()).toBe('factor=0.5')
    expect(sizeOnly(new URLSearchParams('foo=1')).toString()).toBe('')
  })
})
