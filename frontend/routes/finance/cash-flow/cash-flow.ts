import { periodOfDay } from '#routes/hr/payroll/payroll.ts'
import type { ICashFlowCommitment, ICashFlowEntry } from '#services/finance/cash-flow.svelte.ts'

// Pure logic of the cash flow forecast (plan/CASH_FLOW_FORECAST_PLAN.md §2, §13): it lays the
// dated commitments (the backend's, and the browser's Forecast layer) and the planned entries on a
// day grid for one lane (a site, the company lane or the total), and rolls the balance from today's
// cash. No Svelte, no fetch.

/** What the page fetches and forecasts: a year, the longest period it shows. */
export const CASH_FLOW_YEAR_DAYS = 365

export type CashFlowColumnUnit = 'day' | 'week' | 'month'
/** The periods the page offers: how far it looks (days from today) and what each column holds. */
export const CASH_FLOW_PERIODS: { id: number, name: string, unit: CashFlowColumnUnit, days: number }[] = [
  { id: 1, name: 'Daily 30 days|Diario 30 días', unit: 'day', days: 30 },
  { id: 2, name: 'Daily 60 days|Diario 60 días', unit: 'day', days: 60 },
  { id: 3, name: 'Daily 90 days|Diario 90 días', unit: 'day', days: 90 },
  { id: 4, name: 'Weekly 13 weeks|Semanal 13 semanas', unit: 'week', days: 13 * 7 },
  { id: 5, name: 'Weekly 26 weeks|Semanal 26 semanas', unit: 'week', days: 26 * 7 },
  { id: 6, name: 'Weekly 52 weeks|Semanal 52 semanas', unit: 'week', days: 52 * 7 },
  { id: 7, name: 'Monthly 12 months|Mensual 12 meses', unit: 'month', days: CASH_FLOW_YEAR_DAYS },
]
export const CASH_FLOW_DEFAULT_PERIOD_ID = 2
export const CURRENCY_USD = 2

// Layers: how certain a flow is. Known and Scheduled come from the backend and the cash-documents
// frame; the browser forecasts the rest; Planned is the user's entries.
export const CASH_FLOW_LAYER_KNOWN = 1
export const CASH_FLOW_LAYER_SCHEDULED = 2
export const CASH_FLOW_LAYER_FORECAST = 3
export const CASH_FLOW_LAYER_PLANNED = 4
export const CASH_FLOW_LAYER_NAMES: Record<number, string> = {
  [CASH_FLOW_LAYER_KNOWN]: 'Known|Conocido', [CASH_FLOW_LAYER_SCHEDULED]: 'Scheduled|Programado',
  [CASH_FLOW_LAYER_FORECAST]: 'Forecast|Pronóstico', [CASH_FLOW_LAYER_PLANNED]: 'Planned|Planificado',
}

// The streams built in the browser (backend CashFlowStream* reserves their ids). The Known payables
// come from the cash-documents frame by what they buy (plan/PURCHASE_PURPOSE_FORECAST_PLAN.md); the
// Forecast streams from the engine and the sales forecast.
export const CASH_FLOW_STREAM_RECEIVABLE = 1
export const CASH_FLOW_STREAM_MERCHANDISE_PAYABLE = 2
export const CASH_FLOW_STREAM_OTHER_PAYABLE = 3
export const CASH_FLOW_STREAM_ASSET_PAYABLE = 4
export const CASH_FLOW_STREAM_SUPPLIES_PAYABLE = 16
export const CASH_FLOW_STREAM_FORECAST_COLLECTIONS = 13
export const CASH_FLOW_STREAM_FORECAST_OTHER = 14
export const CASH_FLOW_STREAM_FORECAST_TAXES = 15
export const CASH_FLOW_STREAM_FORECAST_MERCHANDISE = 17
export const CASH_FLOW_STREAM_FORECAST_SUPPLIES = 18
export const CASH_FLOW_STREAM_FORECAST_ASSETS = 19

/** The lane of the whole company: every site plus the company lane. */
export const LANE_TOTAL = -1
/** Flows that belong to no site: taxes, payroll, loans, unassigned registers. */
export const LANE_COMPANY = 0
/**
 * The Banco de la Nación detracciones account: the detracciones still to deposit come in, and its
 * balance pays the taxes first. Out of the available cash, so the company's total leaves it out.
 */
