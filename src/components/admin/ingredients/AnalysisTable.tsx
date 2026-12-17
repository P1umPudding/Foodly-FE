// The analysis' list (#706/#707, spec „Screens und Zustände“): on the desktop a table with sortable column heads, on
// the phone a list of rows under a sort select. The views bring their own rows for both.
import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Button, Card, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from '@postxl/ui-components'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../Tooltip'
import { TriggerButton } from '../../TriggerButton'
import type { SortColumn, SortDir } from './analysisSort'

export type Header<R> = {
  key: string
  label: string
  numeric?: boolean
  sort?: SortColumn<R>
  className?: string
  // read out only (the menu column)
  hiddenLabel?: boolean
}

type Sort<R> = { column: SortColumn<R>; dir: SortDir; setSort: (key: string, dir?: SortDir) => void }

const DIR_LABEL: Record<SortDir, string> = { asc: 'Aufsteigend', desc: 'Absteigend' }

export function AnalysisTable<R>({
  label,
  headers,
  sort,
  desktopRows,
  phoneRows,
}: {
  label: string
  headers: readonly Header<R>[]
  sort: Sort<R>
  desktopRows: ReactNode
  phoneRows: ReactNode
}) {
  const desktop = useIsDesktop()
  if (!desktop) {
    return (
      <div className="flex flex-col gap-3">
        <PhoneSort headers={headers} sort={sort} />
        <Card className="gap-0 p-1">
          <ul aria-label={label}>{phoneRows}</ul>
        </Card>
      </div>
    )
  }
  return (
    <Card className="gap-0 overflow-x-auto p-1">
      <table aria-label={label} className="w-full text-left text-sm">
        <thead>
          <tr>
            {headers.map((h) => {
              const active = h.sort !== undefined && h.sort.key === sort.column.key
              const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
              return (
                <th
                  key={h.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={cn('px-2 py-1 font-medium text-muted-foreground', h.numeric && 'text-right', h.className)}
                >
                  {h.sort ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        '-mx-2 gap-1 px-2 font-medium',
                        active && 'text-foreground',
                        h.numeric && 'flex-row-reverse',
                      )}
                      onClick={() => sort.setSort(h.sort!.key)}
                    >
                      {h.label}
                      <Icon aria-hidden className={cn('size-3.5', !active && 'opacity-50')} />
                    </Button>
                  ) : h.hiddenLabel ? (
                    <span className="sr-only">{h.label}</span>
                  ) : (
                    h.label
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>{desktopRows}</tbody>
      </table>
    </Card>
  )
}

function PhoneSort<R>({ headers, sort }: { headers: readonly Header<R>[]; sort: Sort<R> }) {
  const sortable = headers.flatMap((h) => (h.sort ? [h.sort] : []))
  const flipped: SortDir = sort.dir === 'asc' ? 'desc' : 'asc'
  const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <div className="flex items-center gap-2">
      <Select value={sort.column.key} onValueChange={(key) => sort.setSort(key)}>
        <SelectTrigger aria-label="Sortieren nach" className="h-10 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {sortable.map((c) => (
            <SelectItem key={c.key} value={c.key}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Tooltip>
        <TooltipTrigger asChild>
          <TriggerButton
            variant="outline"
            size="icon"
            className="size-10"
            aria-label={`${DIR_LABEL[sort.dir]} sortiert, umkehren`}
            onClick={() => sort.setSort(sort.column.key, flipped)}
          >
            <Icon aria-hidden className="size-4" />
          </TriggerButton>
        </TooltipTrigger>
        <TooltipContent>{DIR_LABEL[sort.dir]}</TooltipContent>
      </Tooltip>
    </div>
  )
}
