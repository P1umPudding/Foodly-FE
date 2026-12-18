// The planner calendars' German captions and labels.
import { formatDayLabel, formatRangeTitle, WEEKDAYS_FROM_MONDAY } from '../../planner/dates'

// German captions and labels without a date-fns locale (it is not a dependency of the app).
export const calendarText = {
  formatters: {
    formatCaption: (month: Date) => formatRangeTitle('month', month),
    formatWeekdayName: (day: Date) => WEEKDAYS_FROM_MONDAY[(day.getDay() + 6) % 7],
  },
  labels: {
    labelDayButton: (day: Date, modifiers: { today?: boolean; selected?: boolean }) =>
      `${formatDayLabel(day)}${modifiers.today ? ', heute' : ''}${modifiers.selected ? ', ausgewählt' : ''}`,
    labelNext: () => 'Nächster Monat',
    labelPrevious: () => 'Voriger Monat',
    labelGrid: (month: Date) => formatRangeTitle('month', month),
  },
}
