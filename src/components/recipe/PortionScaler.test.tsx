import { act, render, screen, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { TooltipProvider } from '@postxl/ui-components'
import { PortionScaler } from './PortionScaler'

// Tag rendering depends on the tag catalog; render the label verbatim instead.
vi.mock('../TagText', () => ({ TagText: ({ value }: { value: string }) => value }))

vi.mock('../../catalog/CatalogProvider', () => ({
  useTags: () => ({ byId: { Portionen: { id: 'Portionen', svg: 'p.svg' }, Portion: { id: 'Portion', svg: null } } }),
}))

function renderScaler(props: Partial<Parameters<typeof PortionScaler>[0]> = {}) {
  const onChange = vi.fn()
  render(
    <TooltipProvider>
      <PortionScaler factor={1} onChange={onChange} sizeNumber={null} sizeText={null} {...props} />
    </TooltipProvider>,
  )
  return { onChange }
}

// Holds the factor like RecipeDetail does, so a commit re-renders the box.
function renderStateful(props: Partial<Parameters<typeof PortionScaler>[0]> & { factor?: number } = {}) {
  const onChange = vi.fn()
  function Harness() {
    const [factor, setFactor] = useState(props.factor ?? 1)
    return (
      <PortionScaler
        sizeNumber={null}
        sizeText={null}
        {...props}
        factor={factor}
        onChange={(f) => {
          onChange(f)
          setFactor(f)
        }}
      />
    )
  }
  render(
    <TooltipProvider>
      <Harness />
    </TooltipProvider>,
  )
  return { onChange }
}

const box = () => screen.getByLabelText(/Portionen|Mengen-Faktor/) as HTMLInputElement

// The field commits on blur/Enter.
function type(value: string) {
  const input = box()
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

describe('PortionScaler — portions mode', () => {
  it('shows the base portion count and its label, no × sign', () => {
    renderScaler({ sizeNumber: 4, sizeText: 'Portionen', factor: 1 })
    expect(box().value).toBe('4')
    expect(screen.getByText('Portionen')).toBeTruthy()
    expect(screen.queryByText('×')).toBeNull()
  })

  it('steps by whole portions and scales by desired ÷ base', () => {
    const { onChange } = renderScaler({ sizeNumber: 4, sizeText: 'Portionen', factor: 1 })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(onChange).toHaveBeenCalledWith(5 / 4)
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(onChange).toHaveBeenCalledWith(3 / 4)
  })

  it('typing a desired count commits as desired ÷ base', () => {
    const { onChange } = renderScaler({ sizeNumber: 4, sizeText: 'Portionen', factor: 1 })
    type('6')
    expect(onChange).toHaveBeenLastCalledWith(6 / 4)
  })

  it('reflects a non-default factor as the scaled portion count', () => {
    renderScaler({ sizeNumber: 4, sizeText: 'Portionen', factor: 1.5 })
    expect(box().value).toBe('6')
  })
})

describe('PortionScaler — multiplier mode', () => {
  it('shows a leading × sign and the size descriptor', () => {
    renderScaler({ sizeNumber: null, sizeText: '26 cm Springform', factor: 1 })
    expect(box().value).toBe('1')
    expect(screen.getByText('×')).toBeTruthy()
    expect(screen.getByText('26 cm Springform')).toBeTruthy()
  })

  it('steps by 0.5 at and above ×1', () => {
    const { onChange } = renderScaler({ sizeNumber: null, factor: 1 })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(onChange).toHaveBeenCalledWith(1.5)
  })

  it('steps down by 0.25 below ×1', () => {
    const { onChange } = renderScaler({ sizeNumber: null, factor: 1 })
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(onChange).toHaveBeenCalledWith(0.75)
  })

  it('steps up by 0.25 back to ×1', () => {
    const { onChange } = renderScaler({ sizeNumber: null, factor: 0.75 })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(onChange).toHaveBeenCalledWith(1)
  })
})

describe('PortionScaler — floors', () => {
  it('portions minus is disabled at the floor of 0.25', () => {
    renderScaler({ sizeNumber: 4, sizeText: 'Portionen', factor: 0.25 / 4 })
    expect((screen.getByLabelText('Weniger') as HTMLButtonElement).disabled).toBe(true)
  })

  it('multiplier minus is disabled at the floor of ×0.25', () => {
    renderScaler({ sizeNumber: null, factor: 0.25 })
    expect((screen.getByLabelText('Weniger') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('PortionScaler — ceilings', () => {
  it.each([
    ['portions at 999', { sizeNumber: 4, factor: 999 / 4 }],
    ['the own size of a recipe above 999', { sizeNumber: 1200, factor: 1 }],
    ['multiplier at ×20', { sizeNumber: null, factor: 20 }],
  ])('plus is disabled: %s', (_, props) => {
    renderScaler(props)
    expect((screen.getByLabelText('Mehr') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText('Weniger') as HTMLButtonElement).disabled).toBe(false)
  })

  it('multiplier goes on above ×2 in whole steps', () => {
    renderStateful({ sizeNumber: null, factor: 2 })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('3')
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('2')
  })
})

// #633: any decimal within the limits, which are the ones the URL accepts (src/cook/size.ts), so a reload keeps it.
describe('PortionScaler — typed values', () => {
  it.each([
    ['portions: comma', { sizeNumber: 4 }, '1,25', '1,25', 1.25 / 4],
    ['portions: point', { sizeNumber: 4 }, '2.5', '2,5', 2.5 / 4],
    ['portions: two places', { sizeNumber: 4 }, '1,239', '1,24', 1.24 / 4],
    ['portions: floor', { sizeNumber: 4 }, '0,001', '0,25', 0.25 / 4],
    ['portions: cap', { sizeNumber: 4 }, '1500', '999', 999 / 4],
    ['multiplier: decimal', { sizeNumber: null }, '1,25', '1,25', 1.25],
    ['multiplier: above ×2', { sizeNumber: null }, '3', '3', 3],
    ['multiplier: floor', { sizeNumber: null }, '0,05', '0,1', 0.1],
    ['multiplier: cap', { sizeNumber: null }, '50', '20', 20],
  ])('%s', (_, props, typed, shown, committed) => {
    const { onChange } = renderStateful(props)
    type(typed)
    expect(box().value).toBe(shown)
    expect(onChange).toHaveBeenLastCalledWith(committed)
  })

  it('steps from a typed decimal to the next whole count', () => {
    renderStateful({ sizeNumber: 4 })
    type('1,25')
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('2')
    type('1,25')
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('1')
  })

  it('retyping a fractional count that is shown keeps it', () => {
    const { onChange } = renderStateful({ sizeNumber: 2.5, sizeText: 'Portionen', factor: 1 })
    type('2,5')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('a value that rounds to the shown one commits nothing', () => {
    const { onChange } = renderStateful({ sizeNumber: null, factor: 1.5 })
    type('1,501')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('steps away from an old count with more than two places and back to exactly it', () => {
    const { onChange } = renderStateful({ sizeNumber: 2.333, factor: 1 })
    expect(box().value).toBe('2,33')
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('3')
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('2,33')
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it('steps a fractional old count to whole ones and back through it', () => {
    renderStateful({ sizeNumber: 2.5, sizeText: 'Portionen', factor: 1 })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('3')
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('2,5')
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('2')
  })
})

// #71: after a commit the box shows the applied value, even when the factor didn't change.
describe('PortionScaler — field shows the applied value', () => {
  const portions = { sizeNumber: 4, sizeText: 'Portionen' }
  const multiplier = { sizeNumber: null }

  it.each([
    ['portions: cleared', portions, 1.5, '', '6', null],
    ['portions: 0', portions, 1.5, '0', '6', null],
    ['portions: negative', portions, 1.5, '-2', '6', null],
    ['portions: text', portions, 1.5, 'abc', '6', null],
    ['portions: rounds to the shown value', portions, 1, '4,001', '4', null],
    ['portions: valid value', portions, 1, '6', '6', 1.5],
    ['multiplier: cleared', multiplier, 1.5, '', '1,5', null],
    ['multiplier: 0', multiplier, 1.5, '0', '1,5', null],
    ['multiplier: negative', multiplier, 1.5, '-2', '1,5', null],
    ['multiplier: text', multiplier, 1.5, 'abc', '1,5', null],
  ])('%s', (_, props, factor, typed, shown, committed) => {
    const { onChange } = renderStateful({ ...props, factor })
    type(typed)
    expect(box().value).toBe(shown)
    if (committed === null) expect(onChange).not.toHaveBeenCalled()
    else expect(onChange).toHaveBeenLastCalledWith(committed)
  })

  it('Enter commits like blur and keeps focus in the box', () => {
    const { onChange } = renderStateful({ ...portions, factor: 1 })
    const input = box()
    act(() => input.focus())
    fireEvent.change(input, { target: { value: '1,25' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(box().value).toBe('1,25')
    expect(onChange).toHaveBeenLastCalledWith(1.25 / 4)
    // A remounting fix would drop focus here.
    expect(document.activeElement).toBe(input)
    // The blur that follows has nothing left to commit.
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  // QA (#72): a factor of 0 or NaN shows up as "0" / "NaN" amounts.
  it.each(['', '0', '-0', '0.001', '1e-9', '-2', 'abc', '1e999'])('never commits factor 0 or NaN for %j', (typed) => {
    const { onChange } = renderStateful({ ...portions, factor: 1.5 })
    type(typed)
    for (const [f] of onChange.mock.calls) expect(Number.isFinite(f) && f > 0).toBe(true)
  })

  it('typing the current value commits nothing', () => {
    const { onChange } = renderStateful({ ...portions, factor: 1 })
    type('4')
    expect(onChange).not.toHaveBeenCalled()
  })

  it.each([
    ['negative', '-2'],
    ['cleared', ''],
  ])('steppers still drive the box after a %s commit', (_, typed) => {
    renderStateful({ ...multiplier, factor: 1 })
    type(typed)
    expect(box().value).toBe('1')
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('1,5')
  })
})

describe('PortionScaler — pending edits', () => {
  it('a stepper change drops a pending edit, so the next blur cannot overwrite it', () => {
    const { onChange } = renderStateful({ sizeNumber: 4, sizeText: 'Portionen', factor: 1 })
    fireEvent.change(box(), { target: { value: '7' } })
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(box().value).toBe('5')
    // Stepping back to the value the edit was typed over doesn't revive it.
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(box().value).toBe('4')
    fireEvent.click(screen.getByLabelText('Mehr'))
    fireEvent.blur(box())
    expect(box().value).toBe('5')
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(onChange).toHaveBeenLastCalledWith(5 / 4)
  })
})

describe('PortionScaler — tap targets', () => {
  // Exact tokens: jsdom applies no CSS, and `phone:size-10` contains `size-10` as a substring.
  const has = (el: Element, token: string) => el.classList.contains(token)

  it.each([
    ['portions', { sizeNumber: 4 }],
    ['multiplier', { sizeNumber: null }],
  ])('%s: keeps iconSm and adds the phone tap-target classes', (_, props) => {
    renderScaler(props)
    for (const name of ['Weniger', 'Mehr']) {
      const button = screen.getByRole('button', { name })
      expect(has(button, 'size-7.5')).toBe(true)
      expect(has(button, 'phone:size-10')).toBe(true)
    }
  })
})

// Old data can carry 0 or a negative count; dividing by it would show Infinity/NaN.
describe('PortionScaler — portion count 0 or negative', () => {
  it.each([0, -2])('falls back to multiplier mode for %s', (sizeNumber) => {
    const { onChange } = renderScaler({ sizeNumber, sizeText: 'Portionen', factor: 1 })
    expect(screen.getByLabelText('Mengen-Faktor')).toBeTruthy()
    expect(screen.queryByLabelText('Portionen')).toBeNull()
    expect(screen.getByText('×')).toBeTruthy()
    expect(box().value).toBe('1')
    fireEvent.click(screen.getByLabelText('Mehr'))
    expect(onChange).toHaveBeenLastCalledWith(1.5)
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(onChange).toHaveBeenLastCalledWith(0.75)
  })
})

describe('PortionScaler — unit and note (#635)', () => {
  const text = () => document.body.textContent
  const NOTE = '1 Auflaufform (30×20 cm)'

  it('shows the note behind the unit, not scaled', () => {
    renderScaler({ sizeNumber: 4, sizeText: 'Portionen', sizeNote: NOTE, factor: 2 })
    expect(box().value).toBe('8')
    expect(text()).toBe(`Portionen· ${NOTE}`)
  })

  it.each([null, ''])('has no separator without a note (%j)', (sizeNote) => {
    renderScaler({ sizeNumber: 4, sizeText: 'Portionen', sizeNote })
    expect(text()).toBe('Portionen')
  })

  it('names the unit when only the note is given', () => {
    renderScaler({ sizeNumber: 4, sizeNote: NOTE })
    expect(text()).toBe(`Portionen· ${NOTE}`)
  })

  it('has no note for a size in words', () => {
    renderScaler({ sizeText: '26 cm Springform', sizeNote: NOTE })
    expect(text()).toBe('×26 cm Springform')
  })

  it.each([
    [1, 'Portionen', 'Portion'],
    [1, '{!Portionen}', 'Portion'],
    [1, 'vegane Portionen', 'vegane Portion'],
    [2, 'Portion', 'Portionen'],
    [2.5, '{Portion}', 'Portionen'],
    [0.5, 'Portionen', 'Portionen'],
    [1, 'Portionen à 200 g', 'Portion à 200 g'],
    [1, '{Vegan} {!Portionen}', '{Vegan} Portion'],
    [1, 'Kinderportionen', 'Kinderportionen'],
    [1, 'Blech für 4 Portionen', 'Blech für 4 Portionen'],
    [12, 'Kekse (3 pro Portion)', 'Kekse (3 pro Portion)'],
    [12, 'Kekse, drei pro Portion', 'Kekse, drei pro Portion'],
    // A tag with a symbol shows as that.
    [1, '{Portionen}', '{Portionen}'],
  ])('%s %s reads „%s“', (sizeNumber, sizeText, shown) => {
    renderScaler({ sizeNumber, sizeText })
    expect(text()).toBe(shown)
  })

  it('follows the chosen count', () => {
    renderStateful({ sizeNumber: 2, sizeText: 'Portionen' })
    fireEvent.click(screen.getByLabelText('Weniger'))
    expect(text()).toBe('Portion')
  })
})
