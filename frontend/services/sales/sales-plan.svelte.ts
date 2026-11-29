import { GetHandler } from '#libs/ui-runtime.svelte.ts'

// The owner's sales plan (routes/sales/sales-plan): a weekly quantity per product, shaped by a
// seasonality curve. Read by the plan's page, the sales forecast and the cash flow (core/sales-plan.ts).

export interface ISalesPlanningWeek {
	Week: number
	Quantity: number
}

//STRUCT:sales.SalesPlanning
export interface ISalesPlanning {
  ID: number
  TempID: number
  ProductID: number
  BaseQuantity: number
  SeasonalityCurveID: number
  WeeklyQuantity: ISalesPlanningWeek[]
  ss: number
  upd: number
  ver: number
  mdt: string
  UpdatedBy: number
  Created: number
}

export interface ISeasonalityCurveWeek {
	Week: number
	/** Multiplier * 1000 (3 decimals as integer): 1.5x => 1500 */
	Percent: number
}

//STRUCT:sales.SeasonalityCurve
export interface ISeasonalityCurve {
  ID: number
  TempID: number
  Name: string
  Curve: ISeasonalityCurveWeek[]
  ss: number
  upd: number
  ver: number
  mdt: string
  UpdatedBy: number
  Created: number
}

// GET.sales-planning answers the plans and the seasonality curves they are spread with, each
// delta-synced with its own cursor: every page that reads one reads the other.
export class SalesPlanningService extends GetHandler {
	route = 'sales-planning'
	useCache = { min: 5, ver: 3 }

	plans = $state.raw<ISalesPlanning[]>([])
	plansMap = $state.raw(new Map<number, ISalesPlanning>())
	curves = $state.raw<ISeasonalityCurve[]>([])
	curvesMap = $state.raw(new Map<number, ISeasonalityCurve>())

	constructor(init: boolean = false) {
		super()
		if (init) this.fetch()
	}

	handler(result: { SalesPlanning?: ISalesPlanning[], SeasonalityCurves?: ISeasonalityCurve[] }): void {
		this.plans = (result?.SalesPlanning || []).filter((plan) => plan.ss > 0)
		this.plansMap = new Map(this.plans.map((plan) => [plan.ID, plan]))
		this.curves = (result?.SeasonalityCurves || []).filter((curve) => curve.ss > 0)
		this.curvesMap = new Map(this.curves.map((curve) => [curve.ID, curve]))
	}
}
