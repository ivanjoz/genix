import type { FrameFileRows } from '@genix/ui/cache'
import { periodOfDay } from '#routes/hr/payroll/payroll.ts'
import type { ICashFlowCommitment, ICashFlowServerWarning } from '#services/finance/cash-flow.svelte.ts'
import { igvOfGross, isMemoTaxGroup } from '#core/tax-groups.ts'
import { pullForecastTowardPlan, sharesOf } from '#core/sales-plan.ts'
import {
  isSaleKind, isScheduledExpenseKind, KIND_ASSET_OPEN, PURPOSE_EQUIPMENT, PURPOSE_MERCHANDISE, PURPOSE_SUPPLIES, rowAmountLocal,
  spendingGroupOf, type ICashDocumentRow, type ITaxPeriodBase, type ITaxRules,
} from './cash-flow-documents.ts'
import {
  CASH_FLOW_LAYER_FORECAST, CASH_FLOW_STREAM_FORECAST_ASSETS, CASH_FLOW_STREAM_FORECAST_COLLECTIONS, CASH_FLOW_STREAM_FORECAST_MERCHANDISE,
  CASH_FLOW_STREAM_FORECAST_OTHER, CASH_FLOW_STREAM_FORECAST_SUPPLIES, CASH_FLOW_STREAM_FORECAST_TAXES, toPEN,
} from './cash-flow.ts'
import { makeWarning } from './cash-flow-warnings.ts'

// The Forecast layer of the cash flow (plan/CASH_FLOW_FORECAST_PLAN.md §4, §6, §7.3): the documents
// not recorded yet. The forecast engine (Rust → WASM, run in cash-flow.worker.ts) learns each site's
// daily sales and unscheduled spending; the delay curves turn those documents into cash; the taxes of
// the open and future periods follow from them. Pure: no Svelte, no fetch, no engine.

/** Days of history the engine learns from: a year sees the yearly season. */
export const HISTORY_DAYS = 365
/** Days of payments the delay curves are measured over. */
export const DELAY_CURVE_DAYS = 180
/** Below this many (day, delay) entries a site's curve is too thin: it uses the company's. */
export const DELAY_CURVE_MIN_ENTRIES = 30
/** The frame clips every delay to this (backend CashDelayMaxDays). */
export const DELAY_MAX_DAYS = 120
/** The engine refuses fewer than 21 days of history; a few weeks more give it a shape to learn. */
export const MIN_ENGINE_HISTORY_DAYS = 28
/** A site that sells for less than this is forecast without a weekly or yearly shape of its own. */
export const HISTORY_SHORT_DAYS = 90
/**
 * The last days of history an incremental run compares with what the stored state learned: a series
 * that changed there (a late expense, an annulled sale) is fitted again. Older corrections are rare.
 */
export const CHANGE_CHECK_DAYS = 120
/**
 * Bump when the series' meaning or the engine's state format changes (forecast/ STATE_VERSION): a
 * stored state of another version is fitted from scratch.
 */
export const ENGINE_STATE_VERSION = 4
/**
 * Days without sales or spending after which a series that moved cash almost every day is read as
 * missing records, not as a business that stopped: the engine censors them (EngineConfig.silenceDays)
 * and the page warns (`series-silent`).
 */
export const ENGINE_SILENCE_DAYS = 7

// Series ids inside the engine: the sales of a site are product 0; its unscheduled spending that does
// not follow the sales is product OTHER_SPENDING_PRODUCT_ID (office, services) or ASSETS_PRODUCT_ID
// (asset purchases and equipment). Merchandise and supplies are no series: they follow the sales
// forecast (restock ratios, plan/PURCHASE_PURPOSE_FORECAST_PLAN.md §5). Sales of every site share one
// category pool; each spending product is its own pool across sites.
export const SALES_PRODUCT_ID = 0
const SALES_CATEGORY_ID = 1
export const OTHER_SPENDING_PRODUCT_ID = 1003
export const ASSETS_PRODUCT_ID = 1030

// The cash-delay frame (backend finance/types CashDelayFrame): Keys [Date, CashBankID], then rows
// and sums in declaration order.
const KEY_DATE = 0
const KEY_CASH_BANK = 1
const DELAY_ROW_TYPE = 0
const DELAY_ROW_DAYS = 1
const DELAY_SUM_AMOUNT = 0
const CASH_MOVEMENT_SALE_COLLECTION = 8

export interface ICashFlowWindow {
  /** First day of history. */
  startDay: number
  /** Yesterday: today's documents are still coming in, and they are Known anyway. */
  lastDay: number
}

export const cashFlowWindowOf = (today: number): ICashFlowWindow => ({ startDay: today - HISTORY_DAYS, lastDay: today - 1 })

/** One site's sales or spending of a category as the engine reads it: index i is the day startDay + i, in soles. */
export interface ICashFlowSeries {
  key: string
  siteID: number
  productID: number
  categoryID: number
  values: Float64Array
}

export const seriesKeyOf = (siteID: number, productID: number) => `${siteID}_${productID}`
export const isSalesSeries = (productID: number) => productID === SALES_PRODUCT_ID

