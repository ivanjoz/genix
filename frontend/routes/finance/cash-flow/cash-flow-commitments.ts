import { isMemoTaxGroup } from '#core/tax-groups.ts'
import { nextPeriod, periodFirstDay, periodLastDay, periodOfDay, previousPeriod } from '#routes/hr/payroll/payroll.ts'
import { TAX_REGIME_NRUS } from '#routes/company/configuration/company-tax.ts'
import type {
  ICashFlowCommitment, ICashFlowExpense, ICashFlowOldPayable, ICashFlowServerWarning, ICashFlowTaxOutlook, ICashFlowTaxPeriod,
  IManualCashMovement, IPayrollCashProjection,
} from '#services/finance/cash-flow.svelte.ts'
import type { ILoan } from '#services/finance/loans.svelte.ts'
import type { ICalendarEvent, ICalendarEventInfo } from '#services/sales/calendar-events.svelte.ts'
import { CASH_FLOW_LAYER_KNOWN, CASH_FLOW_LAYER_SCHEDULED, CURRENCY_USD } from './cash-flow.ts'
import { DOCUMENT_WINDOW_DAYS, KIND_ASSET_OPEN, KIND_EXPENSE_OPEN, KIND_PURCHASE_ORDER_OPEN, KIND_SCHEDULED_EXPENSE_OPEN,
  type ICashDocumentRow, type ITaxRules } from './cash-flow-documents.ts'
import { makeWarning } from './cash-flow-warnings.ts'

// The Known and Scheduled layers that do not come from the cash-documents frame (plan/CASH_FLOW_FORECAST_PLAN.md
// §12, plan/CASH_FLOW_TABULAR_PLAN.md §5): recurring bills, loan installments, the payroll, the tax
// periods and the payables older than the frame window, each dated, plus the warnings describing what
// that dating assumed. Computed in the browser from the delta tables the backend serves. Pure: no
// Svelte, no fetch.

// Streams of the backend's numbering (CashFlowStream* in backend finance/types/cash_flow.go history).
export const STREAM_EXPENSE_SCHEDULE = 5
export const STREAM_PAYROLL_NET_PAY = 6
/** The contributions and the CTS share one row: both are deposits made for the workers. */
export const STREAM_PAYROLL_CONTRIBUTION = 8
export const STREAM_LOAN_INSTALLMENT = 9

// Kinds of the stored payroll projection (backend PayrollCashKind*).
export const PAYROLL_CASH_KIND_NET_PAY = 1
export const PAYROLL_CASH_KIND_CTS = 2
export const PAYROLL_CASH_KIND_CONTRIBUTION = 3
export const PAYROLL_CASH_KIND_CONTRACT_MISSING = 4
export const PAYROLL_CASH_KIND_RUN_OPEN = 5

const CURRENCY_PEN = 1
const EXPENSE_TYPE_DEPRECIATION = 4
const LOAN_STATUS_ACTIVE = 1
const CALENDAR_EVENT_HOLIDAY = 1
const CALENDAR_EVENT_PAYDAY = 2
const CASH_MOVEMENT_TYPE_UNSPECIFIED = 1
const CASH_MOVEMENT_TYPE_COLLECTION = 7
// PCGE payables whose due date is not SUNAT's: AFP by the 5th business day, other staff payables on payday.
const PCGE_AFP_PAYABLE = 417
const PCGE_OTHER_STAFF_PAYABLE = 419
const PCGE_LOANS_RECEIVED = 451
/** Nuevo RUS monthly cuota by category, cents (backend config NrusMonthlyQuotaCents). */
const NRUS_MONTHLY_QUOTA_CENTS: Record<number, number> = { 1: 2000, 2: 5000 }
/** SUNAT's column for the buenos contribuyentes / UESP in ICalendarEventInfo.TaxDueDays. */
const TAX_DUE_GOOD_TAXPAYER_COLUMN = 10

