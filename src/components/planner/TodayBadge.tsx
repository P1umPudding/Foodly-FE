// „Heute“ beside a day's name in the week and over the month's day list.
export function TodayBadge({ hidden }: { hidden?: boolean }) {
  return (
    <span aria-hidden={hidden} className="rounded-sm bg-foreground px-1.5 text-xs font-semibold text-background">
      Heute
    </span>
  )
}