export interface ICashFlowSeriesBuild {
  series: ICashFlowSeries[]
  /** The company's first day with a sale in the window, or undefined without any. */
  firstSaleDay: number | undefined
  firstSaleDayBySite: Map<number, number>
  /** Crédito fiscal over gross amount of the spending in the window: the IGV a forecast purchase recovers. */
  purchaseTaxRatio: number
  /** Who buys the restock: each buying site and purpose's share of the merchandise and supplies bought. */
  restockShares: IRestockShare[]
  /** Crédito fiscal over gross amount of the merchandise and supplies bought: what grosses a net cost up to its payment. */
  restockTaxRatio: number
}

/**
 * One buying site and purpose (merchandise or supplies) with its share of the company's restock
 * purchases. A warehouse that buys for every store has no sales of its own, so the restock is split
 * by who bought it, not by who sold (plan/PURCHASE_PURPOSE_FORECAST_PLAN.md §5).
 */
export interface IRestockShare { siteID: number, purpose: number, share: number }

/** A restock ratio: what one site pays buying one purpose per sol (gross) the company sells. */
export interface IRestockRatio { siteID: number, purpose: number, ratio: number }

const isRestockPurpose = (purpose: number) => purpose === PURPOSE_MERCHANDISE || purpose === PURPOSE_SUPPLIES

/**
 * buildCashFlowSeries sums the cash-documents rows over the window, in soles: one sales series per site
 * (open and settled sales), and per site one series of other spending and one of asset purchases
 * (equipment included). Merchandise and supplies make no series: what they will cost follows the
 * forecast sales at their cost (restockRatiosOf); here they only tell who buys them and the IGV they
 * carry. A schedule's periods are left out: the schedules project them. Sales of no site (site 0) are a
 * series of their own: their cash is the company lane's, as the Known receivables are.
 */
export function buildCashFlowSeries(rows: ICashDocumentRow[], window: ICashFlowWindow, sellRateOfDay: (day: number) => number): ICashFlowSeriesBuild {
  const dayCount = window.lastDay - window.startDay + 1
  const seriesByKey = new Map<string, ICashFlowSeries>()
  const valuesOf = (siteID: number, productID: number, categoryID: number) => {
    const key = seriesKeyOf(siteID, productID)
    let series = seriesByKey.get(key)
    if (!series) {
      series = { key, siteID, productID, categoryID, values: new Float64Array(dayCount) }
      seriesByKey.set(key, series)
    }
    return series.values
  }

  let firstSaleDay: number | undefined
  const firstSaleDayBySite = new Map<number, number>()
  let spendingCents = 0, spendingTaxCents = 0
  let restockCents = 0, restockTaxCents = 0
  const restockCentsBySitePurpose = new Map<string, IRestockShare>()
  for (const row of rows) {
    const dayIndex = row.date - window.startDay
    // A memo is beside its document's total (a free line's value, a detracción, a retención): the
    // series count the totals only.
    if (dayIndex < 0 || dayIndex >= dayCount || isScheduledExpenseKind(row.kind) || isMemoTaxGroup(row.taxGroup)) continue
    const amountCents = rowAmountLocal(row, sellRateOfDay)
    if (isSaleKind(row.kind)) {
      if (amountCents <= 0) continue
      valuesOf(row.siteID, SALES_PRODUCT_ID, SALES_CATEGORY_ID)[dayIndex] += amountCents / 100
      if (firstSaleDay === undefined || row.date < firstSaleDay) firstSaleDay = row.date
      if (row.date < (firstSaleDayBySite.get(row.siteID) ?? Infinity)) firstSaleDayBySite.set(row.siteID, row.date)
      continue
    }
    const taxCents = igvOfGross(row.taxGroup, amountCents)
    spendingCents += amountCents
    spendingTaxCents += taxCents
    if (isRestockPurpose(row.purpose)) {
      restockCents += amountCents
      restockTaxCents += taxCents
      const key = `${row.siteID}_${row.purpose}`
      const restockShare = restockCentsBySitePurpose.get(key) || { siteID: row.siteID, purpose: row.purpose, share: 0 }
      restockShare.share += amountCents
      restockCentsBySitePurpose.set(key, restockShare)
      continue
    }
    const isAsset = spendingGroupOf(row.kind) === KIND_ASSET_OPEN || row.purpose === PURPOSE_EQUIPMENT
    const productID = isAsset ? ASSETS_PRODUCT_ID : OTHER_SPENDING_PRODUCT_ID
    valuesOf(row.siteID, productID, productID)[dayIndex] += amountCents / 100
  }

  const series = [...seriesByKey.values()].sort((left, right) => left.siteID - right.siteID || left.productID - right.productID)
  const restockShares = [...restockCentsBySitePurpose.values()]
    .filter((restockShare) => restockShare.share > 0)
    .map((restockShare) => ({ ...restockShare, share: restockShare.share / restockCents }))
    .sort((left, right) => left.siteID - right.siteID || left.purpose - right.purpose)
  return {
    series, firstSaleDay, firstSaleDayBySite, purchaseTaxRatio: spendingCents > 0 ? spendingTaxCents / spendingCents : 0,
    restockShares, restockTaxRatio: restockCents > 0 ? restockTaxCents / restockCents : 0,
  }
}