/** The closed periods whose taxes the page checks. */
export const CLOSED_TAX_PERIODS = 3
/** How far back an unmaterialized schedule period still counts as owed. */
export const SCHEDULE_LOOKBACK_DAYS = 60
/** How far back the manual cash movement warnings look. */
export const MOVEMENT_LOOKBACK_DAYS = 90

export interface ICommitmentsCompany {
  ID: number
  RUC: string
  TaxRegime: number
  IncomeTaxPrepaymentRate: number
  IsGoodTaxpayer: boolean
  NrusCategory: number
}

export interface ICommitmentsSchedule {
  ID: number
  Name: string
  SiteID: number
  CurrencyType: number
  Amount: number
  /** cadence × 100 + day. */
  Frequency: number
  StartDate: number
  EndDate: number
  ss: number
}

export interface ICommitmentsInput {
  today: number
  /** The window's last day: later commitments are left out. */
  endDay: number
  company: ICommitmentsCompany
  /** The global tax due-date events (companyGlobalInfo.taxDueCalendars). */
  taxDueCalendars: ICalendarEvent[]
  calendarEvents: ICalendarEvent[]
  schedules: ICommitmentsSchedule[]
  scheduledExpenses: ICashFlowExpense[]
  taxPayments: ICashFlowExpense[]
  loans: ILoan[]
  payrollRows: IPayrollCashProjection[]
  manualMovements: IManualCashMovement[]
}

export interface ICommitments {
  commitments: ICashFlowCommitment[]
  warnings: ICashFlowServerWarning[]
  taxOutlook: ICashFlowTaxOutlook
}

type TWarningRecord = { ID: number, Label: string, amountPEN: number }

/** Collects the offending records by code, in the order each code first appears. */
class WarningCollector {
  private recordsByCode = new Map<string, TWarningRecord[]>()

  add(code: string, amountPEN: number, ID: number, Label: string) {
    const records = this.recordsByCode.get(code) || []
    records.push({ ID, Label, amountPEN })
    this.recordsByCode.set(code, records)
  }

  list(): ICashFlowServerWarning[] {
    return [...this.recordsByCode].map(([code, records]) => makeWarning(code, records))
  }
}

/**
 * When an open document's money is expected: its due date, or its own date when it has none; a date
 * already past moves to today.
 */
export function documentCashDate(dueDate: number, documentDate: number, today: number): { cashDate: number, isOverdue: boolean } {
  const cashDate = dueDate > 0 ? dueDate : documentDate
  return cashDate < today ? { cashDate: today, isOverdue: true } : { cashDate, isOverdue: false }
}

/** The company's payday event of the period, or the period's last day when it has none. */
export function paydayOf(period: number, paydays: number[]): { payday: number, found: boolean } {
  const payday = paydays.find((day) => periodOfDay(day) === period)
  return payday === undefined ? { payday: periodLastDay(period), found: false } : { payday, found: true }
}

/** The nth Monday-to-Friday of the period that is not a holiday. */
export function nthBusinessDay(period: number, nth: number, holidays: Set<number>): number {
  let count = 0
  for (let day = periodFirstDay(period); ; day++) {
    // UnixDay 0 was a Thursday: (day + 4) % 7 is 0 on Sunday and 6 on Saturday.
    const weekday = (day + 4) % 7
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day) && ++count === nth) return day
  }
}

/** The SUNAT due day of a period's calendar for the company, 0 when its column has none. */
export function calendarDueDay(schedule: ICalendarEventInfo, ruc: string, isGoodTaxpayer: boolean): number {
  let column = TAX_DUE_GOOD_TAXPAYER_COLUMN
  if (!isGoodTaxpayer) {
    const lastDigit = ruc.at(-1) || ''
    if (lastDigit < '0' || lastDigit > '9') return 0
    column = Number(lastDigit)
  }
  return schedule.TaxDueDays?.[column] || 0
}

/**
 * The company's regime resolved: Nuevo RUS pays only its cuota; every other regime charges IGV and
 * prepays renta at its rate. A company with no regime set gets IGV only.
 */
