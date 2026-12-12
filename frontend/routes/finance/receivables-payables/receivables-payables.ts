import type { CalendarActivity, CalendarColor } from '#components/calendar/calendar.ts'
import { isInLane, toPEN } from '#routes/finance/cash-flow/cash-flow.ts'
import { buildCommitments, CLOSED_TAX_PERIODS, type ICommitmentsInput } from '#routes/finance/cash-flow/cash-flow-commitments.ts'
import {
  closedPeriodTaxes, closedTaxCommitments, splitTaxPeriods, taxPeriodBases, type ICashDocumentRow,
} from '#routes/finance/cash-flow/cash-flow-documents.ts'
import { periodFirstDay, periodOfDay, previousPeriod } from '#routes/hr/payroll/payroll.ts'
import type { ICashFlowCommitment } from '#services/finance/cash-flow.svelte.ts'
import type { IOpenAsset, IOpenExpense, IOpenPurchaseOrder, IOpenSale } from '#services/finance/receivables-payables.svelte.ts'

// The receivables & payables calendar (plan/RECEIVABLES_PAYABLES_CALENDAR_PLAN.md §5): every open
// document and every dated commitment becomes one line on the day it falls due, then each day's lines
// are grouped into cards so a busy day stays readable. Pure: no Svelte, no fetch.

export const LINE_SOURCE_SALE = 1
export const LINE_SOURCE_PURCHASE_ORDER = 2
export const LINE_SOURCE_EXPENSE = 3
export const LINE_SOURCE_ASSET = 4
export const LINE_SOURCE_COMMITMENT = 5

/** A day with this many open sales or more shows them as one card. */
export const RECEIVABLES_GROUP_MIN = 4
/** A day shows at most this many supplier cards; the smallest of the rest fold into one. */
export const SUPPLIER_CARDS_MAX = 5

// The commitments of the cash flow, by what they pay: one card per group and day.
export const COMMITMENT_GROUP_RECURRING_BILLS = 1
export const COMMITMENT_GROUP_PAYROLL = 2
export const COMMITMENT_GROUP_LOANS = 3
export const COMMITMENT_GROUP_TAXES = 4
// Cash flow streams (cash-flow-commitments.ts, closedTaxCommitments): 5 recurring bills, 6 net pay,
// 8 contributions and CTS, 9 loan installments, 10 IGV, 11 renta, 12 Nuevo RUS.
const COMMITMENT_GROUP_OF_STREAM: Record<number, number> = {
  5: COMMITMENT_GROUP_RECURRING_BILLS, 6: COMMITMENT_GROUP_PAYROLL, 8: COMMITMENT_GROUP_PAYROLL, 9: COMMITMENT_GROUP_LOANS,
  10: COMMITMENT_GROUP_TAXES, 11: COMMITMENT_GROUP_TAXES, 12: COMMITMENT_GROUP_TAXES,
}
export const COMMITMENT_GROUP_NAMES: Record<number, string> = {
  [COMMITMENT_GROUP_RECURRING_BILLS]: 'Recurring bills|Gastos programados', [COMMITMENT_GROUP_PAYROLL]: 'Payroll|Planilla',
  [COMMITMENT_GROUP_LOANS]: 'Loan installments|Cuotas de préstamos', [COMMITMENT_GROUP_TAXES]: 'Taxes|Impuestos',
}

/** The first day of the closed tax periods the cash flow checks: the cash-documents frame is read from it. */
export function taxScanFirstDay(today: number): number {
  let period = periodOfDay(today)
  for (let step = 0; step < CLOSED_TAX_PERIODS; step++) period = previousPeriod(period)
  return periodFirstDay(period)
}

export interface ICalendarCommitmentsInput extends Omit<ICommitmentsInput, 'manualMovements'> {
  /** The cash-documents rows of the closed tax periods (from taxScanFirstDay). */
  taxDocumentRows: ICashDocumentRow[]
  sellRateOfDay: (day: number) => number
}

/**
 * The cash flow's dated commitments up to endDay, with the computation the cash flow page runs:
 * recurring bills not yet materialized, loan installments and payroll (buildCommitments), then the
 * closed tax periods' dues from the cash-documents rows. The open period's taxes are a forecast, not
 * a known amount, so they stay out.
 */