export const LANE_DETRACTIONS = -2
export const CASH_BANK_TYPE_DETRACTIONS = 3
// The tax streams the detracciones account pays: IGV, renta, Nuevo RUS and the forecast taxes.
const TAX_STREAMS = [10, 11, 12, CASH_FLOW_STREAM_FORECAST_TAXES]

/** The row of the planned entries, after the backend's streams. */
export const PLANNED_STREAM_ID = 100

// Streams, mirroring backend CashFlowStream* (1–4, 10–12 and 16 are built from the cash-documents
// frame). Their order is the table's row order: income first, then each kind of outflow. The description is
// the row name's tooltip: plain words for a store manager, not an accountant.
export const CASH_FLOW_STREAMS: { id: number, name: string, description: string }[] = [
  { id: CASH_FLOW_STREAM_RECEIVABLE, name: 'Sales: pending collections|Ventas: Cobranzas pendientes',
    description: 'Credit sales already made that your customers have not paid yet, on their due date.|Ventas al crédito ya hechas que tus clientes aún no te pagan, en su fecha de vencimiento.' },
  { id: CASH_FLOW_STREAM_FORECAST_COLLECTIONS, name: 'Sales: forecast|Ventas: Pronosticadas',
    description: 'What you are expected to sell from tomorrow on (cash and credit), from each site\'s sales history, on the day it is usually collected.|Lo que se estima que venderás desde mañana (contado y crédito), según el historial de ventas de cada sede, en el día en que se suele cobrar.' },
  { id: CASH_FLOW_STREAM_MERCHANDISE_PAYABLE, name: 'Merchandise: to pay|Mercadería: por pagar',
    description: 'Products bought to resell and not paid yet (purchase orders and expenses), on their payment date.|Productos comprados para vender que aún no pagas (órdenes de compra y gastos), en su fecha de pago.' },
  { id: CASH_FLOW_STREAM_FORECAST_MERCHANDISE, name: 'Merchandise: forecast|Mercadería: pronosticada',
    description: 'What you are expected to buy to restock what you will sell: forecast sales × their cost (what was sold in the last 12 months at today\'s average cost, IGV included), on the day it is usually paid.|Lo que se estima comprar para reponer lo que venderás: ventas pronosticadas × su costo (lo vendido en los últimos 12 meses al costo promedio de hoy, con IGV), en el día en que se suele pagar.' },
  { id: CASH_FLOW_STREAM_SUPPLIES_PAYABLE, name: 'Supplies: to pay|Insumos: por pagar',
    description: 'Materials to produce bought and not paid yet (raw materials, auxiliary materials, packaging), on their payment date.|Materiales para producir comprados que aún no pagas (materias primas, materiales auxiliares, envases), en su fecha de pago.' },
  { id: CASH_FLOW_STREAM_FORECAST_SUPPLIES, name: 'Supplies: forecast|Insumos: pronosticados',
    description: 'Materials you are expected to buy to produce what you will sell: forecast sales × their cost, in the share of the purchases that were supplies (last 12 months).|Materiales que se estima comprar para producir lo que venderás: ventas pronosticadas × su costo, en la parte de las compras que fueron insumos (últimos 12 meses).' },
  { id: CASH_FLOW_STREAM_OTHER_PAYABLE, name: 'Other expenses: to pay|Otros gastos: por pagar',
    description: 'Bills and expenses registered and not paid yet that are neither merchandise nor supplies: services, office, cleaning.|Facturas y gastos registrados que aún no pagas y no son mercadería ni insumos: servicios, oficina, limpieza.' },
  { id: CASH_FLOW_STREAM_FORECAST_OTHER, name: 'Other expenses: forecast|Otros gastos: pronosticados',
    description: 'Other expenses not registered yet, estimated from their own history.|Otros gastos que aún no se registran, estimados con su propio historial.' },
  { id: CASH_FLOW_STREAM_ASSET_PAYABLE, name: 'Assets: to pay|Activos: por pagar',
    description: 'Equipment, furniture or vehicles bought and not paid yet.|Equipos, muebles o vehículos comprados que aún no pagas.' },
  { id: CASH_FLOW_STREAM_FORECAST_ASSETS, name: 'Assets: forecast|Activos: pronosticados',
    description: 'Equipment purchases not registered yet, estimated from their own history.|Compras de equipos que aún no se registran, estimadas con su propio historial.' },
  { id: 5, name: 'Recurring bills|Gastos programados',
    description: 'Fixed bills that repeat every period (rent, utilities, subscriptions), on their payment day.|Gastos fijos que se repiten cada periodo (alquiler, luz, agua, suscripciones), en su día de pago.' },
  { id: 6, name: 'Payroll net pay|Planilla neto',
    description: 'What the workers receive on payday.|Lo que reciben los trabajadores el día de pago.' },
  { id: 8, name: 'Payroll contributions and CTS|Aportes de planilla y CTS',
    description: 'EsSalud, ONP or AFP, 5th category tax and judicial withholdings paid for the workers, plus their CTS deposits in May and November.|EsSalud, ONP o AFP, renta de 5ta y retenciones judiciales que se pagan por los trabajadores, más sus depósitos de CTS en mayo y noviembre.' },
  { id: 10, name: 'IGV|IGV',
    description: 'IGV of months already closed, to pay SUNAT.|IGV de meses ya cerrados, a pagar a SUNAT.' },
  { id: 11, name: 'Income tax prepayment|Pago a cuenta renta',
    description: 'Monthly income tax prepayment of months already closed.|Pago a cuenta mensual del impuesto a la renta de meses ya cerrados.' },
  { id: 12, name: 'Nuevo RUS|Nuevo RUS',
    description: 'Monthly Nuevo RUS quota.|Cuota mensual del Nuevo RUS.' },
  { id: CASH_FLOW_STREAM_FORECAST_TAXES, name: 'Forecast taxes|Impuestos pronosticados',
    description: 'Taxes of the current and coming months, estimated from the forecast.|Impuestos del mes en curso y los siguientes, estimados con el pronóstico.' },
  { id: 9, name: 'Loan installments|Cuotas de préstamos',
    description: 'Installments still owed on the company\'s loans.|Cuotas pendientes de los préstamos de la empresa.' },
  { id: PLANNED_STREAM_ID, name: 'Planned|Planificado',
    description: 'Movements you added in Planned Movements.|Movimientos que agregaste en Movimientos Planificados.' },
]