export function taxRulesOf(company: ICommitmentsCompany): ITaxRules {
  if (company.TaxRegime === TAX_REGIME_NRUS) {
    return { ChargesIgv: false, IncomeTaxRate: 0, NrusQuota: NRUS_MONTHLY_QUOTA_CENTS[company.NrusCategory] || 0 }
  }
  return { ChargesIgv: true, IncomeTaxRate: company.IncomeTaxPrepaymentRate, NrusQuota: 0 }
}

const daysInMonth = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
const MONTHS_PER_CADENCE: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 12 }

/**
 * The period dates of a schedule up to endDay (or its EndDate). Weekly: every `day` weekday (1 Monday
 * … 7 Sunday) from StartDate. Otherwise every N months on `day` (clamped to the month's length),
 * anchored on StartDate's month; a first period before StartDate is skipped.
 */
export function schedulePeriodDates(schedule: ICommitmentsSchedule, endDay: number): number[] {
  const cadence = Math.floor(schedule.Frequency / 100)
  const day = schedule.Frequency % 100
  const lastDay = schedule.EndDate > 0 ? Math.min(schedule.EndDate, endDay) : endDay
  const periods: number[] = []
  if (schedule.StartDate > lastDay) return periods

  if (cadence === 1) {
    const startWeekday = (schedule.StartDate + 4) % 7
    for (let periodDay = schedule.StartDate + ((day % 7) - startWeekday + 7) % 7; periodDay <= lastDay; periodDay += 7) {
      periods.push(periodDay)
    }
    return periods
  }
  const stepMonths = MONTHS_PER_CADENCE[cadence]
  if (!stepMonths) return periods
  const start = new Date(schedule.StartDate * 86400000)
  for (let year = start.getUTCFullYear(), monthIndex = start.getUTCMonth(); ;) {
    const periodDay = Date.UTC(year, monthIndex, Math.min(day, daysInMonth(year, monthIndex))) / 86400000
    if (periodDay > lastDay) return periods
    if (periodDay >= schedule.StartDate) periods.push(periodDay)
    monthIndex += stepMonths
    year += Math.floor(monthIndex / 12)
    monthIndex %= 12
  }
}

const addPeriods = (period: number, months: number) => {
  for (let step = 0; step < Math.abs(months); step++) period = months > 0 ? nextPeriod(period) : previousPeriod(period)
  return period
}

/** A dollar amount at its document rate (× 1000); without a rate it is taken as is. */
const amountInPEN = (expense: ICashFlowExpense) =>
  expense.CurrencyType === CURRENCY_USD && expense.ExchangeRate > 0 ? Math.trunc(expense.Amount * expense.ExchangeRate / 1000) : expense.Amount

/** buildCommitments dates every commitment of the delta tables and collects their warnings. */
export function buildCommitments(input: ICommitmentsInput): ICommitments {
  const { today, endDay, company } = input
  const warnings = new WarningCollector()
  const commitments: ICashFlowCommitment[] = []
  const addCommitment = (commitment: ICashFlowCommitment) => {
    if (commitment.Amount !== 0 && commitment.Date <= endDay) commitments.push(commitment)
  }

  // The global holidays come with IsGlobal; the paydays are the company's own events.
  const holidays = new Set(input.calendarEvents.filter((event) => event.ss > 0 && event.EventType === CALENDAR_EVENT_HOLIDAY).map((event) => event.Date))
  const paydays = input.calendarEvents.filter((event) => event.ss > 0 && !event.IsGlobal && event.EventType === CALENDAR_EVENT_PAYDAY)
    .map((event) => event.Date).sort((left, right) => left - right)

  // The SUNAT deadline of a period; without a calendar row, the 15th of the following month. Several
  // taxes share a period, so its warning is raised once.
  const scheduleByPeriod = new Map(input.taxDueCalendars.filter((event) => event.ss > 0 && event.Info)
    .map((event) => [event.Info!.TaxPeriod, event.Info!]))
  const periodsWithoutCalendar = new Set<number>()
  const taxDueDay = (period: number) => {
    const schedule = scheduleByPeriod.get(period)
    const dueDay = schedule ? calendarDueDay(schedule, company.RUC || '', company.IsGoodTaxpayer) : 0
    if (dueDay > 0) return dueDay
    if (!periodsWithoutCalendar.has(period)) {
      periodsWithoutCalendar.add(period)
      warnings.add('tax-calendar-missing', 0, period, `Periodo ${period}`)
    }
    return periodFirstDay(nextPeriod(period)) + 14
  }

  addScheduleCommitments(input, warnings, addCommitment)
  addLoanCommitments(input, warnings, addCommitment)
  addPayrollCommitments(input.payrollRows, { today, paydays, holidays, taxDueDay }, warnings, addCommitment)
  const taxOutlook = taxOutlookOf(input, taxDueDay, warnings)
  addManualMovementWarnings(input.manualMovements, today, warnings)
  return { commitments, warnings: warnings.list(), taxOutlook }
}

