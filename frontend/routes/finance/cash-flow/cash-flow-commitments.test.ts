import { describe, expect, it } from 'vitest'
import { periodFirstDay } from '#routes/hr/payroll/payroll.ts'
import type { ICashFlowExpense, IPayrollCashProjection } from '#services/finance/cash-flow.svelte.ts'
import type { ILoan } from '#services/finance/loans.svelte.ts'
import { CASH_FLOW_LAYER_KNOWN, CASH_FLOW_LAYER_SCHEDULED } from './cash-flow.ts'
import {
  buildCommitments, calendarDueDay, manualMovementPeriods, nthBusinessDay, oldPayablesOf, PAYROLL_CASH_KIND_CONTRACT_MISSING,
  PAYROLL_CASH_KIND_CONTRIBUTION, PAYROLL_CASH_KIND_CTS, PAYROLL_CASH_KIND_NET_PAY, PAYROLL_CASH_KIND_RUN_OPEN, schedulePeriodDates,
  STREAM_EXPENSE_SCHEDULE, STREAM_LOAN_INSTALLMENT, STREAM_PAYROLL_CONTRIBUTION, taxRulesOf,
  type ICommitmentsInput, type ICommitmentsSchedule,
} from './cash-flow-commitments.ts'
import { KIND_EXPENSE_OPEN, KIND_SALE_OPEN, PURPOSE_OTHER, type ICashDocumentRow } from './cash-flow-documents.ts'

// UnixDay 20026 is Wednesday 2024-10-30, period 2410.
const TODAY = 20026
const NOV_1 = periodFirstDay(2411) // a Friday

const company = { ID: 7, RUC: '20123456783', TaxRegime: 1, IncomeTaxPrepaymentRate: 150, IsGoodTaxpayer: false, NrusCategory: 0 }

const input = (overrides: Partial<ICommitmentsInput>): ICommitmentsInput => ({
  today: TODAY, endDay: TODAY + 365, company, taxDueCalendars: [], calendarEvents: [], schedules: [], scheduledExpenses: [],
  taxPayments: [], loans: [], payrollRows: [], manualMovements: [], ...overrides,
})

const schedule = (overrides: Partial<ICommitmentsSchedule>): ICommitmentsSchedule => ({
  ID: 1, Name: 'Alquiler', SiteID: 2, CurrencyType: 1, Amount: 5000, Frequency: 210, StartDate: periodFirstDay(2401), EndDate: 0, ss: 1,
  ...overrides,
})

const expense = (overrides: Partial<ICashFlowExpense>): ICashFlowExpense => ({
  ID: 1, ExpenseScheduledID: 0, PeriodDate: 0, Period: 0, Type: 1, AccountCode: 0, Amount: 0, CurrencyType: 1, ExchangeRate: 0,
  ss: 1, upd: 0, ...overrides,
})

const payrollRow = (overrides: Partial<IPayrollCashProjection>): IPayrollCashProjection => ({
  ID: 0, Period: 2411, Kind: PAYROLL_CASH_KIND_NET_PAY, SourceID: 0, Amount: 1000, Layer: CASH_FLOW_LAYER_SCHEDULED, PayDate: 0,
  Label: '', ss: 1, upd: 0, ...overrides,
})

const warningCodes = (result: ReturnType<typeof buildCommitments>) => result.warnings.map((warning) => warning.Code)

describe('schedulePeriodDates', () => {
  it('walks a monthly schedule on its day, clamped to short months', () => {
    const dates = schedulePeriodDates(schedule({ Frequency: 231, StartDate: periodFirstDay(2401) }), periodFirstDay(2404))
    expect(dates).toEqual([periodFirstDay(2401) + 30, periodFirstDay(2402) + 28, periodFirstDay(2403) + 30])
  })

  it('skips a first period before StartDate and stops at EndDate', () => {
    const start = periodFirstDay(2401) + 14
    const dates = schedulePeriodDates(schedule({ Frequency: 205, StartDate: start, EndDate: periodFirstDay(2403) + 10 }), TODAY)
    expect(dates).toEqual([periodFirstDay(2402) + 4, periodFirstDay(2403) + 4])
  })

  it('steps every N months and yearly', () => {
    expect(schedulePeriodDates(schedule({ Frequency: 401, StartDate: periodFirstDay(2401) }), periodFirstDay(2410)))
      .toEqual([periodFirstDay(2401), periodFirstDay(2404), periodFirstDay(2407), periodFirstDay(2410)])
    expect(schedulePeriodDates(schedule({ Frequency: 601, StartDate: periodFirstDay(2311) }), periodFirstDay(2512)))
      .toEqual([periodFirstDay(2311), periodFirstDay(2411), periodFirstDay(2511)])
  })

  it('walks a weekly schedule from the first matching weekday (7 = Sunday)', () => {
    // NOV_1 is a Friday: the first Monday is Nov 4, the first Sunday Nov 3.
    expect(schedulePeriodDates(schedule({ Frequency: 101, StartDate: NOV_1 }), NOV_1 + 14)).toEqual([NOV_1 + 3, NOV_1 + 10])
    expect(schedulePeriodDates(schedule({ Frequency: 107, StartDate: NOV_1 }), NOV_1 + 9)).toEqual([NOV_1 + 2, NOV_1 + 9])
  })
})