// Planned entry kinds, mirroring backend CashFlowEntry*, with the direction each one moves money.
export const CASH_FLOW_ENTRY_KINDS: { id: number, name: string, isInflow: boolean }[] = [
  { id: 1, name: 'Capital expenditure|Inversión (capex)', isInflow: false },
  { id: 2, name: 'Dividend|Dividendos', isInflow: false },
  { id: 3, name: 'Capital contribution|Aporte de capital', isInflow: true },
  { id: 4, name: 'Other income|Otro ingreso', isInflow: true },
  { id: 5, name: 'Other outflow|Otra salida', isInflow: false },
]

export interface ICashFlowCell {
  /** PEN cents. */
  amount: number
  /**
   * What the cell adds up, for the drill-down. kind and documentDate mark an item of the cash-documents
   * frame: it stands for documents the drill-down loads.
   */
  items: { label: string, date: number, dueDate: number, amountPEN: number, layer: number, kind?: number, purpose?: number, documentDate?: number }[]
}

export interface ICashFlowRow {
  streamID: number
  /** What was due before today and is still open: assumed paid (or collected) today. */
  overdue: ICashFlowCell
  /** One per grid day. */
  cells: ICashFlowCell[]
  /** The overdue plus every day. */
  total: number
}

export interface ICashFlowGrid {
  days: number[]
  /** In CASH_FLOW_STREAMS order. */
  rows: ICashFlowRow[]
  /** Today's cash of the lane, PEN cents. */
  opening: number
  /** The opening once the overdue is settled: where today's flows start from. */
  afterOverdue: number
  /** The balance at the end of each day. */
  closing: number[]
}

/**
 * A commitment is overdue when its own date (due date, else document date) is before today: the
 * producers date those today, so only that own date tells them apart from today's.
 */
export const isOverdueCommitment = (commitment: ICashFlowCommitment, today: number) =>
  (commitment.DueDate || commitment.DocumentDate || commitment.Date) < today

/**
 * A register (or any record with a site) belongs to the lane: its site, the company lane, or any but
 * the detracciones account's.
 */
export const isInLane = (siteID: number, lane: number) => lane === LANE_TOTAL ? siteID !== LANE_DETRACTIONS : siteID === lane