/**
 * Every active schedule walked to the end of the window. A period that already has its expense is
 * Known (the cash-documents frame has it); a recent past period that never got one is owed today. A
 * schedule without an amount projects the mean of its last 3 periods, or nothing.
 */
function addScheduleCommitments(input: ICommitmentsInput, warnings: WarningCollector, addCommitment: (commitment: ICashFlowCommitment) => void) {
  const expensesBySchedule = new Map<number, ICashFlowExpense[]>()
  for (const expense of input.scheduledExpenses) {
    const expenses = expensesBySchedule.get(expense.ExpenseScheduledID) || []
    expenses.push(expense)
    expensesBySchedule.set(expense.ExpenseScheduledID, expenses)
  }
  for (const schedule of input.schedules) {
    if (schedule.ss !== 1) continue
    const periodExpenses = (expensesBySchedule.get(schedule.ID) || []).sort((left, right) => left.PeriodDate - right.PeriodDate)
    const materialized = new Set(periodExpenses.map((expense) => expense.PeriodDate))
    let amount = schedule.Amount
    if (amount === 0) {
      const recentAmounts = periodExpenses.slice(-3).map((expense) => expense.Amount)
      if (recentAmounts.length === 0) {
        warnings.add('schedule-amount-zero', 0, schedule.ID, schedule.Name)
        continue
      }
      amount = Math.trunc(recentAmounts.reduce((total, recentAmount) => total + recentAmount, 0) / recentAmounts.length)
    }
    for (const periodDate of schedulePeriodDates(schedule, input.endDay)) {
      if (materialized.has(periodDate) || periodDate < input.today - SCHEDULE_LOOKBACK_DAYS) continue
      addCommitment({ Stream: STREAM_EXPENSE_SCHEDULE, Layer: CASH_FLOW_LAYER_SCHEDULED, SiteID: schedule.SiteID, SourceID: schedule.ID,
        Label: schedule.Name, Date: documentCashDate(periodDate, periodDate, input.today).cashDate, DueDate: periodDate,
        Amount: -amount, CurrencyType: schedule.CurrencyType })
    }
  }
}

/** What every installment of an active loan still owes, in the company lane. */
function addLoanCommitments(input: ICommitmentsInput, warnings: WarningCollector, addCommitment: (commitment: ICashFlowCommitment) => void) {
  for (const loan of input.loans) {
    if (loan.ss !== LOAN_STATUS_ACTIVE) continue
    if (loan.AnnualRate === 0) warnings.add('loan-rate-missing', 0, loan.ID, loan.Name)
    for (const installment of loan.Installments || []) {
      const pending = installment.Principal + installment.Interest + installment.Fees - installment.PaidAmount
      if (pending <= 0) continue
      const label = `${loan.Name} · cuota ${installment.Number}`
      const { cashDate, isOverdue } = documentCashDate(installment.DueDate, installment.DueDate, input.today)
      if (isOverdue) warnings.add('loan-installment-overdue', pending, loan.ID, label)
      addCommitment({ Stream: STREAM_LOAN_INSTALLMENT, Layer: isOverdue ? CASH_FLOW_LAYER_KNOWN : CASH_FLOW_LAYER_SCHEDULED, SiteID: 0,
        SourceID: loan.ID, Label: label, Date: cashDate, DueDate: installment.DueDate, Amount: -pending, CurrencyType: loan.CurrencyType })
    }
  }
}