/** What the sales of the history cost at today's cost of each product, net of IGV on both sides. */
export interface ICostOfSales {
  /** Units sold × today's average cost, in PEN cents (the stock values it net of recoverable IGV). */
  costCents: number
  /** The sales of the products with a cost, without their IGV and with it, in PEN cents. */
  netSalesCents: number
  grossSalesCents: number
  /** Products sold with no cost in the stock: left out of both sides. Gross PEN cents sold of each. */
  uncostedSales: { productID: number, salesCents: number }[]
}

/**
 * costOfSalesOf values the units sold in the sale-summary files at each product's current average
 * cost (unitCostOfProduct, PEN cents per whole unit). Today's cost, not the one of each sale's day:
 * what matters to the cash is what restocking costs now. The past purchases are not used: stock
 * bought beyond what was sold is a reserve already paid, not a cost that repeats with every sale.
 */
export function costOfSalesOf(saleFiles: FrameFileRows[], unitCostOfProduct: Map<number, number>,
  taxGroupOfProduct: (productID: number) => number): ICostOfSales {
  const costOfSales: ICostOfSales = { costCents: 0, netSalesCents: 0, grossSalesCents: 0, uncostedSales: [] }
  const uncostedCentsByProduct = new Map<number, number>()
  for (const file of saleFiles) {
    const productIDs = file.rows[SALE_ROW_PRODUCT_ID] as number[]
    const amounts = file.sums[SALE_SUM_AMOUNT] as number[]
    const quantities = file.sums[SALE_SUM_QUANTITY] as number[]
    productIDs.forEach((productID, rowIndex) => {
      const unitCost = unitCostOfProduct.get(productID)
      if (unitCost === undefined) {
        uncostedCentsByProduct.set(productID, (uncostedCentsByProduct.get(productID) || 0) + amounts[rowIndex])
        return
      }
      costOfSales.costCents += unitCost * quantities[rowIndex] / FRAME_FLOAT_SCALE
      costOfSales.grossSalesCents += amounts[rowIndex]
      costOfSales.netSalesCents += amounts[rowIndex] - igvOfGross(taxGroupOfProduct(productID), amounts[rowIndex])
    })
  }
  costOfSales.uncostedSales = [...uncostedCentsByProduct]
    .filter(([, salesCents]) => salesCents > 0)
    .map(([productID, salesCents]) => ({ productID, salesCents }))
    .sort((left, right) => right.salesCents - left.salesCents)
  return costOfSales
}

/**
 * restockRatiosOf is what each buying site pays for each purpose per sol the company sells: the cost of
 * sales per gross sol, grossed up by the IGV the restock purchases carry, split by who bought them.
 * Without restock purchases in the history the company lane buys it all as merchandise.
 */
export function restockRatiosOf(costOfSales: ICostOfSales, restockShares: IRestockShare[], restockTaxRatio: number): IRestockRatio[] {
  if (costOfSales.grossSalesCents <= 0 || costOfSales.costCents <= 0) return []
  const paidPerSol = costOfSales.costCents / (1 - restockTaxRatio) / costOfSales.grossSalesCents
  const shares = restockShares.length ? restockShares : [{ siteID: 0, purpose: PURPOSE_MERCHANDISE, share: 1 }]
  return shares.map((restockShare) => ({ siteID: restockShare.siteID, purpose: restockShare.purpose, ratio: paidPerSol * restockShare.share }))
}

/**
 * The window from the company's first sale: before it the business was not selling through Genix,
 * and months of zeros read as demand would flatten every shape (as in the sales forecast).
 */
export const clipWindowToFirstSale = (window: ICashFlowWindow, firstSaleDay: number): ICashFlowWindow =>
  ({ ...window, startDay: Math.max(window.startDay, firstSaleDay) })

/** The series cut to a later window start. */
export const clipSeries = (series: ICashFlowSeries[], window: ICashFlowWindow, clipped: ICashFlowWindow): ICashFlowSeries[] =>
  series.map((oneSeries) => ({ ...oneSeries, values: oneSeries.values.slice(clipped.startDay - window.startDay) }))

/** FNV-1a over a span of days (in cents), to tell whether the history a state learned has changed since. */
export function hashSeriesDays(values: Float64Array, fromIndex: number, toIndex: number): number {
  let hash = 2166136261
  for (let index = Math.max(0, fromIndex); index <= toIndex && index < values.length; index++) {
    hash = Math.imul(hash ^ Math.round(values[index] * 100), 16777619) >>> 0
  }
  return hash
}

/** The day span a stored state's change check covers, as indexes of a series starting on startDay. */
export const changeCheckSpan = (stateLastDay: number, startDay: number) =>
  ({ fromIndex: stateLastDay - CHANGE_CHECK_DAYS + 1 - startDay, toIndex: stateLastDay - startDay })