/** The cash banks by lane: the detracciones account is its own lane, whatever its site. */
export const cashBanksByLane = <T extends { Type: number, SiteID: number }>(cashBanks: T[]): T[] =>
  cashBanks.map((cashBank) => cashBank.Type === CASH_BANK_TYPE_DETRACTIONS ? { ...cashBank, SiteID: LANE_DETRACTIONS } : cashBank)

/**
 * payTaxesFromDetractions pays each tax outflow from the detracciones account first, in date order, as
 * far as its balance that day goes (today's balance plus the detracciones deposited since, less the
 * taxes it already paid): that part moves to the detracciones lane, the rest stays where it was.
 * Amounts in PEN cents; the commitments are in soles (taxes and detracciones always are).
 */
export function payTaxesFromDetractions(commitments: ICashFlowCommitment[], detractionsOpening: number): ICashFlowCommitment[] {
  const deposits = commitments.filter((commitment) => commitment.SiteID === LANE_DETRACTIONS && commitment.Amount > 0)
    .sort((left, right) => left.Date - right.Date)
  const isTax = (commitment: ICashFlowCommitment) => TAX_STREAMS.includes(commitment.Stream) && commitment.Amount < 0 &&
    commitment.SiteID !== LANE_DETRACTIONS
  const taxesByDate = commitments.filter(isTax).sort((left, right) => left.Date - right.Date)
  const paidByTax = new Map<ICashFlowCommitment, number>()
  let balance = detractionsOpening, depositIndex = 0
  for (const tax of taxesByDate) {
    while (depositIndex < deposits.length && deposits[depositIndex].Date <= tax.Date) balance += deposits[depositIndex++].Amount
    const paid = Math.min(Math.max(balance, 0), -tax.Amount)
    if (paid <= 0) continue
    paidByTax.set(tax, paid)
    balance -= paid
  }
  return commitments.flatMap((commitment) => {
    const paid = paidByTax.get(commitment)
    if (!paid) return [commitment]
    const fromDetractions = { ...commitment, SiteID: LANE_DETRACTIONS, Amount: -paid,
      Label: `${commitment.Label} (cuenta de detracciones)` }
    return paid === -commitment.Amount ? [fromDetractions] : [{ ...commitment, Amount: commitment.Amount + paid }, fromDetractions]
  })
}

/** Cents in soles: dollars at the last sell rate (× 1000), held flat over the horizon. */
export const toPEN = (amount: number, currencyType: number, usdSellRate: number) =>
  currencyType === CURRENCY_USD ? Math.round(amount * usdSellRate / 1000) : amount

/** The planned entries the forecast counts: active and dated today or later. */
export const countedEntries = (entries: ICashFlowEntry[], today: number) =>
  entries.filter((entry) => entry.ss > 0 && entry.Date >= today)

/**
 * The lane's day grid: one row per stream that moves money in the window (in stream order), the
 * opening cash, the overdue column settled on top of it, and the closing balance of each day.
 */
export function buildCashFlowGrid(input: {
  commitments: ICashFlowCommitment[]
  entries: ICashFlowEntry[]
  cashBanks: { SiteID: number, CurrencyType: number, CurrentAmount: number }[]
  lane: number
  today: number
  horizonDays: number
  usdSellRate: number
}): ICashFlowGrid {
  const { lane, today, horizonDays, usdSellRate } = input
  const days = Array.from({ length: horizonDays }, (_, offset) => today + offset)
  const rowsByStream = new Map<number, ICashFlowRow>()

  const addToCell = (streamID: number, date: number, isOverdue: boolean, item: ICashFlowCell['items'][number]) => {
    const dayIndex = date - today
    if (dayIndex < 0 || dayIndex >= horizonDays) return
    let row = rowsByStream.get(streamID)
    if (!row) {
      row = { streamID, overdue: { amount: 0, items: [] }, cells: days.map(() => ({ amount: 0, items: [] })), total: 0 }
      rowsByStream.set(streamID, row)
    }
    const cell = isOverdue ? row.overdue : row.cells[dayIndex]
    cell.amount += item.amountPEN
    cell.items.push(item)
    row.total += item.amountPEN
  }

  for (const commitment of input.commitments) {
    if (!isInLane(commitment.SiteID, lane)) continue
    addToCell(commitment.Stream, commitment.Date, isOverdueCommitment(commitment, today), {
      label: commitment.Label, date: commitment.Date, dueDate: commitment.DueDate,
      amountPEN: toPEN(commitment.Amount, commitment.CurrencyType, usdSellRate), layer: commitment.Layer,
      kind: commitment.Kind, purpose: commitment.Purpose, documentDate: commitment.DocumentDate,
    })
  }
  for (const entry of countedEntries(input.entries, today)) {
    if (!isInLane(entry.SiteID, lane)) continue
    addToCell(PLANNED_STREAM_ID, entry.Date, false, {
      label: entry.Name, date: entry.Date, dueDate: entry.Date,
      amountPEN: toPEN(entry.Amount, entry.CurrencyType, usdSellRate), layer: CASH_FLOW_LAYER_PLANNED,
    })
  }

  const rows = CASH_FLOW_STREAMS.flatMap((stream) => rowsByStream.get(stream.id) || [])
  const opening = input.cashBanks
    .filter((cashBank) => isInLane(cashBank.SiteID, lane))
    .reduce((total, cashBank) => total + toPEN(cashBank.CurrentAmount, cashBank.CurrencyType, usdSellRate), 0)

  // The overdue is settled first (it is still owed, so the balance never ignores it), then
  // closing(d) = closing(d − 1) + Σ flows(d).
  const afterOverdue = opening + rows.reduce((total, row) => total + row.overdue.amount, 0)
  const closing: number[] = []
  let balance = afterOverdue
  for (let dayIndex = 0; dayIndex < horizonDays; dayIndex++) {
    balance += rows.reduce((total, row) => total + row.cells[dayIndex].amount, 0)
    closing.push(balance)
  }
  return { days, rows, opening, afterOverdue, closing }
}