interface IPayrollDating {
  today: number
  paydays: number[]
  holidays: Set<number>
  taxDueDay: (period: number) => number
}

/**
 * The stored payroll projection dated: the net pay on the run's pay date or the period's payday, the
 * CTS by the 15th, each contribution on its payable's deadline (AFP by the 5th business day of the
 * next month, other staff payables on payday, the rest on SUNAT's). Its warning rows become warnings.
 */
function addPayrollCommitments(rows: IPayrollCashProjection[], dating: IPayrollDating, warnings: WarningCollector,
  addCommitment: (commitment: ICashFlowCommitment) => void) {
  const periodsWarnedWithoutPayday = new Set<number>()
  for (const row of rows) {
    const periodLabel = `Planilla ${row.Period}`
    if (row.Kind === PAYROLL_CASH_KIND_CONTRACT_MISSING) warnings.add('payroll-contract-missing', 0, row.SourceID, row.Label)
    if (row.Kind === PAYROLL_CASH_KIND_RUN_OPEN) warnings.add('payroll-run-open', 0, row.Period, periodLabel)
    if (row.Kind > PAYROLL_CASH_KIND_CONTRIBUTION || row.Amount <= 0) continue

    let { payday, found } = paydayOf(row.Period, dating.paydays)
    if (row.PayDate > 0) [payday, found] = [row.PayDate, true]
    if (!found && !periodsWarnedWithoutPayday.has(row.Period)) {
      periodsWarnedWithoutPayday.add(row.Period)
      warnings.add('payday-missing', 0, row.Period, periodLabel)
    }

    let stream = STREAM_PAYROLL_NET_PAY, label = `${periodLabel} · neto`, dueDate = payday
    if (row.Kind === PAYROLL_CASH_KIND_CTS) {
      // The CTS is deposited by the 15th of May and November, from the month's payslip.
      stream = STREAM_PAYROLL_CONTRIBUTION, label = `${periodLabel} · CTS`, dueDate = periodFirstDay(row.Period) + 14
    } else if (row.Kind === PAYROLL_CASH_KIND_CONTRIBUTION) {
      stream = STREAM_PAYROLL_CONTRIBUTION, label = `${periodLabel} · ${row.SourceID}`
      dueDate = row.SourceID === PCGE_AFP_PAYABLE ? nthBusinessDay(nextPeriod(row.Period), 5, dating.holidays)
        : row.SourceID === PCGE_OTHER_STAFF_PAYABLE ? payday : dating.taxDueDay(row.Period)
    }
    addCommitment({ Stream: stream, Layer: row.Layer, SiteID: 0, SourceID: row.Period, Label: label,
      Date: documentCashDate(dueDate, dueDate, dating.today).cashDate, DueDate: dueDate, Amount: -row.Amount, CurrencyType: CURRENCY_PEN })
  }
}

/**
 * The tax periods the page computes from the cash-documents frame: the last closed ones, then the
 * open one and the following ones falling due in the window, each with its SUNAT due date and what the
 * tax payments dated in its due month already paid (a payment pays the period before its own).
 */