/** What the worker keeps in IndexedDB per company: the engine state and what it learned. */
export interface IStoredEngineState {
  version: number
  lastDay: number
  /** The state's series in its order (keys()), and the hash of each one's change-check span. */
  keys: string[]
  recentHashes: number[]
  state: Uint8Array
}

export type TEnginePlan = { mode: 'full' } | { mode: 'incremental', refitKeys: string[] }

/**
 * planEngineRun decides how much of the stored state is reused. It is fitted from scratch when there
 * is none, it is of another version, or it is too old to be updated (its last day before the
 * window's history, or after yesterday). Otherwise it is updated with the new days, after fitting
 * again the new series and those whose recent history changed since it learned it.
 */
export function planEngineRun(stored: IStoredEngineState | undefined, series: ICashFlowSeries[], window: ICashFlowWindow): TEnginePlan {
  if (!stored || stored.version !== ENGINE_STATE_VERSION || stored.lastDay > window.lastDay
    || stored.lastDay - window.startDay + 1 < MIN_ENGINE_HISTORY_DAYS) {
    return { mode: 'full' }
  }
  const storedPositionByKey = new Map(stored.keys.map((key, position) => [key, position]))
  const { fromIndex, toIndex } = changeCheckSpan(stored.lastDay, window.startDay)
  const refitKeys = series
    .filter((oneSeries) => {
      const position = storedPositionByKey.get(oneSeries.key)
      return position === undefined || hashSeriesDays(oneSeries.values, fromIndex, toIndex) !== stored.recentHashes[position]
    })
    .map((oneSeries) => oneSeries.key)
  return { mode: 'incremental', refitKeys }
}

/** A site's share of the paid amount at each delay (index = days after the document), and where it came from. */
export interface IDelayCurve {
  shares: number[]
  source: 'site' | 'company' | 'none'
}

export type TCashDirection = 'collection' | 'payment'

export interface IDelayCurves {
  curveOf: (direction: TCashDirection, siteID: number) => IDelayCurve
}

/**
 * buildDelayCurves measures, per site and direction, how the paid amount spreads over the days after
 * its document (§4), from the cash-delay files of the last DELAY_CURVE_DAYS. A register gives its site
 * and currency. A site with fewer than DELAY_CURVE_MIN_ENTRIES (day, delay) entries uses the company
 * curve; without any payment at all, everything is paid on the document's day.
 */
export function buildDelayCurves(
  delayFiles: FrameFileRows[], cashBanks: { ID: number, SiteID: number, CurrencyType: number }[], usdSellRate: number, fromDay: number,
): IDelayCurves {
  const cashBankByID = new Map(cashBanks.map((cashBank) => [cashBank.ID, cashBank]))
  type ICurveSums = { amounts: number[], entries: number }
  const newSums = (): ICurveSums => ({ amounts: new Array(DELAY_MAX_DAYS + 1).fill(0), entries: 0 })
  const sumsBySiteDirection = new Map<string, ICurveSums>()
  const companySums: Record<TCashDirection, ICurveSums> = { collection: newSums(), payment: newSums() }

  for (const file of delayFiles) {
    if ((file.keys[KEY_DATE] as number) < fromDay) continue
    const cashBank = cashBankByID.get(file.keys[KEY_CASH_BANK] as number)
    const types = file.rows[DELAY_ROW_TYPE] as number[]
    const delays = file.rows[DELAY_ROW_DAYS] as number[]
    const amounts = file.sums[DELAY_SUM_AMOUNT] as number[]
    for (let rowIndex = 0; rowIndex < types.length; rowIndex++) {
      const direction: TCashDirection = types[rowIndex] === CASH_MOVEMENT_SALE_COLLECTION ? 'collection' : 'payment'
      const amountPEN = Math.abs(toPEN(amounts[rowIndex], cashBank?.CurrencyType || 1, usdSellRate))
      const delay = Math.min(Math.max(delays[rowIndex], 0), DELAY_MAX_DAYS)
      const siteKey = `${cashBank?.SiteID || 0}_${direction}`
      let siteSums = sumsBySiteDirection.get(siteKey)
      if (!siteSums) { siteSums = newSums(); sumsBySiteDirection.set(siteKey, siteSums) }
      for (const sums of [siteSums, companySums[direction]]) {
        sums.amounts[delay] += amountPEN
        sums.entries++
      }
    }
  }

  const sharesOf = (sums: ICurveSums) => {
    const total = sums.amounts.reduce((sum, amount) => sum + amount, 0)
    return sums.amounts.map((amount) => amount / total)
  }
  const companyCurves: Record<TCashDirection, IDelayCurve> = {
    collection: { shares: [], source: 'company' }, payment: { shares: [], source: 'company' },
  }
  for (const direction of ['collection', 'payment'] as TCashDirection[]) {
    companyCurves[direction] = companySums[direction].entries > 0
      ? { shares: sharesOf(companySums[direction]), source: 'company' }
      : { shares: [1], source: 'none' }
  }
  return {
    curveOf: (direction, siteID) => {
      const siteSums = sumsBySiteDirection.get(`${siteID}_${direction}`)
      return siteSums && siteSums.entries >= DELAY_CURVE_MIN_ENTRIES
        ? { shares: sharesOf(siteSums), source: 'site' }
        : companyCurves[direction]
    },
  }
}

