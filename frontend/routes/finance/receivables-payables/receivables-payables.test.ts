import { describe, expect, it } from 'vitest'
import { LANE_COMPANY, LANE_TOTAL } from '#routes/finance/cash-flow/cash-flow.ts'
import type { ICashFlowCommitment } from '#services/finance/cash-flow.svelte.ts'
import type { IOpenAsset, IOpenExpense, IOpenPurchaseOrder, IOpenSale } from '#services/finance/receivables-payables.svelte.ts'
import {
  CARD_COMMITMENT, CARD_SALE, CARD_SALES_GROUPED, CARD_SUPPLIER, CARD_SUPPLIERS_FOLDED, COMMITMENT_GROUP_PAYROLL, COMMITMENT_GROUP_TAXES,
  counterpartyLabelOf, counterpartyOptionsOf, dayCardsOf, dayNetsOf, daysOverdueOf, LINE_SOURCE_ASSET, LINE_SOURCE_EXPENSE,
  LINE_SOURCE_PURCHASE_ORDER, LINE_STATE_NO_DUE_DATE, LINE_STATE_OVERDUE, LINE_STATE_UPCOMING, LINE_TYPE_NAMES, lineStateOf, lineTypeOf,
  linesOfLane, openLinesOf, overdueTotalsOf, RECEIVABLES_GROUP_MIN, reportLinesOf, SUPPLIER_CARDS_MAX, taxScanFirstDay,
  type IOpenLine, type IOpenLinesInput, type IReportFilters,
} from './receivables-payables.ts'

// UnixDay 20026 is Wednesday 2024-10-30.
const TODAY = 20026
const USD = 2

const sale = (overrides: Partial<IOpenSale>): IOpenSale => ({
  ID: 1, Date: TODAY - 10, ClientID: 50, SiteID: 1, DebtAmount: 10000, PaymentDueDate: TODAY + 5, CurrencyType: 1, ss: 1, upd: 1, ...overrides,
})
const purchaseOrder = (overrides: Partial<IOpenPurchaseOrder>): IOpenPurchaseOrder => ({
  ID: 1, Date: TODAY - 10, ProviderID: 70, SiteID: 1, DebtAmount: 20000, PaymentDate: TODAY + 5, DocIssueDate: TODAY - 9,
  DocSeries: 'F001', DocNumber: 33, CurrencyType: 1, ss: 2, upd: 1, ...overrides,
})
const expense = (overrides: Partial<IOpenExpense>): IOpenExpense => ({
  ID: 1, Name: 'Luz', Date: TODAY - 3, DueDate: TODAY + 5, SupplierID: 71, SiteID: 0, ExpenseScheduledID: 0, Amount: 3000, PaidAmount: 1000,
  CurrencyType: 1, ss: 1, upd: 1, ...overrides,
})
const asset = (overrides: Partial<IOpenAsset>): IOpenAsset => ({
  ID: 1, Name: 'Horno', AcquisitionDate: TODAY - 40, DueDate: 0, SupplierID: 72, SiteID: 1, PurchaseAmount: 90000, PaidAmount: 30000,
  CurrencyType: 1, ss: 1, upd: 1, ...overrides,
})
const commitment = (overrides: Partial<ICashFlowCommitment>): ICashFlowCommitment => ({
  Stream: 6, Layer: 2, SiteID: 0, SourceID: 2410, Label: 'Planilla 2410 · neto', Date: TODAY + 1, DueDate: TODAY + 1, Amount: -500000,
  CurrencyType: 1, ...overrides,
})
const linesInput = (overrides: Partial<IOpenLinesInput>): IOpenLinesInput => ({
  today: TODAY, sales: [], purchaseOrders: [], expenses: [], assets: [], commitments: [], ...overrides,
})
// The fixtures' clients are IDs 100 and up, their suppliers below.
const counterpartyName = (counterpartyID: number) => counterpartyID >= 100 ? `Cliente ${counterpartyID}` : counterpartyID ? `Prov ${counterpartyID}` : ''
const cardsOf = (lines: IOpenLine[]) => dayCardsOf({ lines, usdSellRate: 3800, counterpartyName })

