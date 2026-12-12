import { describe, expect, it } from 'vitest'
import type { ICashFlowCommitment } from '#services/finance/cash-flow.svelte.ts'
import { buildCashFlowGrid, CASH_FLOW_STREAM_FORECAST_COLLECTIONS, LANE_TOTAL } from './cash-flow.ts'
import {
  averageSalesMargin, breakEvenPriceChange, inflowsByColumn, lowestBalance, marginAfterPriceChange, openDocumentTotals, outflowsByColumn,
  outflowsByRow, overdueByRow,
} from './cash-flow-insights.ts'

const TODAY = 20000

const commitment = (overrides: Partial<ICashFlowCommitment>): ICashFlowCommitment => ({
  Stream: 1, Layer: 1, SiteID: 1, SourceID: 1, Label: 'x', Date: TODAY, DueDate: TODAY, Amount: 0, CurrencyType: 1, ...overrides,
})

const gridOf = (commitments: ICashFlowCommitment[], opening: number, horizonDays = 4) => buildCashFlowGrid({
  commitments, entries: [], cashBanks: [{ SiteID: 1, CurrencyType: 1, CurrentAmount: opening }],
  lane: LANE_TOTAL, today: TODAY, horizonDays, usdSellRate: 1000,
})

describe('openDocumentTotals', () => {
  it('adds the lane\'s receivables and registered payables, whatever their date', () => {
    const totals = openDocumentTotals([
      commitment({ Stream: 1, Amount: 500, Date: TODAY + 400 }),
      commitment({ Stream: 2, Amount: -200 }),
      commitment({ Stream: 16, Amount: -100, CurrencyType: 2 }),
      commitment({ Stream: 9, Amount: -999 }), // a loan installment is not a payable document
      commitment({ Stream: 1, Amount: 700, SiteID: 2 }),
    ], 1, 3500)
    expect(totals).toEqual({ receivable: 500, payable: 200 + 350 })
  })
})

describe('margin', () => {
  it('is what each sol sold leaves over its cost, net of IGV', () => {
    const costOfSales = { costCents: 700, netSalesCents: 1000, grossSalesCents: 1180, uncostedSales: [] }
    expect(averageSalesMargin(costOfSales)).toBeCloseTo(0.3)
    expect(averageSalesMargin({ ...costOfSales, costCents: 0 })).toBeNull()
    expect(averageSalesMargin(null)).toBeNull()
    // Prices +25 %: cost 0.7 over 1.25 → margin 44 %. Prices −12.5 %: cost 0.7 over 0.875 → 20 %.
    expect(marginAfterPriceChange(0.3, 0.25)).toBeCloseTo(0.44)
    expect(marginAfterPriceChange(0.3, -0.125)).toBeCloseTo(0.2)
  })

  it('finds the price rise that brings the lowest balance to zero when the cash goes negative', () => {
    const grid = gridOf([
      commitment({ Stream: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, Date: TODAY, Amount: 1000 }),
      commitment({ Stream: 3, Date: TODAY + 1, Amount: -1300 }), // balance −200 with 1000 collected → +20 %
      commitment({ Stream: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, Date: TODAY + 2, Amount: 1000 }),
      commitment({ Stream: 3, Date: TODAY + 3, Amount: -1300 }), // balance −500 with 2000 collected → +25 %
    ], 100)
    expect(grid.closing).toEqual([1100, -200, 800, -500])
    const breakEven = breakEvenPriceChange(grid)
    expect(breakEven.status).toBe('change')
    if (breakEven.status === 'change') expect(breakEven.rate).toBeCloseTo(0.25)
  })

  it('finds how far prices can drop before the cash goes below zero', () => {
    const grid = gridOf([
      commitment({ Stream: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, Date: TODAY, Amount: 1000 }),
      commitment({ Stream: 3, Date: TODAY + 1, Amount: -600 }), // balance 500 with 1000 collected → −50 %
      commitment({ Stream: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, Date: TODAY + 2, Amount: 1000 }),
      commitment({ Stream: 3, Date: TODAY + 3, Amount: -1200 }), // balance 300 with 2000 collected → −15 %
    ], 100)
    expect(grid.closing).toEqual([1100, 500, 1500, 300])
    const breakEven = breakEvenPriceChange(grid)
    expect(breakEven.status).toBe('change')
    if (breakEven.status === 'change') expect(breakEven.rate).toBeCloseTo(-0.15)
  })

  it('cannot fix a day that goes negative before any forecast sale is collected', () => {
    expect(breakEvenPriceChange(gridOf([commitment({ Stream: 3, Date: TODAY + 1, Amount: -500 })], 100)))
      .toEqual({ status: 'unreachable', day: TODAY + 1 })
  })

  it('needs no forecast sale when the cash stays positive without their collections', () => {
    expect(breakEvenPriceChange(gridOf([], 100))).toEqual({ status: 'without-sales' })
    // Even with prices at zero (−100 %) the balance stays at 5000.
    expect(breakEvenPriceChange(gridOf([commitment({ Stream: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, Date: TODAY + 1, Amount: 1000 })], 5000)))
      .toEqual({ status: 'without-sales' })
  })
})

describe('charts', () => {
  const grid = gridOf([
    commitment({ Stream: 1, Date: TODAY, DueDate: TODAY - 3, Amount: 300 }), // overdue receivable
    commitment({ Stream: 2, Date: TODAY + 1, Amount: -400 }),
    commitment({ Stream: 3, Date: TODAY + 2, Amount: -50 }),
    commitment({ Stream: 5, Date: TODAY + 2, Amount: -100 }),
    commitment({ Stream: 6, Date: TODAY + 3, Amount: -30 }),
  ], 1000)

  it('gives each outflow row its own series per column, in the table order', () => {
    expect(outflowsByRow(grid)).toEqual([
      { streamID: 2, values: [0, 400, 0, 0] },
      { streamID: 3, values: [0, 0, 50, 0] },
      { streamID: 5, values: [0, 0, 100, 0] },
      { streamID: 6, values: [0, 0, 0, 30] },
    ])
  })

  it('adds up the inflows per column, the overdue in the first one', () => {
    const inflows = inflowsByColumn(grid)
    expect(inflows).toEqual([300, 0, 0, 0])
    // The opening plus each column's inflows minus its outflows walks the closing balance.
    let balance = grid.opening
    const outflows = outflowsByColumn(grid)
    expect(outflows).toEqual([0, 400, 150, 30])
    const walked = inflows.map((amount, columnIndex) => balance += amount - outflows[columnIndex])
    expect(walked).toEqual(grid.closing)
    expect(lowestBalance(grid)).toEqual({ day: TODAY + 3, amount: 720 })
  })

  it('lists the overdue of each row that has some, as positive amounts', () => {
    const overdueGrid = gridOf([
      commitment({ Stream: 1, Date: TODAY, DueDate: TODAY - 3, Amount: 300 }),
      commitment({ Stream: 2, Date: TODAY, DueDate: TODAY - 1, Amount: -120 }),
      commitment({ Stream: 3, Date: TODAY + 1, Amount: -50 }), // not overdue
    ], 1000)
    expect(overdueByRow(overdueGrid)).toEqual([
      { streamID: 1, amount: 300 },
      { streamID: 2, amount: 120 },
    ])
  })
})