describe('date rules', () => {
  it('nthBusinessDay skips weekends and holidays', () => {
    expect(nthBusinessDay(2411, 5, new Set())).toBe(NOV_1 + 6)
    expect(nthBusinessDay(2411, 5, new Set([NOV_1]))).toBe(NOV_1 + 7)
  })

  it('calendarDueDay reads the RUC last digit column, or the good-taxpayer one', () => {
    const calendar = { TaxPeriod: 2410, TaxDueDays: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] }
    expect(calendarDueDay(calendar, '20123456783', false)).toBe(13)
    expect(calendarDueDay(calendar, '20123456783', true)).toBe(20)
    expect(calendarDueDay(calendar, '', false)).toBe(0)
  })

  it('taxRulesOf: Nuevo RUS pays its cuota only', () => {
    expect(taxRulesOf({ ...company, TaxRegime: 4, NrusCategory: 2 })).toEqual({ ChargesIgv: false, IncomeTaxRate: 0, NrusQuota: 5000 })
    expect(taxRulesOf(company)).toEqual({ ChargesIgv: true, IncomeTaxRate: 150, NrusQuota: 0 })
  })
})

describe('buildCommitments: schedules', () => {
  it('projects the periods without an expense, owes a recent missed one today, drops older ones', () => {
    const result = buildCommitments(input({
      endDay: periodFirstDay(2412) + 9,
      schedules: [schedule({ Frequency: 210, StartDate: periodFirstDay(2408) })],
      scheduledExpenses: [expense({ ExpenseScheduledID: 1, PeriodDate: periodFirstDay(2410) + 9 })],
    }))
    const scheduled = result.commitments.filter((commitment) => commitment.Stream === STREAM_EXPENSE_SCHEDULE)
    // Aug 10 is older than 60 days, Sep 10 is owed today, Oct 10 has its expense.
    expect(scheduled.map((commitment) => [commitment.Date, commitment.DueDate])).toEqual([
      [TODAY, periodFirstDay(2409) + 9], [periodFirstDay(2411) + 9, periodFirstDay(2411) + 9], [periodFirstDay(2412) + 9, periodFirstDay(2412) + 9],
    ])
    expect(scheduled.every((commitment) => commitment.Amount === -5000 && commitment.SiteID === 2)).toBe(true)
  })

  it('takes the mean of the last 3 periods without an amount, and warns without any', () => {
    const result = buildCommitments(input({
      endDay: periodFirstDay(2411) + 9,
      schedules: [schedule({ ID: 1, Amount: 0, StartDate: periodFirstDay(2406) }), schedule({ ID: 2, Name: 'Agua', Amount: 0 })],
      scheduledExpenses: [100, 200, 300, 400].map((amount, index) =>
        expense({ ExpenseScheduledID: 1, PeriodDate: periodFirstDay(2406 + index) + 9, Amount: amount })),
    }))
    expect(result.commitments.filter((commitment) => commitment.SourceID === 1).map((commitment) => commitment.Amount)).toEqual([-300, -300])
    expect(result.warnings.find((warning) => warning.Code === 'schedule-amount-zero')?.Records).toEqual([{ ID: 2, Label: 'Agua' }])
  })
})