function taxOutlookOf(input: ICommitmentsInput, taxDueDay: (period: number) => number, warnings: WarningCollector): ICashFlowTaxOutlook {
  const { company, today, endDay } = input
  if (company.TaxRegime === 0) warnings.add('tax-regime-missing', 0, company.ID, 'Empresa')
  const currentPeriod = periodOfDay(today)
  const periods: ICashFlowTaxPeriod[] = []
  for (let period = addPeriods(currentPeriod, -CLOSED_TAX_PERIODS); ; period = nextPeriod(period)) {
    const dueDate = taxDueDay(period)
    if (period >= currentPeriod && dueDate > endDay) break
    periods.push({ Period: period, DueDate: dueDate, PaidIgvLocal: 0, PaidIncomeLocal: 0 })
  }

  const taxPeriodByPaymentPeriod = new Map(periods.map((taxPeriod) => [nextPeriod(taxPeriod.Period), taxPeriod]))
  for (const payment of input.taxPayments) {
    const taxPeriod = taxPeriodByPaymentPeriod.get(payment.Period)
    if (!taxPeriod || payment.Type === EXPENSE_TYPE_DEPRECIATION) continue
    const accountCode = String(payment.AccountCode)
    // 4017x renta, 4011x IGV; a Nuevo RUS cuota is booked anywhere in 401 and counts as its IGV.
    if (accountCode.startsWith('4017')) taxPeriod.PaidIncomeLocal += amountInPEN(payment)
    else if (accountCode.startsWith('4011') || company.TaxRegime === TAX_REGIME_NRUS) taxPeriod.PaidIgvLocal += amountInPEN(payment)
  }
  return { Rules: taxRulesOf(company), Periods: periods }
}

/**
 * The last 90 days' manual movements: an unspecified one (type 1) feeds the history as is, and a
 * collection against 451 is a loan nobody registered, whose repayments are unknown.
 */
function addManualMovementWarnings(movements: IManualCashMovement[], today: number, warnings: WarningCollector) {
  for (const movement of movements) {
    if (movement.Date < today - MOVEMENT_LOOKBACK_DAYS) continue
    const label = `Movimiento ${movement.ID}`
    if (movement.Type === CASH_MOVEMENT_TYPE_UNSPECIFIED) warnings.add('unspecified-cash-movements', movement.Amount, movement.ID, label)
    else if (movement.Type === CASH_MOVEMENT_TYPE_COLLECTION && movement.CounterAccountCode === PCGE_LOANS_RECEIVED) {
      warnings.add('loan-received-as-cobro', movement.Amount, movement.ID, label)
    }
  }
}

/** The months the manual movement warnings read: those touching the last 90 days. */
export function manualMovementPeriods(today: number): number[] {
  const periods: number[] = []
  for (let period = periodOfDay(today - MOVEMENT_LOOKBACK_DAYS); period <= periodOfDay(today); period = nextPeriod(period)) periods.push(period)
  return periods
}

const OPEN_PAYABLE_KINDS = new Set([KIND_EXPENSE_OPEN, KIND_SCHEDULED_EXPENSE_OPEN, KIND_PURCHASE_ORDER_OPEN, KIND_ASSET_OPEN])

/**
 * The open payables dated before the frame window, summed per Kind and Purpose and by currency
 * (dollar rows keep their dollars). Receivables that old are stale and stay out; a memo moves no cash.
 */
export function oldPayablesOf(rows: ICashDocumentRow[], today: number): ICashFlowOldPayable[] {
  const oldPayableByKey = new Map<string, ICashFlowOldPayable>()
  for (const row of rows) {
    if (row.date >= today - DOCUMENT_WINDOW_DAYS || !OPEN_PAYABLE_KINDS.has(row.kind) || isMemoTaxGroup(row.taxGroup)) continue
    const key = `${row.kind}_${row.purpose}`
    const oldPayable = oldPayableByKey.get(key) || { Kind: row.kind, Purpose: row.purpose, Local: 0, Dollars: 0 }
    if (row.documentOffset > 0) oldPayable.Dollars += row.amount
    else oldPayable.Local += row.amount
    oldPayableByKey.set(key, oldPayable)
  }
  return [...oldPayableByKey.values()]
}
