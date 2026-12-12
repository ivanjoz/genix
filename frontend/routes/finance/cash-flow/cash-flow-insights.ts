import type { ICashFlowCommitment } from '#services/finance/cash-flow.svelte.ts'
import {
  CASH_FLOW_STREAM_ASSET_PAYABLE, CASH_FLOW_STREAM_FORECAST_COLLECTIONS, CASH_FLOW_STREAM_MERCHANDISE_PAYABLE,
  CASH_FLOW_STREAM_OTHER_PAYABLE, CASH_FLOW_STREAM_RECEIVABLE, CASH_FLOW_STREAM_SUPPLIES_PAYABLE, isInLane, toPEN,
  type ICashFlowGrid, type ICashFlowRow,
} from './cash-flow.ts'
import type { ICostOfSales } from './cash-flow-forecast.ts'

// Pure logic of the report's cards and the charts tab: what the lane's grid says at a glance. No
// Svelte, no fetch. Amounts in PEN cents.

// The registered payables: what was bought and not paid yet, by what it buys.
const PAYABLE_STREAMS = [CASH_FLOW_STREAM_MERCHANDISE_PAYABLE, CASH_FLOW_STREAM_SUPPLIES_PAYABLE, CASH_FLOW_STREAM_OTHER_PAYABLE,
  CASH_FLOW_STREAM_ASSET_PAYABLE]

/**
 * The lane's open receivables and payables, whatever their date: the sales on credit not collected
 * yet and the purchases and bills not paid yet. Both positive.
 */
export function openDocumentTotals(commitments: ICashFlowCommitment[], lane: number, usdSellRate: number) {
  let receivable = 0, payable = 0
  for (const commitment of commitments) {
    if (!isInLane(commitment.SiteID, lane)) continue
    const amountPEN = toPEN(commitment.Amount, commitment.CurrencyType, usdSellRate)
    if (commitment.Stream === CASH_FLOW_STREAM_RECEIVABLE) receivable += amountPEN
    else if (PAYABLE_STREAMS.includes(commitment.Stream)) payable -= amountPEN
  }
  return { receivable, payable }
}

/**
 * The average sales margin: what is left of each sol sold, net of IGV, once what it sold is valued at
 * today's average cost (last 12 months, the products with a cost). null without a costed sale.
 */
export const averageSalesMargin = (costOfSales: ICostOfSales | null): number | null =>
  costOfSales && costOfSales.netSalesCents > 0 && costOfSales.costCents > 0 ? 1 - costOfSales.costCents / costOfSales.netSalesCents : null

/** The margin once prices change by priceChange (0.1 = +10 %, −0.1 = −10 %), the cost of what is sold held. */
export const marginAfterPriceChange = (margin: number, priceChange: number) => 1 - (1 - margin) / (1 + priceChange)

export type BreakEvenPriceChange =
  | { status: 'unreachable', day: number }
  | { status: 'without-sales' }
  | { status: 'change', rate: number }

/**
 * The price change on the forecast sales that brings the period's lowest balance to exactly zero:
 * the break-even. A change of x adds x × the forecast collections collected so far to each day's
 * balance (the volume and the restock purchases held; the taxes on the extra sales left out), so each
 * day with collections stays at or above zero from x = −balance ÷ collected, and the break-even is the
 * largest of them: positive when the cash goes negative (the rise it needs), negative when it has room
 * (how far prices can drop). unreachable: a day goes negative before any forecast sale is collected.
 * without-sales: the cash stays at or above zero even if the forecast sales collect nothing.
 */
export function breakEvenPriceChange(dailyGrid: ICashFlowGrid): BreakEvenPriceChange {
  const forecastRow = dailyGrid.rows.find((row) => row.streamID === CASH_FLOW_STREAM_FORECAST_COLLECTIONS)
  let collectedSoFar = 0, rate = -Infinity
  for (let dayIndex = 0; dayIndex < dailyGrid.days.length; dayIndex++) {
    collectedSoFar += forecastRow?.cells[dayIndex].amount || 0
    const balance = dailyGrid.closing[dayIndex]
    if (collectedSoFar > 0) {
      rate = Math.max(rate, -balance / collectedSoFar)
    } else if (balance < 0) {
      return { status: 'unreachable', day: dailyGrid.days[dayIndex] }
    }
  }
  // A price can drop by 100 % at most: below that, no price keeps the cash from staying positive.
  return rate > -1 ? { status: 'change', rate } : { status: 'without-sales' }
}

/** The lowest closing balance of the grid and the column it falls on. */
export function lowestBalance(grid: ICashFlowGrid): { day: number, amount: number } {
  let lowestIndex = 0
  grid.closing.forEach((balance, index) => { if (balance < grid.closing[lowestIndex]) lowestIndex = index })
  return { day: grid.days[lowestIndex], amount: grid.closing[lowestIndex] }
}

/** The row's money in (sign 1) or out (sign −1) per column, positive, the overdue counted in the first column. */
const flowOfRow = (row: ICashFlowRow, sign: 1 | -1): number[] => {
  const sumOfSign = (items: ICashFlowRow['overdue']['items']) =>
    items.reduce((total, item) => total + (Math.sign(item.amountPEN) === sign ? item.amountPEN * sign : 0), 0)
  return row.cells.map((cell, columnIndex) => sumOfSign(cell.items) + (columnIndex === 0 ? sumOfSign(row.overdue.items) : 0))
}

/**
 * The outflows of each row per column, for the stacked bars, in the table's order: every row that
 * pays something in the period keeps its own series. Positive amounts.
 */
export function outflowsByRow(grid: ICashFlowGrid): { streamID: number, values: number[] }[] {
  return grid.rows
    .map((row) => ({ streamID: row.streamID, values: flowOfRow(row, -1) }))
    .filter((row) => row.values.some((amount) => amount > 0))
}

const flowByColumn = (grid: ICashFlowGrid, sign: 1 | -1): number[] => grid.rows.reduce((totals, row) => {
  flowOfRow(row, sign).forEach((amount, columnIndex) => { totals[columnIndex] += amount })
  return totals
}, grid.days.map(() => 0))

/** The inflows of every row added up per column. Positive amounts. */
export const inflowsByColumn = (grid: ICashFlowGrid): number[] => flowByColumn(grid, 1)

/** The outflows of every row added up per column. Positive amounts. */
export const outflowsByColumn = (grid: ICashFlowGrid): number[] => flowByColumn(grid, -1)

/**
 * What each row has overdue (due before today and still open), in the table's order: the rows with
 * nothing overdue are left out. Positive amounts: the row tells collecting from paying.
 */
export function overdueByRow(grid: ICashFlowGrid): { streamID: number, amount: number }[] {
  return grid.rows
    .filter((row) => row.overdue.amount !== 0)
    .map((row) => ({ streamID: row.streamID, amount: Math.abs(row.overdue.amount) }))
}
