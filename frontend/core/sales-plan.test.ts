import { describe, expect, it } from 'vitest'
import type { ISalesPlanning, ISeasonalityCurve } from '#services/sales/sales-plan.svelte.ts'
import {
	COMPANY_FLAG_SALES_PLAN_PULL, SALES_PLAN_PULL_HALF_DAYS, planPullWeight, planWeekOfDay, planWeekQuantities, plannedDailyUnits,
	pullForecastTowardPlan, salesPlanPullOf, sharesOf,
} from './sales-plan.ts'

const plan = (productID: number, baseQuantity: number, ownWeeks: [number, number][] = [], curveID = 0) =>
	({ ProductID: productID, BaseQuantity: baseQuantity, SeasonalityCurveID: curveID, WeeklyQuantity: ownWeeks.map(([Week, Quantity]) => ({ Week, Quantity })) }) as ISalesPlanning
const curve = (ID: number, weeks: [number, number][]) => ({ ID, Curve: weeks.map(([Week, Percent]) => ({ Week, Percent })) }) as ISeasonalityCurve

// UnixDay 19723 is 2024-01-01.
const JAN_1_2024 = 19723

describe('planWeekQuantities', () => {
	it('multiplies the base, or the week own quantity, by the forward-filled curve', () => {
		const quantities = planWeekQuantities(plan(1, 70, [[3, 140]]), curve(9, [[2, 1500], [4, 500]]))
		expect(quantities.slice(0, 5)).toEqual([70, 105, 210, 35, 35])
		expect(quantities).toHaveLength(52)
	})
})

describe('planWeekOfDay', () => {
	it('counts weeks from January 1st and folds the year end into week 52', () => {
		expect(planWeekOfDay(JAN_1_2024)).toBe(1)
		expect(planWeekOfDay(JAN_1_2024 + 6)).toBe(1)
		expect(planWeekOfDay(JAN_1_2024 + 7)).toBe(2)
		// 2024-12-31, day 366 of a leap year.
		expect(planWeekOfDay(JAN_1_2024 + 365)).toBe(52)
	})
})

describe('plannedDailyUnits', () => {
	it('gives a seventh of the week quantity per day, and leaves out an all-zero plan', () => {
		const units = plannedDailyUnits([plan(1, 70, [[2, 140]]), plan(2, 0)], new Map(), JAN_1_2024 + 5, 4)
		expect(units.get(1)).toEqual([10, 10, 20, 20])
		expect(units.has(2)).toBe(false)
	})
})

describe('salesPlanPullOf', () => {
	it('reads the company flag in percent, and no pull when it is unset', () => {
		expect(salesPlanPullOf(undefined)).toBe(0)
		expect(salesPlanPullOf([{ ID: 7, Value: 40 }])).toBe(0)
		expect(salesPlanPullOf([{ ID: COMPANY_FLAG_SALES_PLAN_PULL, Value: 40 }])).toBe(0.4)
	})
})

describe('planPullWeight', () => {
	it('grows with the days ahead, half the pull at SALES_PLAN_PULL_HALF_DAYS', () => {
		expect(planPullWeight(0.5, SALES_PLAN_PULL_HALF_DAYS)).toBe(0.25)
		expect(planPullWeight(0.5, 1)).toBeLessThan(0.02)
		expect(planPullWeight(0.5, 1000)).toBeGreaterThan(0.48)
	})
})

describe('sharesOf', () => {
	it('splits by amount and is empty on a zero total', () => {
		expect(sharesOf(new Map([[1, 30], [2, 10]]))).toEqual(new Map([[1, 0.75], [2, 0.25]]))
		expect(sharesOf(new Map([[1, 0]])).size).toBe(0)
	})
})

describe('pullForecastTowardPlan', () => {
	it('moves the product total toward the plan by the weight of each day, each site keeping its share', () => {
		const days = SALES_PLAN_PULL_HALF_DAYS
		const forecastBySite = new Map([[1, new Array(days).fill(6)], [2, new Array(days).fill(4)]])
		const pulled = pullForecastTowardPlan(forecastBySite, new Array(days).fill(20), 0.4, new Map())
		// Day SALES_PLAN_PULL_HALF_DAYS: weight 0.2, so 10 → 0.8 × 10 + 0.2 × 20 = 12.
		const lastDay = days - 1
		expect(pulled.get(1)?.[lastDay]).toBeCloseTo(12 * 0.6)
		expect(pulled.get(2)?.[lastDay]).toBeCloseTo(12 * 0.4)
		// Tomorrow barely moves.
		expect((pulled.get(1)?.[0] || 0) + (pulled.get(2)?.[0] || 0)).toBeLessThan(10.3)
	})

	it('pulls down too when the plan is below the forecast', () => {
		const pulled = pullForecastTowardPlan(new Map([[1, [10]]]), [0], 1, new Map())
		expect(pulled.get(1)?.[0]).toBeCloseTo(10 * (1 - planPullWeight(1, 1)))
	})

	it('spreads the plan over the week like the forecast does', () => {
		// Weekend-heavy forecast: two days at 30, five at 10.
		const week = [10, 10, 10, 10, 10, 30, 30]
		const pulled = pullForecastTowardPlan(new Map([[1, week]]), new Array(7).fill(10), 1, new Map())
		const weight = planPullWeight(1, 6)
		expect(pulled.get(1)?.[5]).toBeCloseTo((1 - weight) * 30 + weight * 10 * (30 / (110 / 7)))
	})

	it('forecasts a product that never sold at pull × plan, by the company site shares', () => {
		const pulled = pullForecastTowardPlan(new Map(), [10, 20], 0.25, new Map([[1, 0.75], [2, 0.25]]))
		expect(pulled.get(1)).toEqual([1.875, 3.75])
		expect(pulled.get(2)).toEqual([0.625, 1.25])
	})
})
