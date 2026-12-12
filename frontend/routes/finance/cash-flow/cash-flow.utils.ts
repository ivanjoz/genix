import { tr } from '#core/store.svelte.ts'
import { formatPeriod, periodOfDay } from '#routes/hr/payroll/payroll.ts'
import type { CashFlowColumnUnit } from './cash-flow.ts'

const WEEKDAY_NAMES = ['Sun|Dom', 'Mon|Lun', 'Tue|Mar', 'Wed|Mié', 'Thu|Jue', 'Fri|Vie', 'Sat|Sáb']

/** dd/mm of a UnixDay. */
export const dayMonthOf = (unixDay: number) => {
  const date = new Date(unixDay * 86400000)
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * A column's title, keyed by its first day: "Sáb 28/11" for a day, "Sem 28/11" for the week starting
 * then, "Nov 2026" for a month. compact drops the weekday and the week prefix (the charts' axis).
 */
export function columnLabel(unixDay: number, unit: CashFlowColumnUnit, compact = false): string {
  if (unit === 'month') return formatPeriod(periodOfDay(unixDay))
  if (compact) return dayMonthOf(unixDay)
  const prefix = unit === 'week' ? tr('Wk|Sem') : tr(WEEKDAY_NAMES[new Date(unixDay * 86400000).getUTCDay()])
  return `${prefix} ${dayMonthOf(unixDay)}`
}