export function calendarCommitmentsOf(input: ICalendarCommitmentsInput): ICashFlowCommitment[] {
  const built = buildCommitments({ ...input, manualMovements: [] })
  const { closed } = splitTaxPeriods(taxPeriodBases(input.taxDocumentRows, built.taxOutlook, input.sellRateOfDay), input.today)
  const { dues } = closedPeriodTaxes(closed, built.taxOutlook.Rules)
  return [...built.commitments, ...closedTaxCommitments(dues, input.today).commitments]
}

/** One open document or commitment, on the day it falls due. */
export interface IOpenLine {
  /** +1 receivable, −1 payable. */
  direction: 1 | -1
  /** LINE_SOURCE_*. */
  source: number
  sourceID: number
  /** ClientID, ProviderID or SupplierID; 0 for commitments and documents without one. */
  counterpartyID: number
  /** COMMITMENT_GROUP_* on a commitment, 0 on a document. */
  commitmentGroup: number
  label: string
  /** The issue date of a document; 0 on a commitment. */
  documentDate: number
  /** The due date, else the issue date. */
  date: number
  hasDueDate: boolean
  isOverdue: boolean
  /** Positive cents of currencyType. */
  amount: number
  currencyType: number
  /** 0 = the company lane. */
  siteID: number
}

export interface IOpenLinesInput {
  today: number
  sales: IOpenSale[]
  purchaseOrders: IOpenPurchaseOrder[]
  expenses: IOpenExpense[]
  assets: IOpenAsset[]
  /** The cash flow's dated commitments: loans, payroll, unmaterialized recurring bills, closed taxes. */
  commitments: ICashFlowCommitment[]
}

/** The line of a document: due on dueDate, else on its issue date (and flagged). */
const documentLine = (base: Omit<IOpenLine, 'date' | 'hasDueDate' | 'isOverdue' | 'commitmentGroup'>, dueDate: number, today: number): IOpenLine => {
  const date = dueDate > 0 ? dueDate : base.documentDate
  return { ...base, commitmentGroup: 0, date, hasDueDate: dueDate > 0, isOverdue: date < today }
}

/** openLinesOf turns every source into one line on its due date; a source that owes nothing is left out. */
export function openLinesOf(input: IOpenLinesInput): IOpenLine[] {
  const { today } = input
  const lines: IOpenLine[] = []
  for (const sale of input.sales) {
    lines.push(documentLine({ direction: 1, source: LINE_SOURCE_SALE, sourceID: sale.ID, counterpartyID: sale.ClientID,
      label: `Venta ${sale.ID}`, documentDate: sale.Date, amount: sale.DebtAmount, currencyType: sale.CurrencyType, siteID: sale.SiteID },
    sale.PaymentDueDate, today))
  }
  for (const order of input.purchaseOrders) {
    const documentName = order.DocNumber ? `${order.DocSeries}-${order.DocNumber}` : String(order.ID)
    lines.push(documentLine({ direction: -1, source: LINE_SOURCE_PURCHASE_ORDER, sourceID: order.ID, counterpartyID: order.ProviderID,
      label: `OC ${documentName}`, documentDate: order.DocIssueDate || order.Date, amount: order.DebtAmount,
      currencyType: order.CurrencyType, siteID: order.SiteID }, order.PaymentDate, today))
  }
  for (const expense of input.expenses) {
    lines.push(documentLine({ direction: -1, source: LINE_SOURCE_EXPENSE, sourceID: expense.ID, counterpartyID: expense.SupplierID,
      label: expense.Name, documentDate: expense.Date, amount: expense.Amount - expense.PaidAmount,
      currencyType: expense.CurrencyType, siteID: expense.SiteID }, expense.DueDate, today))
  }
  for (const asset of input.assets) {
    lines.push(documentLine({ direction: -1, source: LINE_SOURCE_ASSET, sourceID: asset.ID, counterpartyID: asset.SupplierID,
      label: asset.Name, documentDate: asset.AcquisitionDate, amount: asset.PurchaseAmount - asset.PaidAmount,
      currencyType: asset.CurrencyType, siteID: asset.SiteID }, asset.DueDate, today))
  }
  // The cash flow dates an overdue commitment today; this calendar keeps it on its own due date.
  for (const commitment of input.commitments) {
    const commitmentGroup = COMMITMENT_GROUP_OF_STREAM[commitment.Stream]
    if (!commitmentGroup) continue
    const date = commitment.DueDate || commitment.Date
    lines.push({ direction: commitment.Amount > 0 ? 1 : -1, source: LINE_SOURCE_COMMITMENT, sourceID: commitment.SourceID,
      counterpartyID: 0, commitmentGroup, label: commitment.Label, documentDate: 0, date, hasDueDate: true, isOverdue: date < today,
      amount: Math.abs(commitment.Amount), currencyType: commitment.CurrencyType, siteID: commitment.SiteID })
  }
  return lines.filter((line) => line.amount > 0)
}

