import type { ISalesPlanning, ISeasonalityCurve, ISeasonalityCurveWeek } from '#services/sales/sales-plan.svelte.ts'
import { getCompanyFlagValue, type ICompanyFlagValue } from '#routes/company/configuration/company-flags.ts'

// The owner's sales plan (routes/sales/sales-plan) and the pull it has on the statistical forecasts
// of the sales forecast (sales/sales-forecast) and the cash flow (finance/cash-flow). The plan never
// replaces a forecast: it bends it toward the plan, more the further ahead the day is, since history
// knows little about the far future and the plan is the owner's knowledge of it.

export const WEEKS_PER_YEAR = 52

/**
 * Expands a sparse seasonality curve (only some weeks filled) into a full 52-week array of
 * multipliers. Each empty week inherits the most recent earlier filled week's value (forward-fill).
 * Weeks before the first filled week default to 1.0. Returned values are real multipliers (Percent / 1000).
 */
export function resolveCurve(curve: ISeasonalityCurveWeek[]): number[] {
	const percentByWeek = new Map<number, number>()
	for (const week of curve || []) {
		if (week.Week >= 1 && week.Week <= WEEKS_PER_YEAR) percentByWeek.set(week.Week, week.Percent)
	}
	const resolved: number[] = []
	let lastPercent = 1000 // default multiplier 1.0 until the first filled week
	for (let week = 1; week <= WEEKS_PER_YEAR; week++) {
		if (percentByWeek.has(week)) lastPercent = percentByWeek.get(week) as number
		resolved.push(lastPercent / 1000)
	}
	return resolved
}

/**
 * The plan's units for each of the 52 weeks: the curve's multiplier × the week's own quantity, or the
 * base quantity when the owner left the week empty.
 */
export function planWeekQuantities(plan: ISalesPlanning, curve?: ISeasonalityCurve): number[] {
	const ownQuantityByWeek = new Map((plan.WeeklyQuantity || []).map((week) => [week.Week, week.Quantity]))
	return resolveCurve(curve?.Curve || []).map((multiplier, weekIndex) =>
		multiplier * (ownQuantityByWeek.get(weekIndex + 1) || plan.BaseQuantity || 0))
}

/**
 * The plan's week (1–52) a day falls in. The plan is year-agnostic: week N starts on day (N − 1) × 7
 * of any year, so the year's last one or two days join week 52.
 */
export const planWeekOfDay = (unixDay: number): number => {
	const date = new Date(unixDay * 86_400_000)
	const dayOfYear = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000
	return Math.min(WEEKS_PER_YEAR, Math.floor(dayOfYear / 7) + 1)
}

/**
 * Planned units per day of each product over [firstDay, firstDay + horizon): its week's quantity
 * over 7. A product whose plan is zero every week is left out.
 */
export function plannedDailyUnits(plans: ISalesPlanning[], curveByID: Map<number, ISeasonalityCurve>, firstDay: number, horizon: number): Map<number, number[]> {
	const unitsByProduct = new Map<number, number[]>()
	for (const plan of plans) {
		const weekQuantities = planWeekQuantities(plan, curveByID.get(plan.SeasonalityCurveID))
		if (!weekQuantities.some((quantity) => quantity > 0)) continue
		unitsByProduct.set(plan.ProductID, Array.from({ length: horizon }, (_, offset) => weekQuantities[planWeekOfDay(firstDay + offset) - 1] / 7))
	}
	return unitsByProduct
}

// The pull is set per company, in percent, as valued company flag 16 (backend/core/company_flags.toml),
// edited in Company Configuration. The sales forecast and the cash flow read the same value; unset = no pull.
export const COMPANY_FLAG_SALES_PLAN_PULL = 16

/** The company's pull (0–1), from its flag values; 0 when it never set one. */
export const salesPlanPullOf = (companyFlagValues: ICompanyFlagValue[] | undefined): number =>
	getCompanyFlagValue(companyFlagValues, COMPANY_FLAG_SALES_PLAN_PULL) / 100

