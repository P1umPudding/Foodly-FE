import type { PointerEvent as ReactPointerEvent } from 'react'
import { PointerSensor } from '@dnd-kit/core'

// Mouse and pen: a short move starts the drag, a plain click stays one. Touch goes through TouchSensor instead
// (long press), which can stop the page from scrolling once the drag runs; a pointer drag can't without
// `touch-action: none`, and that would block scrolling over the items.
export class MousePointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent: e }: ReactPointerEvent) => e.pointerType !== 'touch' && e.isPrimary && e.button === 0,
    },
  ]
}