/** The engine's answer the page needs: its series in state order and their forecast from firstDay. */
export interface IEngineForecast {
  siteIDs: number[]
  productIDs: number[]
  firstDay: number
  horizon: number
  /** Series-major, soles. */
  values: number[]
}

/** Days of recent sales that stand for a planned product's own forecast (§17). */
export const PLAN_RECENT_SALES_DAYS = 28

// The "sale-summary" frame (backend sales/types SaleSummaryFrame): Keys [Date, SiteID], Rows
// [ProductID], Sums [AmountPEN in cents, DebtAmountPEN, SoldQuantity, PendingQuantity].
const SALE_KEY_SITE_ID = 1
const SALE_ROW_PRODUCT_ID = 0
const SALE_SUM_AMOUNT = 0
const SALE_SUM_QUANTITY = 2
// A frame file keeps a float sum as round(v × 1e6) (genix-orm dataframe.FloatScale).
const FRAME_FLOAT_SCALE = 1e6

/** Each product's recent sales, as the sales plan's pull on the cash flow reads them. */
export interface IRecentProductSales {
  /** Soles per day of each product at each site. */
  dailySolesBySiteOfProduct: Map<number, Map<number, number>>
  /** Each product's average sold price per unit, in soles. */
  unitPriceOfProduct: Map<number, number>
  /** Each site's share of the company's sales. */
  companySiteShares: Map<number, number>
}

/** recentProductSalesOf adds up the sale-summary files of the last `days` days (one file per day and site). */
export function recentProductSalesOf(files: FrameFileRows[], days: number): IRecentProductSales {
  const centsBySiteOfProduct = new Map<number, Map<number, number>>()
  const centsAndUnitsOfProduct = new Map<number, { cents: number, units: number }>()
  const centsBySite = new Map<number, number>()
  for (const file of files) {
    const siteID = file.keys[SALE_KEY_SITE_ID] as number
    const productIDs = file.rows[SALE_ROW_PRODUCT_ID] as number[]
    const amounts = file.sums[SALE_SUM_AMOUNT] as number[]
    const quantities = file.sums[SALE_SUM_QUANTITY] as number[]
    productIDs.forEach((productID, rowIndex) => {
      const productCentsBySite = centsBySiteOfProduct.get(productID) || new Map<number, number>()
      productCentsBySite.set(siteID, (productCentsBySite.get(siteID) || 0) + amounts[rowIndex])
      centsBySiteOfProduct.set(productID, productCentsBySite)
      const totals = centsAndUnitsOfProduct.get(productID) || { cents: 0, units: 0 }
      totals.cents += amounts[rowIndex]
      totals.units += quantities[rowIndex] / FRAME_FLOAT_SCALE
      centsAndUnitsOfProduct.set(productID, totals)
      centsBySite.set(siteID, (centsBySite.get(siteID) || 0) + amounts[rowIndex])
    })
  }
  const dailySolesBySiteOfProduct = new Map([...centsBySiteOfProduct].map(([productID, centsOfSite]) =>
    [productID, new Map([...centsOfSite].map(([siteID, cents]) => [siteID, cents / 100 / days]))]))
  const unitPriceOfProduct = new Map([...centsAndUnitsOfProduct]
    .filter(([, totals]) => totals.units > 0 && totals.cents > 0)
    .map(([productID, totals]) => [productID, totals.cents / 100 / totals.units]))
  return { dailySolesBySiteOfProduct, unitPriceOfProduct, companySiteShares: sharesOf(centsBySite) }
}

/**
 * pullSalesForecastTowardPlan bends the engine's sales toward the sales plan (§17). The engine
 * forecasts each site's sales as one series in soles, not per product, so a planned product's own
 * forecast is taken as its recent daily sales at each site, pulled toward its plan in soles (planned
 * units × its recent average price, else its list price) by core/sales-plan.ts
 * pullForecastTowardPlan; the difference lands on the site's sales series. plannedUnitsByProduct holds
 * the planned units per day from the forecast's firstDay, over its horizon. A sum below 0 is cut to 0.
 */