/** The lines of a cash flow lane: a site, the company lane, or LANE_TOTAL for every one. */
export const linesOfLane = (lines: IOpenLine[], lane: number) => lines.filter((line) => isInLane(line.siteID, lane))

export const CARD_SALE = 1
export const CARD_SALES_GROUPED = 2
export const CARD_SUPPLIER = 3
export const CARD_SUPPLIERS_FOLDED = 4
export const CARD_COMMITMENT = 5

/** Cents per currency, S/ and US$ never summed. */
export type TCurrencyTotals = Map<number, number>

/** One card of a calendar day: what it groups and its totals. */
export interface IDayCard extends CalendarActivity {
  /** CARD_*. */
  cardKind: number
  direction: 1 | -1
  lines: IOpenLine[]
  totals: TCurrencyTotals
  /** PEN cents at the given sell rate: what orders the supplier cards and sums the day's net. */
  totalPEN: number
  /** Suppliers folded into a CARD_SUPPLIERS_FOLDED card. */
  foldedCount: number
  hasOverdue: boolean
  hasMissingDueDate: boolean
}

export const currencyTotalsOf = (lines: IOpenLine[]): TCurrencyTotals => {
  const totals: TCurrencyTotals = new Map()
  for (const line of lines) totals.set(line.currencyType, (totals.get(line.currencyType) || 0) + line.amount)
  return totals
}

const CARD_COLOR: Record<number, CalendarColor> = {
  [CARD_SALE]: 'green', [CARD_SALES_GROUPED]: 'green', [CARD_SUPPLIER]: 'amber', [CARD_SUPPLIERS_FOLDED]: 'amber', [CARD_COMMITMENT]: 'purple',
}

export interface IDayCardsInput {
  lines: IOpenLine[]
  usdSellRate: number
  /** The name of a client or supplier (one table, one ID space); '' when unknown. */
  counterpartyName: (counterpartyID: number) => string
}

/**
 * dayCardsOf groups each day's lines into cards (§5.2), in display order: the receivables (one card
 * per sale, or one for all when the day has RECEIVABLES_GROUP_MIN or more), the document payables one
 * card per supplier by amount (beyond SUPPLIER_CARDS_MAX the smallest fold into one card), then one
 * card per commitment group. A card with an overdue line is red.
 */
