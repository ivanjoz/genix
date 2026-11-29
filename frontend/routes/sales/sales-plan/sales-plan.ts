import { WEEKS_PER_YEAR } from '#core/sales-plan.ts'

/** Bilingual 3-letter month labels (EN|ES) for the tr() helper. */
const MONTH_LABELS = [
	'JAN|ENE', 'FEB|FEB', 'MAR|MAR', 'APR|ABR', 'MAY|MAY', 'JUN|JUN',
	'JUL|JUL', 'AUG|AGO', 'SEP|SEP', 'OCT|OCT', 'NOV|NOV', 'DEC|DIC',
]

export interface IWeekMonthGroup {
	/** 0-based month index. */
	month: number
	/** Bilingual 3-letter label, e.g. "FEB|FEB" — pass through tr(). */
	monthLabel: string
	/** Day of month the first week of this group starts on. */
	startDay: number
	/** Week numbers (1..52) whose start date falls in this month. */
	weeks: number[]
}

/**
 * Groups the 52 weeks of the year by the calendar month their start date falls in.
 * Week N starts on day (N-1)*7 of the year. Uses a representative non-leap year
 * since the plan is year-agnostic (a recurring yearly curve).
 */
export function weekMonthGroups(): IWeekMonthGroup[] {
	const YEAR = 2025
	const groups: IWeekMonthGroup[] = []
	for (let week = 1; week <= WEEKS_PER_YEAR; week++) {
		const date = new Date(YEAR, 0, 1 + (week - 1) * 7)
		const month = date.getMonth()
		const last = groups[groups.length - 1]
		if (last && last.month === month) {
			last.weeks.push(week)
		} else {
			groups.push({ month, monthLabel: MONTH_LABELS[month], startDay: date.getDate(), weeks: [week] })
		}
	}
	return groups
}