export function pullSalesForecastTowardPlan(forecast: IEngineForecast, plannedUnitsByProduct: Map<number, number[]>,
  recent: IRecentProductSales, listPriceOf: (productID: number) => number | undefined, pull: number): IEngineForecast {
  if (pull <= 0 || plannedUnitsByProduct.size === 0) return forecast
  const siteIDs = [...forecast.siteIDs], productIDs = [...forecast.productIDs], values = [...forecast.values]
  const salesPositionOfSite = new Map<number, number>()
  siteIDs.forEach((siteID, position) => { if (isSalesSeries(productIDs[position])) salesPositionOfSite.set(siteID, position) })
  // A site with planned sales but no sales series of its own (too little history) gets one.
  const salesPositionOf = (siteID: number) => {
    let position = salesPositionOfSite.get(siteID)
    if (position === undefined) {
      position = siteIDs.push(siteID) - 1
      productIDs.push(SALES_PRODUCT_ID)
      values.push(...new Array(forecast.horizon).fill(0))
      salesPositionOfSite.set(siteID, position)
    }
    return position
  }

  for (const [productID, plannedUnits] of plannedUnitsByProduct) {
    const unitPrice = recent.unitPriceOfProduct.get(productID) ?? listPriceOf(productID)
    if (!unitPrice) continue
    const dailySolesBySite = recent.dailySolesBySiteOfProduct.get(productID) || new Map<number, number>()
    const recentForecastBySite = new Map([...dailySolesBySite].map(([siteID, soles]) => [siteID, new Array<number>(forecast.horizon).fill(soles)]))
    const pulledBySite = pullForecastTowardPlan(recentForecastBySite, plannedUnits.map((units) => units * unitPrice), pull, recent.companySiteShares)
    for (const [siteID, pulledSoles] of pulledBySite) {
      const position = salesPositionOf(siteID)
      const recentSoles = dailySolesBySite.get(siteID) || 0
      pulledSoles.forEach((soles, offset) => { values[position * forecast.horizon + offset] += soles - recentSoles })
    }
  }
  return { ...forecast, siteIDs, productIDs, values: values.map((value) => Number.isFinite(value) ? Math.max(0, value) : value) }
}

export interface IForecastFlows {
  commitments: ICashFlowCommitment[]
  /** Forecast gross sales and spending of the whole company per day (PEN cents), for the taxes. */
  salesByDay: Map<number, number>
  spendingByDay: Map<number, number>
}

// The forecast streams: each engine product's, then the restock purposes'.
const STREAM_OF_SPENDING_PRODUCT: Record<number, number> = {
  [OTHER_SPENDING_PRODUCT_ID]: CASH_FLOW_STREAM_FORECAST_OTHER, [ASSETS_PRODUCT_ID]: CASH_FLOW_STREAM_FORECAST_ASSETS,
}
const STREAM_OF_RESTOCK_PURPOSE: Record<number, number> = {
  [PURPOSE_MERCHANDISE]: CASH_FLOW_STREAM_FORECAST_MERCHANDISE, [PURPOSE_SUPPLIES]: CASH_FLOW_STREAM_FORECAST_SUPPLIES,
}
const FORECAST_LABELS: Record<number, string> = {
  [CASH_FLOW_STREAM_FORECAST_COLLECTIONS]: 'Collection of forecast sales|Cobro de ventas pronosticadas',
  [CASH_FLOW_STREAM_FORECAST_MERCHANDISE]: 'Payment of merchandise to restock|Pago de mercadería para reponer',
  [CASH_FLOW_STREAM_FORECAST_SUPPLIES]: 'Payment of supplies to produce|Pago de insumos para producir',
  [CASH_FLOW_STREAM_FORECAST_OTHER]: 'Payment of forecast expenses|Pago de gastos pronosticados',
  [CASH_FLOW_STREAM_FORECAST_ASSETS]: 'Payment of forecast assets|Pago de activos pronosticados',
}

/**
 * forecastFlows turns the forecast documents into cash (§4): each day's forecast is spread over the
 * following days by its site's curve, cash(d) = Σ_k forecast(d − k) · share(k). The engine forecasts
 * sales, other spending and assets; merchandise and supplies are bought on the day of the sales they
 * restock: each restock ratio × the company's forecast sales of the day, paid by the buying site's
 * curve. Only documents dated tomorrow or later are forecast: today's and the past are Known. One
 * commitment per stream, site and day, up to endDay.
 */