/** Days ahead at which a forecast gets half the pull: tomorrow is almost pure history. */
export const SALES_PLAN_PULL_HALF_DAYS = 28

/** The plan's weight on a day `daysAhead` days from today (1 = tomorrow): it grows toward the pull. */
export const planPullWeight = (pull: number, daysAhead: number): number =>
	pull * daysAhead / (daysAhead + SALES_PLAN_PULL_HALF_DAYS)

/** Each site's share of the total of its amounts; empty when they add up to 0. */
export function sharesOf(amountBySite: Map<number, number>): Map<number, number> {
	let total = 0
	for (const amount of amountBySite.values()) total += Math.max(0, amount)
	if (total <= 0) return new Map()
	return new Map([...amountBySite].map(([siteID, amount]) => [siteID, Math.max(0, amount) / total]))
}

/**
 * Each weekday's level over the mean, by position in the series (index % 7): the plan is weekly and is
 * spread over its days as the forecast spreads its own week (a weekend peak), not flat. All 1 when
 * the series is shorter than a week or adds up to 0.
 */
function weekdayShapeOf(values: number[]): number[] {
	const shape = new Array(7).fill(1)
	const overallMean = values.reduce((total, value) => total + value, 0) / values.length
	if (values.length < 7 || overallMean <= 0) return shape
	for (let weekday = 0; weekday < 7; weekday++) {
		let total = 0, count = 0
		for (let index = weekday; index < values.length; index += 7) { total += values[index]; count++ }
		shape[weekday] = total / count / overallMean
	}
	return shape
}

/**
 * pullForecastTowardPlan bends one product's forecast toward its plan. forecastBySite holds the
 * product's daily forecast per site, index 0 being tomorrow; plannedByDay its planned amount per day
 * for the company, over the same days.
 *
 * - A product with a forecast: its total F(d) becomes (1 − w)·F(d) + w·plan(d), with
 *   w = planPullWeight(pull, d + 1). Each site keeps its share of F(d) (of the horizon's total on a
 *   day the forecast is 0; equal shares when it is 0 throughout).
 * - A product with no forecast (it never sold): pull × plan(d), constant over the horizon, as there is
 *   no history to weigh the plan against, split by the sites' shares of the company's sales.
 */
export function pullForecastTowardPlan(forecastBySite: Map<number, number[]>, plannedByDay: number[], pull: number,
	companySiteShares: Map<number, number>): Map<number, number[]> {
	if (forecastBySite.size === 0) {
		return new Map([...companySiteShares].map(([siteID, share]) => [siteID, plannedByDay.map((planned) => pull * planned * share)]))
	}
	const sites = [...forecastBySite.keys()]
	const totalByDay = plannedByDay.map((_, dayIndex) => sites.reduce((total, siteID) => total + (forecastBySite.get(siteID)?.[dayIndex] || 0), 0))
	const horizonShares = sharesOf(new Map(sites.map((siteID) => [siteID, (forecastBySite.get(siteID) || []).reduce((total, value) => total + value, 0)])))
	const weekdayShape = weekdayShapeOf(totalByDay)

	const pulledBySite = new Map(sites.map((siteID) => [siteID, new Array<number>(plannedByDay.length).fill(0)]))
	plannedByDay.forEach((planned, dayIndex) => {
		const weight = planPullWeight(pull, dayIndex + 1)
		const pulledTotal = (1 - weight) * totalByDay[dayIndex] + weight * planned * weekdayShape[dayIndex % 7]
		for (const siteID of sites) {
			const forecast = forecastBySite.get(siteID)?.[dayIndex] || 0
			const share = totalByDay[dayIndex] > 0 ? forecast / totalByDay[dayIndex] : horizonShares.get(siteID) ?? 1 / sites.length
			;(pulledBySite.get(siteID) as number[])[dayIndex] = pulledTotal * share
		}
	})
	return pulledBySite
}