describe('openLinesOf', () => {
  it('dates each document on its due date, with its open amount', () => {
    const lines = openLinesOf(linesInput({ sales: [sale({})], purchaseOrders: [purchaseOrder({})], expenses: [expense({})] }))
    expect(lines.map((line) => [line.direction, line.date, line.amount, line.label])).toEqual([
      [1, TODAY + 5, 10000, 'Venta 1'], [-1, TODAY + 5, 20000, 'OC F001-33'], [-1, TODAY + 5, 2000, 'Luz'],
    ])
    expect(lines.every((line) => line.hasDueDate && !line.isOverdue)).toBe(true)
  })

  it('puts a document without a due date on its issue date and flags it', () => {
    const [line] = openLinesOf(linesInput({ assets: [asset({})] }))
    expect(line).toMatchObject({ source: LINE_SOURCE_ASSET, date: TODAY - 40, hasDueDate: false, isOverdue: true, amount: 60000 })
  })

  it('keeps an overdue document on its own due date', () => {
    const [line] = openLinesOf(linesInput({ sales: [sale({ PaymentDueDate: TODAY - 30 })] }))
    expect(line).toMatchObject({ date: TODAY - 30, isOverdue: true })
  })

  it('names a purchase order without a comprobante by its ID, on its order date', () => {
    const [line] = openLinesOf(linesInput({ purchaseOrders: [purchaseOrder({ ID: 9, DocNumber: 0, DocIssueDate: 0, PaymentDate: 0 })] }))
    expect(line).toMatchObject({ label: 'OC 9', date: TODAY - 10, hasDueDate: false })
  })

  it('keeps a commitment on its due date, though the cash flow moved it to today', () => {
    const [line] = openLinesOf(linesInput({ commitments: [commitment({ Stream: 10, Date: TODAY, DueDate: TODAY - 12, Amount: -800 })] }))
    expect(line).toMatchObject({ direction: -1, commitmentGroup: COMMITMENT_GROUP_TAXES, date: TODAY - 12, isOverdue: true, amount: 800 })
  })

  it('leaves out what owes nothing and the streams the calendar does not show', () => {
    const lines = openLinesOf(linesInput({
      sales: [sale({ DebtAmount: 0 })], expenses: [expense({ PaidAmount: 3000 })], commitments: [commitment({ Stream: 14 })],
    }))
    expect(lines).toEqual([])
  })
})

describe('linesOfLane', () => {
  const lines = openLinesOf(linesInput({ sales: [sale({ SiteID: 1 }), sale({ ID: 2, SiteID: 2 })], commitments: [commitment({})] }))

  it('keeps every line for the whole company', () => expect(linesOfLane(lines, LANE_TOTAL)).toHaveLength(3))
  it('keeps one site', () => expect(linesOfLane(lines, 2).map((line) => line.sourceID)).toEqual([2]))
  it('drops the company-lane commitments from a site and keeps them in the company lane', () => {
    expect(linesOfLane(lines, 1).some((line) => line.commitmentGroup)).toBe(false)
    expect(linesOfLane(lines, LANE_COMPANY).map((line) => line.commitmentGroup)).toEqual([COMMITMENT_GROUP_PAYROLL])
  })
})

describe('dayCardsOf', () => {
  const salesOfDay = (count: number) => Array.from({ length: count }, (_, index) => sale({ ID: index + 1, ClientID: 100 + index }))

  it('shows each sale of a quiet day with its client', () => {
    const cards = cardsOf(openLinesOf(linesInput({ sales: salesOfDay(RECEIVABLES_GROUP_MIN - 1) })))
    expect(cards.map((card) => [card.cardKind, card.title])).toEqual([
      [CARD_SALE, 'Cliente 100'], [CARD_SALE, 'Cliente 101'], [CARD_SALE, 'Cliente 102'],
    ])
  })

  it('collapses a busy day of sales into one card', () => {
    const cards = cardsOf(openLinesOf(linesInput({ sales: salesOfDay(RECEIVABLES_GROUP_MIN) })))
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ cardKind: CARD_SALES_GROUPED, color: 'green', title: '4 sales to collect|4 ventas por cobrar' })
    expect(cards[0].totals.get(1)).toBe(40000)
  })

  it('groups the payables of a supplier into one card, whatever the document', () => {
    const cards = cardsOf(openLinesOf(linesInput({
      purchaseOrders: [purchaseOrder({ ProviderID: 70 })], expenses: [expense({ SupplierID: 70 })],
    })))
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ cardKind: CARD_SUPPLIER, title: 'Prov 70', color: 'amber' })
    expect(cards[0].lines.map((line) => line.source)).toEqual([LINE_SOURCE_PURCHASE_ORDER, LINE_SOURCE_EXPENSE])
  })

  it('folds the smallest suppliers beyond the limit into one card', () => {
    const orders = Array.from({ length: SUPPLIER_CARDS_MAX + 2 }, (_, index) =>
      purchaseOrder({ ID: index + 1, ProviderID: 70 + index, DebtAmount: (index + 1) * 1000 }))
    const cards = cardsOf(openLinesOf(linesInput({ purchaseOrders: orders })))
    expect(cards.map((card) => card.cardKind)).toEqual([...Array(SUPPLIER_CARDS_MAX).fill(CARD_SUPPLIER), CARD_SUPPLIERS_FOLDED])
    expect(cards[0].title).toBe('Prov 76')
    expect(cards.at(-1)).toMatchObject({ foldedCount: 2, title: '+2 suppliers|+2 proveedores' })
    expect(cards.at(-1)!.totals.get(1)).toBe(3000)
  })

  it('keeps soles and dollars apart, ordering suppliers by their PEN value', () => {
    const cards = cardsOf(openLinesOf(linesInput({
      purchaseOrders: [purchaseOrder({ ProviderID: 70, DebtAmount: 20000 }), purchaseOrder({ ID: 2, ProviderID: 71, DebtAmount: 10000, CurrencyType: USD })],
    })))
    expect(cards.map((card) => card.title)).toEqual(['Prov 71', 'Prov 70'])
    expect([...cards[0].totals]).toEqual([[USD, 10000]])
    expect(cards[0].totalPEN).toBe(38000)
  })

  it('shows one card per commitment group, and paints a card red when a line is overdue', () => {
    const cards = cardsOf(openLinesOf(linesInput({
      commitments: [commitment({}), commitment({ Stream: 8, Label: 'Planilla 2410 · 417' }),
        commitment({ Stream: 10, Label: 'IGV 2409', DueDate: TODAY + 1, Amount: -900 })],
      expenses: [expense({ SupplierID: 0, DueDate: TODAY + 1 })],
    })))
    expect(cards.map((card) => [card.cardKind, card.title])).toEqual([
      [CARD_SUPPLIER, 'No supplier|Sin proveedor'], [CARD_COMMITMENT, 'Payroll|Planilla'], [CARD_COMMITMENT, 'Taxes|Impuestos'],
    ])
    const overdueCards = cardsOf(openLinesOf(linesInput({ sales: [sale({ PaymentDueDate: TODAY - 1 })] })))
    expect(overdueCards[0].color).toBe('red')
  })

  it('nets each day: collections less payments, in PEN', () => {
    const cards = cardsOf(openLinesOf(linesInput({ sales: [sale({})], purchaseOrders: [purchaseOrder({ DebtAmount: 4000 })] })))
    expect(dayNetsOf(cards).get(TODAY + 5)).toBe(6000)
  })
})

