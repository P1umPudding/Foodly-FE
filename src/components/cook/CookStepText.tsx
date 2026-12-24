// The step text of cook mode in the chosen size (#894). These sizes have no token in the text scale (docs/design.md);
// the time chips scale with them (variant "cook").
import { cn } from '@postxl/ui-components'
import { StepText } from '../recipe/StepText'
import type { CookView, TextSize } from '../../cook/settings'

const SIZES: Record<CookView, Record<TextSize, string>> = {
  steps: {
    0: 'text-[21px] lg:text-[24px] phone:text-[18px]',
    1: 'text-[25px] lg:text-[29px] phone:text-[22px]',
    2: 'text-[30px] lg:text-[34px] phone:text-[26px]',
    3: 'text-[36px] lg:text-[41px] phone:text-[31px]',
    4: 'text-[42px] lg:text-[48px] phone:text-[36px]',
  },
  // Smaller, so that several steps fit the screen.
  all: {
    0: 'text-[15px] lg:text-[16px] phone:text-[14px]',
    1: 'text-[17px] lg:text-[19px] phone:text-[16px]',
    2: 'text-[20px] lg:text-[22px] phone:text-[18px]',
    3: 'text-[24px] lg:text-[26px] phone:text-[22px]',
    4: 'text-[28px] lg:text-[31px] phone:text-[25px]',
  },
}

export function CookStepText({
  view,
  size,
  value,
  timerLabel,
}: {
  view: CookView
  size: TextSize
  value: string
  timerLabel: string
}) {
  return (
    <p
      className={cn(
        'mt-2 wrap-anywhere',
        SIZES[view][size],
        // After the size: cn drops a line height that comes before one.
        view === 'steps' ? 'mb-5 leading-[1.3] font-semibold tracking-[-0.02em]' : 'leading-[1.45] font-medium',
      )}
    >
      <StepText value={value} timerLabel={timerLabel} variant="cook" />
    </p>
  )
}