export function dayCardsOf(input: IDayCardsInput): IDayCard[] {
  const linesByDay = new Map<number, IOpenLine[]>()
  for (const line of input.lines) {
    const dayLines = linesByDay.get(line.date) || []
    dayLines.push(line)
    linesByDay.set(line.date, dayLines)
  }
  const makeCard = (date: number, cardKind: number, title: string, lines: IOpenLine[], foldedCount = 0): IDayCard => {
    const hasOverdue = lines.some((line) => line.isOverdue)
    return {
      date, title, cardKind, direction: lines[0].direction, lines, totals: currencyTotalsOf(lines),
      totalPEN: lines.reduce((total, line) => total + toPEN(line.amount, line.currencyType, input.usdSellRate), 0),
      foldedCount, hasOverdue, hasMissingDueDate: lines.some((line) => !line.hasDueDate),
      color: hasOverdue ? 'red' : CARD_COLOR[cardKind],
    }
  }

  const cards: IDayCard[] = []
  for (const [date, dayLines] of [...linesByDay].sort(([leftDay], [rightDay]) => leftDay - rightDay)) {
    const saleLines = dayLines.filter((line) => line.source === LINE_SOURCE_SALE)
    if (saleLines.length >= RECEIVABLES_GROUP_MIN) {
      cards.push(makeCard(date, CARD_SALES_GROUPED, `${saleLines.length} sales to collect|${saleLines.length} ventas por cobrar`, saleLines))
    } else {
      for (const line of saleLines) cards.push(makeCard(date, CARD_SALE, input.counterpartyName(line.counterpartyID) || line.label, [line]))
    }

    const linesBySupplier = new Map<number, IOpenLine[]>()
    for (const line of dayLines) {
      if (line.source === LINE_SOURCE_SALE || line.source === LINE_SOURCE_COMMITMENT) continue
      const supplierLines = linesBySupplier.get(line.counterpartyID) || []
      supplierLines.push(line)
      linesBySupplier.set(line.counterpartyID, supplierLines)
    }
    const supplierCards = [...linesBySupplier].map(([supplierID, supplierLines]) =>
      makeCard(date, CARD_SUPPLIER, input.counterpartyName(supplierID)
        || (supplierID ? `Supplier ${supplierID}|Proveedor ${supplierID}` : 'No supplier|Sin proveedor'), supplierLines))
      .sort((left, right) => right.totalPEN - left.totalPEN)
    cards.push(...supplierCards.slice(0, SUPPLIER_CARDS_MAX))
    const foldedCards = supplierCards.slice(SUPPLIER_CARDS_MAX)
    if (foldedCards.length) {
      cards.push(makeCard(date, CARD_SUPPLIERS_FOLDED, `+${foldedCards.length} suppliers|+${foldedCards.length} proveedores`,
        foldedCards.flatMap((card) => card.lines), foldedCards.length))
    }

    const linesByGroup = new Map<number, IOpenLine[]>()
    for (const line of dayLines) {
      if (line.source !== LINE_SOURCE_COMMITMENT) continue
      linesByGroup.set(line.commitmentGroup, [...(linesByGroup.get(line.commitmentGroup) || []), line])
    }
    for (const [commitmentGroup, groupLines] of [...linesByGroup].sort(([left], [right]) => left - right)) {
      cards.push(makeCard(date, CARD_COMMITMENT, COMMITMENT_GROUP_NAMES[commitmentGroup], groupLines))
    }
  }
  return cards
}

/** Each day's net in PEN cents: what is collected less what is paid. */
export function dayNetsOf(cards: IDayCard[]): Map<number, number> {
  const netByDay = new Map<number, number>()
  for (const card of cards) netByDay.set(card.date, (netByDay.get(card.date) || 0) + card.direction * card.totalPEN)
  return netByDay
}

// The report tab: the same lines as a filterable table, one row per line.

/** A line's type as the report shows and filters it: its document source, or its commitment group. */
export const LINE_TYPE_SALE = LINE_SOURCE_SALE
export const LINE_TYPE_PURCHASE_ORDER = LINE_SOURCE_PURCHASE_ORDER
export const LINE_TYPE_EXPENSE = LINE_SOURCE_EXPENSE
export const LINE_TYPE_ASSET = LINE_SOURCE_ASSET
const LINE_TYPE_COMMITMENT_OFFSET = 10
export const lineTypeOf = (line: IOpenLine) => line.commitmentGroup ? LINE_TYPE_COMMITMENT_OFFSET + line.commitmentGroup : line.source
export const LINE_TYPE_NAMES: Record<number, string> = {
  [LINE_TYPE_SALE]: 'Sale|Venta', [LINE_TYPE_PURCHASE_ORDER]: 'Purchase order|Orden de compra',
  [LINE_TYPE_EXPENSE]: 'Expense|Gasto', [LINE_TYPE_ASSET]: 'Asset|Activo',
  [LINE_TYPE_COMMITMENT_OFFSET + COMMITMENT_GROUP_RECURRING_BILLS]: COMMITMENT_GROUP_NAMES[COMMITMENT_GROUP_RECURRING_BILLS],
  [LINE_TYPE_COMMITMENT_OFFSET + COMMITMENT_GROUP_PAYROLL]: COMMITMENT_GROUP_NAMES[COMMITMENT_GROUP_PAYROLL],
  [LINE_TYPE_COMMITMENT_OFFSET + COMMITMENT_GROUP_LOANS]: COMMITMENT_GROUP_NAMES[COMMITMENT_GROUP_LOANS],
  [LINE_TYPE_COMMITMENT_OFFSET + COMMITMENT_GROUP_TAXES]: COMMITMENT_GROUP_NAMES[COMMITMENT_GROUP_TAXES],
}