describe('overdueTotalsOf', () => {
  it('sums the overdue lines per direction and currency', () => {
    const totals = overdueTotalsOf(openLinesOf(linesInput({
      sales: [sale({ PaymentDueDate: TODAY - 2 }), sale({ ID: 2, PaymentDueDate: TODAY + 2 })],
      purchaseOrders: [purchaseOrder({ PaymentDate: TODAY - 1, CurrencyType: USD })],
    })))
    expect([...totals.receivable]).toEqual([[1, 10000]])
    expect([...totals.payable]).toEqual([[USD, 20000]])
  })
})

describe('report', () => {
  const lines = openLinesOf(linesInput({
    sales: [sale({ ID: 1, ClientID: 100, PaymentDueDate: TODAY - 3 }), sale({ ID: 2, ClientID: 0, PaymentDueDate: TODAY + 10 })],
    purchaseOrders: [purchaseOrder({ ProviderID: 70, CurrencyType: USD })],
    assets: [asset({ SupplierID: 72 })],
    commitments: [commitment({})],
  }))
  const counterpartyLabel = (line: IOpenLine) => counterpartyLabelOf(line, counterpartyName)
  const filtered = (filters: Partial<IReportFilters>) =>
    reportLinesOf(lines, { searchText: '', ...filters } as IReportFilters, counterpartyLabel).map((line) => line.label)

  it('types a commitment by its group and a document by its source', () => {
    expect(lines.map((line) => LINE_TYPE_NAMES[lineTypeOf(line)])).toEqual([
      'Sale|Venta', 'Sale|Venta', 'Purchase order|Orden de compra', 'Asset|Activo', 'Payroll|Planilla',
    ])
  })

  it('states a document without a due date as such, though its issue date is past', () => {
    expect(lines.map((line) => [lineStateOf(line), daysOverdueOf(line, TODAY)])).toEqual([
      [LINE_STATE_OVERDUE, 3], [LINE_STATE_UPCOMING, 0], [LINE_STATE_UPCOMING, 0], [LINE_STATE_NO_DUE_DATE, 0], [LINE_STATE_UPCOMING, 0],
    ])
  })

  it('labels the counterparty, a document without one, and leaves a commitment blank', () => {
    expect(lines.map(counterpartyLabel)).toEqual(['Cliente 100', 'No client|Sin cliente', 'Prov 70', 'Prov 72', ''])
  })

  it('filters by due date, direction, type, state, currency, counterparty and text', () => {
    expect(filtered({ dueFrom: TODAY, dueTo: TODAY + 5 })).toEqual(['OC F001-33', 'Planilla 2410 · neto'])
    expect(filtered({ direction: 1 })).toEqual(['Venta 1', 'Venta 2'])
    expect(filtered({ lineType: lineTypeOf(lines[4]) })).toEqual(['Planilla 2410 · neto'])
    expect(filtered({ lineState: LINE_STATE_NO_DUE_DATE })).toEqual(['Horno'])
    expect(filtered({ currencyType: USD })).toEqual(['OC F001-33'])
    expect(filtered({ counterpartyID: 72 })).toEqual(['Horno'])
    expect(filtered({ searchText: ' cliente 100 ' })).toEqual(['Venta 1'])
  })

  it('offers the clients and suppliers the lines name, by name', () => {
    expect(counterpartyOptionsOf(lines, counterpartyName)).toEqual([
      { ID: 100, Name: 'Cliente 100' }, { ID: 70, Name: 'Prov 70' }, { ID: 72, Name: 'Prov 72' },
    ])
  })
})

describe('taxScanFirstDay', () => {
  it('starts on the first day of the third closed period', () => {
    // 2024-10-30 → July 2024 (UnixDay 19905).
    expect(taxScanFirstDay(TODAY)).toBe(19905)
  })
})