export function forecastFlows(forecast: IEngineForecast, curves: IDelayCurves, today: number, endDay: number,
  restockRatios: IRestockRatio[]): IForecastFlows {
  const amountByStreamSiteDay = new Map<string, { stream: number, siteID: number, day: number, amount: number }>()
  const salesByDay = new Map<number, number>()
  const spendingByDay = new Map<number, number>()
  // Adds a document of a day as cash over the following days, signed by its direction.
  const addDocument = (stream: number, siteID: number, documentDay: number, documentCents: number, isInflow: boolean) => {
    const totals = isInflow ? salesByDay : spendingByDay
    totals.set(documentDay, (totals.get(documentDay) || 0) + documentCents)
    const { shares } = curves.curveOf(isInflow ? 'collection' : 'payment', siteID)
    for (let delay = 0; delay < shares.length && documentDay + delay <= endDay; delay++) {
      if (!shares[delay]) continue
      const day = documentDay + delay
      const key = `${stream}_${siteID}_${day}`
      const entry = amountByStreamSiteDay.get(key) || { stream, siteID, day, amount: 0 }
      entry.amount += documentCents * shares[delay] * (isInflow ? 1 : -1)
      amountByStreamSiteDay.set(key, entry)
    }
  }

  forecast.siteIDs.forEach((siteID, position) => {
    const productID = forecast.productIDs[position]
    const isSales = isSalesSeries(productID)
    const stream = isSales ? CASH_FLOW_STREAM_FORECAST_COLLECTIONS : STREAM_OF_SPENDING_PRODUCT[productID]
    if (!stream) return
    for (let offset = 0; offset < forecast.horizon; offset++) {
      const documentDay = forecast.firstDay + offset
      // A series the engine could not forecast answers NaN: it adds nothing.
      const value = forecast.values[position * forecast.horizon + offset]
      const documentCents = Number.isFinite(value) ? Math.max(0, value) * 100 : 0
      if (documentDay <= today || documentDay > endDay || documentCents === 0) continue
      addDocument(stream, siteID, documentDay, documentCents, isSales)
    }
  })
  // The restock purchases follow the forecast sales just summed, day by day.
  const forecastSalesByDay = [...salesByDay]
  for (const restockRatio of restockRatios) {
    for (const [documentDay, salesCents] of forecastSalesByDay) {
      addDocument(STREAM_OF_RESTOCK_PURPOSE[restockRatio.purpose], restockRatio.siteID, documentDay, salesCents * restockRatio.ratio, false)
    }
  }

  const commitments = [...amountByStreamSiteDay.values()]
    .map((entry): ICashFlowCommitment => ({
      Stream: entry.stream, Layer: CASH_FLOW_LAYER_FORECAST, SiteID: entry.siteID, SourceID: 0, Label: FORECAST_LABELS[entry.stream],
      Date: entry.day, DueDate: 0, Amount: Math.round(entry.amount), CurrencyType: 1,
    }))
    .filter((commitment) => commitment.Amount !== 0)
  return { commitments, salesByDay, spendingByDay }
}

/**
 * forecastTaxes completes each open or future period with the forecast sales and spending (§7.3):
 * IGV = sales IGV (the closed periods' ratio) − crédito fiscal (the spending's ratio) − the saldo a
 * favor carried, a negative result carrying forward; renta = rate × net sales; a Nuevo RUS company
 * pays its cuota instead. The bases hold what the open period recorded so far (the cash-documents
 * frame). Each tax falls due on its period's SUNAT date, in the company lane.
 */
export function forecastTaxes(input: {
  rules: ITaxRules
  openBases: ITaxPeriodBase[]
  salesTaxRatio: number
  creditCarried: number
  salesByDay: Map<number, number>
  spendingByDay: Map<number, number>
  purchaseTaxRatio: number
}): ICashFlowCommitment[] {
  const { rules, salesTaxRatio } = input
  const sumOfPeriod = (amountsByDay: Map<number, number>, period: number) => {
    let total = 0
    for (const [day, amount] of amountsByDay) if (periodOfDay(day) === period) total += amount
    return total
  }
  const commitments: ICashFlowCommitment[] = []
  const addTax = (period: number, dueDate: number, name: string, amount: number) => {
    if (amount <= 0) return
    commitments.push({
      Stream: CASH_FLOW_STREAM_FORECAST_TAXES, Layer: CASH_FLOW_LAYER_FORECAST, SiteID: 0, SourceID: period,
      Label: `${name} ${period}`, Date: dueDate, DueDate: dueDate, Amount: -Math.round(amount), CurrencyType: 1,
    })
  }
  let creditCarried = input.creditCarried
  for (const base of input.openBases) {
    if (rules.NrusQuota > 0) {
      addTax(base.period, base.dueDate, 'Nuevo RUS', rules.NrusQuota)
      continue
    }
    const salesGross = sumOfPeriod(input.salesByDay, base.period)
    const salesTax = base.salesTax + salesGross * salesTaxRatio
    const salesNet = base.salesNet + salesGross - salesGross * salesTaxRatio
    if (rules.ChargesIgv) {
      const igv = salesTax - base.purchaseTaxCredit - base.retentionCredit - sumOfPeriod(input.spendingByDay, base.period) * input.purchaseTaxRatio - creditCarried
      creditCarried = Math.max(0, -igv)
      addTax(base.period, base.dueDate, 'IGV', igv)
    }
    addTax(base.period, base.dueDate, 'Renta', salesNet * rules.IncomeTaxRate / 10000)
  }
  return commitments
}

/**
 * The statistical warnings (§11): a history shorter than a year (no yearly season, so the monthly
 * view is flatter than it will be), sites selling for less than HISTORY_SHORT_DAYS, and sites whose
 * delay curve fell back to the company's or to day 0.
 */
