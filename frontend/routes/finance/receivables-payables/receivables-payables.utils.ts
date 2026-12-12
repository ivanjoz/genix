import { buildMonthWeeks, weekCodeStartDay } from '#components/calendar/calendar.ts'
import { formatN } from '#libs/helpers.ts'

/** How many ISO weeks the week view shows side by side. */
export const WEEKS_SHOWN = 4

/** The Unix days the calendar draws: the month's whole weeks, or WEEKS_SHOWN weeks from weekStartCode. */
export function visibleDayRange(mode: 'month' | 'week', monthCode: number, weekStartCode: number): { firstDay: number, lastDay: number } {
  if (mode === 'month') {
    const weeks = buildMonthWeeks(monthCode)
    return { firstDay: weeks[0][0].unixDay, lastDay: weeks.at(-1)!.at(-1)!.unixDay }
  }
  const firstDay = weekCodeStartDay(weekStartCode)
  return { firstDay, lastDay: firstDay + WEEKS_SHOWN * 7 - 1 }
}

export const CURRENCY_SYMBOLS: Record<number, string> = { 1: 'S/', 2: 'US$' }

/** Cents per currency as "S/ 1,200.00 · US$ 300.00". */
export const formatCurrencyTotals = (totals: Map<number, number>) =>
  [...totals].map(([currencyType, cents]) => `${CURRENCY_SYMBOLS[currencyType] || ''} ${formatN(cents / 100, 2)}`).join(' · ')

/** Signed cents in one currency as "S/ -1,200.00". */
export const formatCurrencyAmount = (currencyType: number, cents: number) => `${CURRENCY_SYMBOLS[currencyType] || ''} ${formatN(cents / 100, 2)}`