describe('buildCommitments: loans', () => {
  it('owes what each installment still owes; an overdue one is Known and warned', () => {
    const loan = { ID: 3, Name: 'BCP', CurrencyType: 1, AnnualRate: 0, ss: 1, Installments: [
      { Number: 1, DueDate: TODAY - 3, Principal: 900, Interest: 100, Fees: 0, PaidAmount: 400 },
      { Number: 2, DueDate: TODAY + 27, Principal: 900, Interest: 100, Fees: 0, PaidAmount: 0 },
      { Number: 3, DueDate: TODAY + 57, Principal: 900, Interest: 100, Fees: 0, PaidAmount: 1000 },
    ] } as ILoan
    const result = buildCommitments(input({ loans: [loan, { ...loan, ID: 4, ss: 2 }] }))
    expect(result.commitments.filter((commitment) => commitment.Stream === STREAM_LOAN_INSTALLMENT)
      .map((commitment) => [commitment.Date, commitment.Amount, commitment.Layer])).toEqual([
      [TODAY, -600, CASH_FLOW_LAYER_KNOWN], [TODAY + 27, -1000, CASH_FLOW_LAYER_SCHEDULED],
    ])
    expect(warningCodes(result)).toEqual(expect.arrayContaining(['loan-rate-missing', 'loan-installment-overdue']))
  })
})

describe('buildCommitments: payroll', () => {
  const payday = NOV_1 + 27
  const events = [{ ID: 1, Date: payday, EventType: 2, Name: 'Pago', IsGlobal: false, ss: 1 }]

  it('dates each flow on its deadline', () => {
    const result = buildCommitments(input({
      calendarEvents: events,
      taxDueCalendars: [{ ID: periodFirstDay(2411) * 100 + 5, Date: periodFirstDay(2411), EventType: 5, Name: '', ss: 1,
        Info: { TaxPeriod: 2411, TaxDueDays: Array(11).fill(periodFirstDay(2412) + 16) } }],
      payrollRows: [
        payrollRow({ Kind: PAYROLL_CASH_KIND_NET_PAY, Amount: 5000 }),
        payrollRow({ Kind: PAYROLL_CASH_KIND_CTS, Amount: 800 }),
        payrollRow({ Kind: PAYROLL_CASH_KIND_CONTRIBUTION, SourceID: 417, Amount: 300 }),
        payrollRow({ Kind: PAYROLL_CASH_KIND_CONTRIBUTION, SourceID: 419, Amount: 50 }),
        payrollRow({ Kind: PAYROLL_CASH_KIND_CONTRIBUTION, SourceID: 4031, Amount: 450 }),
      ],
    }))
    expect(result.commitments.map((commitment) => [commitment.Label, commitment.DueDate, commitment.Amount])).toEqual([
      ['Planilla 2411 · neto', payday, -5000],
      ['Planilla 2411 · CTS', NOV_1 + 14, -800],
      ['Planilla 2411 · 417', nthBusinessDay(2412, 5, new Set()), -300],
      ['Planilla 2411 · 419', payday, -50],
      ['Planilla 2411 · 4031', periodFirstDay(2412) + 16, -450],
    ])
    expect(result.commitments.filter((commitment) => commitment.Stream === STREAM_PAYROLL_CONTRIBUTION)).toHaveLength(4)
    expect(warningCodes(result)).not.toContain('payday-missing')
  })

  it("prefers the closed run's pay date, falls back to the period's last day once per period", () => {
    const result = buildCommitments(input({
      payrollRows: [
        payrollRow({ Period: 2410, PayDate: TODAY + 1, Layer: CASH_FLOW_LAYER_KNOWN }),
        payrollRow({ Period: 2411 }), payrollRow({ Period: 2411, Kind: PAYROLL_CASH_KIND_CONTRIBUTION, SourceID: 419 }),
      ],
    }))
    expect(result.commitments.map((commitment) => commitment.DueDate)).toEqual([TODAY + 1, periodFirstDay(2412) - 1, periodFirstDay(2412) - 1])
    expect(result.warnings.find((warning) => warning.Code === 'payday-missing')?.RecordCount).toBe(1)
  })

  it('turns the warning rows into warnings', () => {
    const result = buildCommitments(input({
      payrollRows: [
        payrollRow({ Kind: PAYROLL_CASH_KIND_CONTRACT_MISSING, SourceID: 12, Label: 'Ana Ruiz', Amount: 0 }),
        payrollRow({ Kind: PAYROLL_CASH_KIND_RUN_OPEN, Period: 2409, Amount: 0 }),
      ],
    }))
    expect(result.commitments).toEqual([])
    expect(result.warnings.map((warning) => [warning.Code, warning.Records])).toEqual(expect.arrayContaining([
      ['payroll-contract-missing', [{ ID: 12, Label: 'Ana Ruiz' }]], ['payroll-run-open', [{ ID: 2409, Label: 'Planilla 2409' }]],
    ]))
  })
})