export function forecastWarnings(input: {
  window: ICashFlowWindow
  firstSaleDayBySite: Map<number, number>
  series: ICashFlowSeries[]
  curves: IDelayCurves
  siteName: (siteID: number) => string
}): ICashFlowServerWarning[] {
  const warnings: ICashFlowServerWarning[] = []
  const push = (code: string, records: { ID: number, Label: string }[]) => {
    if (records.length > 0) warnings.push({ Code: code, AmountAtStakePEN: 0, Records: records, RecordCount: records.length })
  }
  const historyDays = input.window.lastDay - input.window.startDay + 1
  push('history-under-year', historyDays < HISTORY_DAYS ? [{ ID: 0, Label: `${historyDays} d` }] : [])
  push('history-short', [...input.firstSaleDayBySite]
    .filter(([, firstSaleDay]) => input.window.lastDay - firstSaleDay + 1 < HISTORY_SHORT_DAYS)
    .map(([siteID, firstSaleDay]) => ({ ID: siteID, Label: `${input.siteName(siteID)} · ${input.window.lastDay - firstSaleDay + 1} d` })))
  const fallbackCurves: { ID: number, Label: string }[] = []
  for (const oneSeries of input.series) {
    const direction: TCashDirection = isSalesSeries(oneSeries.productID) ? 'collection' : 'payment'
    const label = `${input.siteName(oneSeries.siteID)} · ${direction === 'collection' ? 'cobros' : 'pagos'}`
    if (input.curves.curveOf(direction, oneSeries.siteID).source !== 'site' && !fallbackCurves.some((record) => record.Label === label)) {
      fallbackCurves.push({ ID: oneSeries.siteID, Label: label })
    }
  }
  push('delay-curve-missing', fallbackCurves)
  return warnings
}

/**
 * The products with no cost in the stock: sold in the history (left out of the margin and of what the
 * forecast restocks), or in the sales plan (their planned sales restock at the others' cost).
 */
export function costWarnings(costOfSales: ICostOfSales, unitCostOfProduct: Map<number, number>, plannedProductIDs: number[],
  productName: (productID: number) => string): ICashFlowServerWarning[] {
  const soldWithoutCost = costOfSales.uncostedSales
    .map((sale) => ({ ID: sale.productID, Label: productName(sale.productID), amountPEN: sale.salesCents }))
  const plannedWithoutCost = plannedProductIDs.filter((productID) => !unitCostOfProduct.has(productID))
    .map((productID) => ({ ID: productID, Label: productName(productID), amountPEN: 0 }))
  return ([['sale-without-cost', soldWithoutCost], ['plan-product-without-cost', plannedWithoutCost]] as const)
    .filter(([, records]) => records.length > 0)
    .map(([code, records]) => makeWarning(code, records))
}

/** The series packed series-major for the worker, with the change-check hashes the stored state keeps. */
export interface IEngineRunRequest {
  runID: number
  storageKey: string
  window: ICashFlowWindow
  horizonDays: number
  calendarDays: Int32Array
  calendarTypes: Uint8Array
  keys: string[]
  siteIDs: Int32Array
  productIDs: Int32Array
  categoryIDs: Int32Array
  /** Series-major over the window. */
  values: Float64Array
}

/** A series the engine reads as silent on its last day: `days` without sales or spending (ENGINE_SILENCE_DAYS). */
export interface IEngineSilence {
  siteID: number
  productID: number
  days: number
}

export type IEngineWorkerAnswer =
  | { runID: number, forecast: IEngineForecast, silences: IEngineSilence[], mode: TEnginePlan['mode'] }
  | { runID: number, error: string }

/**
 * The series the engine forecasts as if their records resumed: the user must know the forecast holds
 * through days that recorded nothing. One record per site and direction, dated by its last movement.
 */
export function silenceWarnings(silences: IEngineSilence[], lastDay: number, siteName: (siteID: number) => string,
  dateOf: (unixDay: number) => string): ICashFlowServerWarning[] {
  const records = silences.map((silence) => ({
    ID: silence.siteID,
    Label: `${siteName(silence.siteID)} · ${isSalesSeries(silence.productID) ? 'ventas' : 'pagos'} · ${silence.days} d, desde ${dateOf(lastDay - silence.days)}`,
  }))
  return records.length ? [{ Code: 'series-silent', AmountAtStakePEN: 0, Records: records, RecordCount: records.length }] : []
}

export const packEngineRequest = (
  runID: number, storageKey: string, series: ICashFlowSeries[], window: ICashFlowWindow, horizonDays: number,
  calendarEvents: { Date: number, EventType: number }[],
): IEngineRunRequest => {
  const dayCount = window.lastDay - window.startDay + 1
  const values = new Float64Array(series.length * dayCount)
  series.forEach((oneSeries, seriesIndex) => values.set(oneSeries.values, seriesIndex * dayCount))
  return {
    runID, storageKey, window, horizonDays,
    calendarDays: Int32Array.from(calendarEvents.map((event) => event.Date)),
    calendarTypes: Uint8Array.from(calendarEvents.map((event) => event.EventType)),
    keys: series.map((oneSeries) => oneSeries.key),
    siteIDs: Int32Array.from(series.map((oneSeries) => oneSeries.siteID)),
    productIDs: Int32Array.from(series.map((oneSeries) => oneSeries.productID)),
    categoryIDs: Int32Array.from(series.map((oneSeries) => oneSeries.categoryID)),
    values,
  }
}