export const LINE_STATE_OVERDUE = 1
export const LINE_STATE_UPCOMING = 2
export const LINE_STATE_NO_DUE_DATE = 3
export const LINE_STATE_NAMES: Record<number, string> = {
  [LINE_STATE_OVERDUE]: 'Overdue|Vencido', [LINE_STATE_UPCOMING]: 'Upcoming|Por vencer', [LINE_STATE_NO_DUE_DATE]: 'No due date|Sin vencimiento',
}
/** A document without a due date counts as such whatever its issue date: there is no date it is overdue from. */
export const lineStateOf = (line: IOpenLine) =>
  !line.hasDueDate ? LINE_STATE_NO_DUE_DATE : line.isOverdue ? LINE_STATE_OVERDUE : LINE_STATE_UPCOMING
/** Days past the due date; 0 when the line is not overdue. */
export const daysOverdueOf = (line: IOpenLine, today: number) => lineStateOf(line) === LINE_STATE_OVERDUE ? today - line.date : 0

/**
 * Whom a line is owed by or to: the client or supplier name, "No client" / "No supplier" for a
 * document without one, '' for a commitment (payroll, loans, taxes are owed to no counterparty here).
 */
export function counterpartyLabelOf(line: IOpenLine, counterpartyName: (counterpartyID: number) => string): string {
  if (line.source === LINE_SOURCE_COMMITMENT) return ''
  if (!line.counterpartyID) return line.direction > 0 ? 'No client|Sin cliente' : 'No supplier|Sin proveedor'
  return counterpartyName(line.counterpartyID) || `#${line.counterpartyID}`
}

/** How far ahead the report projects the commitments when "due until" is empty. Payroll, loans and
 * recurring bills project forward without end, so they need a horizon; documents are finite and all
 * come, whatever their due date. */
export const REPORT_DAYS_AHEAD = 30

/** The report's filters; 0 or '' leaves a filter open. */
export interface IReportFilters {
  /** Due-date range in UnixDay (the issue date for a line without a due date). */
  dueFrom: number
  dueTo: number
  /** +1 receivables, −1 payables. */
  direction: number
  /** LINE_TYPE_* or a commitment type (lineTypeOf). */
  lineType: number
  /** LINE_STATE_*. */
  lineState: number
  currencyType: number
  counterpartyID: number
  searchText: string
}

/** The order of every lines table and of the Excel file: by due date, then the largest amount first. */
export const byDueDateThenAmount = (left: IOpenLine, right: IOpenLine) => left.date - right.date || right.amount - left.amount

/** reportLinesOf keeps the lines every filter accepts; the text search reads the concept and the counterparty. */
export function reportLinesOf(lines: IOpenLine[], filters: IReportFilters, counterpartyLabel: (line: IOpenLine) => string): IOpenLine[] {
  const searchText = filters.searchText.trim().toLowerCase()
  return lines.filter((line) =>
    (!filters.dueFrom || line.date >= filters.dueFrom) && (!filters.dueTo || line.date <= filters.dueTo)
    && (!filters.direction || line.direction === filters.direction)
    && (!filters.lineType || lineTypeOf(line) === filters.lineType)
    && (!filters.lineState || lineStateOf(line) === filters.lineState)
    && (!filters.currencyType || line.currencyType === filters.currencyType)
    && (!filters.counterpartyID || line.counterpartyID === filters.counterpartyID)
    && (!searchText || `${line.label} ${counterpartyLabel(line)}`.toLowerCase().includes(searchText)),
  )
}

/** The clients and suppliers the lines are owed by or to, by name: the options of the report's counterparty filter. */
export function counterpartyOptionsOf(lines: IOpenLine[], counterpartyName: (counterpartyID: number) => string): { ID: number, Name: string }[] {
  const counterpartyIDs = new Set(lines.filter((line) => line.counterpartyID && line.source !== LINE_SOURCE_COMMITMENT).map((line) => line.counterpartyID))
  return [...counterpartyIDs].map((ID) => ({ ID, Name: counterpartyName(ID) || `#${ID}` }))
    .sort((left, right) => left.Name.localeCompare(right.Name))
}

/** What is overdue, per direction and currency. */
export function overdueTotalsOf(lines: IOpenLine[]): { receivable: TCurrencyTotals, payable: TCurrencyTotals } {
  const overdueLines = lines.filter((line) => line.isOverdue)
  return {
    receivable: currencyTotalsOf(overdueLines.filter((line) => line.direction === 1)),
    payable: currencyTotalsOf(overdueLines.filter((line) => line.direction === -1)),
  }
}
