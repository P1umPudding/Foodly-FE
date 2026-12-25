import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { AvatarCropper } from './AvatarCropper'

it('drags neither with the picture nor with the zoom a bottom sheet around it (#655)', () => {
  render(<AvatarCropper src="blob:x" size={{ width: 400, height: 300 }} onChange={() => {}} />)
  for (const control of [screen.getByTestId('avatar-crop-window'), screen.getByRole('slider')]) {
    expect(control.closest('[data-vaul-no-drag]')).toBeTruthy()
  }
})