describe('buildCommitments: tax outlook', () => {
  it('lists the last 3 closed periods to the last one due in the window, with what was paid in each due month', () => {
    const result = buildCommitments(input({
      endDay: periodFirstDay(2412) + 20,
      taxPayments: [
        expense({ Period: 2410, AccountCode: 40111, Amount: 700 }),
        expense({ Period: 2410, AccountCode: 40171, Amount: 200, CurrencyType: 2, ExchangeRate: 3750 }),
        expense({ Period: 2406, AccountCode: 40111, Amount: 999 }),
      ],
    }))
    expect(result.taxOutlook.Periods?.map((taxPeriod) => taxPeriod.Period)).toEqual([2407, 2408, 2409, 2410, 2411])
    expect(result.taxOutlook.Periods?.find((taxPeriod) => taxPeriod.Period === 2409))
      .toMatchObject({ DueDate: periodFirstDay(2410) + 14, PaidIgvLocal: 700, PaidIncomeLocal: 750 })
    // 2412 is looked up too: its due date is what ends the list.
    expect(result.warnings.find((warning) => warning.Code === 'tax-calendar-missing')?.RecordCount).toBe(6)
  })

  it('counts every Nuevo RUS payment as its cuota and warns without a regime', () => {
    const nrus = buildCommitments(input({
      company: { ...company, TaxRegime: 4, NrusCategory: 1 }, taxPayments: [expense({ Period: 2410, AccountCode: 4019, Amount: 2000 })],
    }))
    expect(nrus.taxOutlook.Periods?.find((taxPeriod) => taxPeriod.Period === 2409)?.PaidIgvLocal).toBe(2000)
    expect(warningCodes(buildCommitments(input({ company: { ...company, TaxRegime: 0 } })))).toContain('tax-regime-missing')
  })
})

describe('manual movements and old payables', () => {
  it('warns on unspecified movements and loans booked as collections of the last 90 days', () => {
    const result = buildCommitments(input({
      manualMovements: [
        { ID: 1, CashBankID: 1, Date: TODAY - 10, Type: 1, Amount: -500, CounterAccountCode: 0 },
        { ID: 2, CashBankID: 1, Date: TODAY - 10, Type: 7, Amount: 9000, CounterAccountCode: 451 },
        { ID: 3, CashBankID: 1, Date: TODAY - 10, Type: 7, Amount: 9000, CounterAccountCode: 501 },
        { ID: 4, CashBankID: 1, Date: TODAY - 91, Type: 1, Amount: -500, CounterAccountCode: 0 },
      ],
    }))
    expect(result.warnings.filter((warning) => warning.Code !== 'tax-calendar-missing')
      .map((warning) => [warning.Code, warning.AmountAtStakePEN, warning.RecordCount])).toEqual([
      ['unspecified-cash-movements', 500, 1], ['loan-received-as-cobro', 9000, 1],
    ])
    expect(manualMovementPeriods(TODAY)).toEqual([2408, 2409, 2410])
  })

  it('sums the open payables older than the window per Kind, Purpose and currency', () => {
    const old = TODAY - 400
    const rows: ICashDocumentRow[] = [
      { date: old, siteID: 1, kind: KIND_EXPENSE_OPEN, purpose: PURPOSE_OTHER, taxGroup: 1, documentOffset: 0, dueOffset: 0, amount: 100 },
      { date: old, siteID: 2, kind: KIND_EXPENSE_OPEN, purpose: PURPOSE_OTHER, taxGroup: 1, documentOffset: 128, dueOffset: 0, amount: 30 },
      { date: old, siteID: 1, kind: KIND_SALE_OPEN, purpose: 0, taxGroup: 1, documentOffset: 0, dueOffset: 0, amount: 999 },
      { date: TODAY - 10, siteID: 1, kind: KIND_EXPENSE_OPEN, purpose: PURPOSE_OTHER, taxGroup: 1, documentOffset: 0, dueOffset: 0, amount: 999 },
    ]
    expect(oldPayablesOf(rows, TODAY)).toEqual([{ Kind: KIND_EXPENSE_OPEN, Purpose: PURPOSE_OTHER, Local: 100, Dollars: 30 }])
  })
})