/**
 * The lanes the page offers: the total, then each active site, then the company lane, then the
 * detracciones account when the company has one.
 */
export function cashFlowLanes(sites: { ID: number, Name: string, ss: number }[], hasDetractionsAccount: boolean): { id: number, name: string }[] {
  return [
    { id: LANE_TOTAL, name: 'All the company|Toda la empresa' },
    ...sites.filter((site) => site.ss > 0).map((site) => ({ id: site.ID, name: site.Name })),
    { id: LANE_COMPANY, name: 'Company lane (no site)|Empresa (sin sede)' },
    ...(hasDetractionsAccount ? [{ id: LANE_DETRACTIONS, name: 'Detracciones (Banco de la Nación)' }] : []),
  ]
}

/** The detracciones account's balance today, PEN cents. */
export const detractionsOpeningOf = (cashBanks: { Type: number, CurrentAmount: number, ss: number }[]) =>
  cashBanks.filter((cashBank) => cashBank.Type === CASH_BANK_TYPE_DETRACTIONS && cashBank.ss > 0)
    .reduce((total, cashBank) => total + cashBank.CurrentAmount, 0)

/** The first day the balance goes below zero, or 0 when it never does. */
export const firstNegativeDay = (grid: ICashFlowGrid) =>
  grid.days[grid.closing.findIndex((balance) => balance < 0)] || 0

/**
 * The day grid folded into the unit's columns: a week is 7 days from today's weekday on, a month the
 * calendar month (the first column is the rest of the current one). Each column is keyed by its first
 * grid day; its cells add up the days and its closing is the balance at its last day.
 */
export function foldGrid(dailyGrid: ICashFlowGrid, unit: CashFlowColumnUnit): ICashFlowGrid {
  if (unit === 'day') return dailyGrid
  const firstDay = dailyGrid.days[0]
  const keyOfGridDay = dailyGrid.days.map((day) => unit === 'week' ? Math.floor((day - firstDay) / 7) : periodOfDay(day))
  const columnKeys = [...new Set(keyOfGridDay)]
  const columnOfDay = keyOfGridDay.map((key) => columnKeys.indexOf(key))
  const days = columnKeys.map((key) => dailyGrid.days[keyOfGridDay.indexOf(key)])
  const rows = dailyGrid.rows.map((row) => {
    const cells: ICashFlowCell[] = days.map(() => ({ amount: 0, items: [] }))
    row.cells.forEach((cell, dayIndex) => {
      cells[columnOfDay[dayIndex]].amount += cell.amount
      cells[columnOfDay[dayIndex]].items.push(...cell.items)
    })
    return { ...row, cells }
  })
  const closing = columnKeys.map((key) => dailyGrid.closing[keyOfGridDay.lastIndexOf(key)])
  return { days, rows, opening: dailyGrid.opening, afterOverdue: dailyGrid.afterOverdue, closing }
}
