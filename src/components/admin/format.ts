const DAY = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })

export const adminDate = (iso: string): string => DAY.format(new Date(iso))

export const countText = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`
