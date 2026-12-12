import type { FrameFileRows } from '@genix/ui/cache'
import { GET, GETFrameFiles, GETFrameFilesCached, GetHandler } from '#libs/ui-runtime.svelte.ts'

// The cash flow forecast's data: the commitment and warning shapes the page computes
// (cash-flow-commitments.ts, cash-flow-documents.ts), the delta tables it computes them from (planned
// entries, scheduled expenses and tax payments, the stored payroll projection, manual cash movements)
// and the history frames the Forecast layer learns from. The backend only serves tables.

export interface ICashFlowCommitment {
  /** CashFlowStream* (cash-flow.ts). */
  Stream: number
  /** CASH_FLOW_LAYER_* (cash-flow.ts): 1 Known, 2 Scheduled; the browser adds 3 Forecast. */
  Layer: number
  /** 0 = the company lane. */
  SiteID: number
  SourceID: number
  Label: string
  /** UnixDay the cash is expected to move. */
  Date: number
  /** The record's own due date, 0 when it has none. */
  DueDate: number
  /** Browser only, on the open documents of the cash-documents frame: their document day, Kind and Purpose. */
  DocumentDate?: number
  Kind?: number
  Purpose?: number
  /** Signed cents of CurrencyType: + in, − out. */
  Amount: number
  CurrencyType: number
}

export interface ICashFlowWarningRecord {
  ID: number
  Label: string
}

export interface ICashFlowServerWarning {
  Code: string
  AmountAtStakePEN: number
  /** The first 50. */
  Records: ICashFlowWarningRecord[] | null
  RecordCount: number
}

export interface ICashFlowTaxPeriod {
  /** YYMM. */
  Period: number
  DueDate: number
  /** What the 401x expenses of its due month already paid, local cents. */
  PaidIgvLocal: number
  PaidIncomeLocal: number
}

export interface ICashFlowTaxOutlook {
  Rules: { ChargesIgv: boolean, IncomeTaxRate: number, NrusQuota: number }
  /** The last closed periods, then the open one and those falling due in the window. */
  Periods: ICashFlowTaxPeriod[] | null
}

/** Open payables of one Kind and Purpose dated before the frame window, cents per currency. */
export interface ICashFlowOldPayable {
  Kind: number
  Purpose: number
  Local: number
  Dollars: number
}

/** The columns of an expense the commitments read (backend finance/types/expenses.go). */
export interface ICashFlowExpense {
  ID: number
  ExpenseScheduledID: number
  /** UnixDay of the schedule period it pays. */
  PeriodDate: number
  /** YYMM of its Date: a tax payment pays the period before it. */
  Period: number
  Type: number
  AccountCode: number
  Amount: number
  CurrencyType: number
  /** × 1000. */
  ExchangeRate: number
  ss: number
  upd: number
}

/** Mirrors backend finance/types/payroll_cash_projection.go: one row per period and flow, or a warning. */
export interface IPayrollCashProjection {
  ID: number
  Period: number
  /** PAYROLL_CASH_KIND_* (cash-flow-commitments.ts). */
  Kind: number
  /** The payable account of a contribution, the employee of a contract-missing warning. */
  SourceID: number
  /** Positive cents in soles. */
  Amount: number
  Layer: number
  /** The closed run's pay date, 0 when it set none. */
  PayDate: number
  Label: string
  ss: number
  upd: number
}

/** The columns of a manual cash movement the warnings read (GET.cash-banks-movements-manual). */
export interface IManualCashMovement {
  ID: number
  CashBankID: number
  Date: number
  Type: number
  Amount: number
  CounterAccountCode: number
}

/** One open document behind a cash flow cell (GET.cash-documents-day). */
export interface ICashDocumentDetail {
  ID: number
  Label: string
  Date: number
  /** 0 without one. */
  DueDate: number
  /** What it still owes, cents of CurrencyType. */
  Amount: number
  CurrencyType: number
}

export interface ICashFlowEntry {
  ID: number
  /** UnixDay. */
  Date: number
  /** 0 = the company lane. */
  SiteID: number
  /** Signed cents: + in, − out; the sign follows the Kind. */
  Amount: number
  CurrencyType: number
  /** CASH_FLOW_ENTRY_* (cash-flow.ts). */
  Kind: number
  Name: string
  ss: number
  upd: number
}

/** The open documents of one Kind and Purpose dated on the given days; without a site, every site's. */
export const getCashDocumentsDay = (kind: number, purpose: number, dates: number[], siteID?: number): Promise<ICashDocumentDetail[] | null> =>
  GET({ route: `cash-documents-day?kind=${kind}&purpose=${purpose}&dates=${dates.join(',')}${siteID === undefined ? '' : `&site=${siteID}`}` })

// sale-client-debt files are keyed by ClientID >> 12 (backend SaleClientDebtBucketBits): every bucket.
const CLIENT_DEBT_LAST_BUCKET = 2147483647 >> 12

/** A frame read of the server: its files, and whether the server sent any the cache did not hold. */
export interface IFrameFilesSync {
  files: FrameFileRows[]
  hasChanges: boolean
}

const CLIENT_DEBT_SELECTION = { fromKey: 0, toKey: CLIENT_DEBT_LAST_BUCKET }

/** What each client owes on its open sales (the sale-client-debt frame); only changed buckets travel. */
export const fetchClientDebtFiles = async (): Promise<IFrameFilesSync> => {
  const { files, hasChanges } = await GETFrameFiles('sale-client-debt', 'sale-client-debt', CLIENT_DEBT_SELECTION)
  return { files, hasChanges }
}

/** The sale-client-debt files the browser holds, no network; null when none is held. */
export const readCachedClientDebtFiles = async (): Promise<FrameFileRows[] | null> =>
  (await GETFrameFilesCached('sale-client-debt', 'sale-client-debt', CLIENT_DEBT_SELECTION))?.files ?? null

/** Active planned entries (`cash-flow-entries`). */
export class CashFlowEntriesService extends GetHandler<ICashFlowEntry> {
  route = 'cash-flow-entries'
  useCache = { min: 5, ver: 1 }
  inferRemoveFromStatus = true

  constructor(init = false) {
    super()
    if (init) this.fetch()
  }

  handler(result: ICashFlowEntry[]): void {
    this.records = []
    this.recordsMap = new Map()
    this.addSavedRecords(...(result || []))
  }
}

/**
 * The expenses of the recurring bills and the tax payments (`expenses?origin=1,2`), their whole
 * history: which schedule periods already have their expense, and what each tax period already paid.
 */
export class CashFlowExpensesService extends GetHandler {
  route = 'expenses?origin=1,2'
  useCache = { min: 5, ver: 1 }

  scheduledExpenses = $state.raw<ICashFlowExpense[]>([])
  taxPayments = $state.raw<ICashFlowExpense[]>([])

  handler(result: { Scheduled?: ICashFlowExpense[], TaxPayments?: ICashFlowExpense[] }): void {
    this.scheduledExpenses = (result?.Scheduled || []).filter((expense) => expense.ss > 0)
    this.taxPayments = (result?.TaxPayments || []).filter((expense) => expense.ss > 0)
  }
}

/** The payroll's cash, month by month, as the backend stores it (`hr-payroll-cash-projection`). */
export class PayrollCashProjectionService extends GetHandler<IPayrollCashProjection> {
  route = 'hr-payroll-cash-projection'
  useCache = { min: 5, ver: 1 }

  rows = $state.raw<IPayrollCashProjection[]>([])

  handler(result: IPayrollCashProjection[]): void {
    this.rows = (result || []).filter((row) => row.ss > 0)
  }
}

/**
 * The unspecified movements and the collections of the given months (`cash-banks-movements-manual`),
 * one delta per month: the periods move with the date, so a month that drops out is not read again.
 */
export class ManualCashMovementsService extends GetHandler {
  route = 'cash-banks-movements-manual'
  useCache = { min: 5, ver: 1 }

  movements = $state.raw<IManualCashMovement[]>([])

  constructor(periods: number[]) {
    super()
    this.route += `?periods=${periods.join(',')}`
  }

  handler(result: Record<string, IManualCashMovement[] | undefined>): void {
    this.movements = Object.values(result || {}).flatMap((movements) => movements || [])
  }
}

// The history frames are read at most 400 days per request (backend cashFlowFrameMaxDays, and
// GET.sale-summary's own bound).
const HISTORY_FRAME_MAX_DAYS = 400

/**
 * fetchHistoryFrameFiles reads a frame's day files over [fromDay, toDay], 400 days per request. The
 * files stay in the browser's frame cache, so a later read only receives the days that changed.
 * Frames: cash-documents (every document per day, site, Kind and tax group), cash-delay (payments
 * per day, register and delay).
 */
export const fetchHistoryFrameFiles = async (route: string, frame: string, fromDay: number, toDay: number): Promise<IFrameFilesSync> => {
  const files: FrameFileRows[] = []
  let hasChanges = false
  for (let chunkFromDay = fromDay; chunkFromDay <= toDay; chunkFromDay += HISTORY_FRAME_MAX_DAYS) {
    const chunk = await GETFrameFiles(route, frame, { fromKey: chunkFromDay, toKey: Math.min(chunkFromDay + HISTORY_FRAME_MAX_DAYS - 1, toDay) })
    files.push(...chunk.files)
    hasChanges ||= chunk.hasChanges
  }
  return { files, hasChanges }
}

/** The day files the browser holds of [fromDay, toDay], no network (no 400-day bound); null when none is held. */
export const readCachedHistoryFrameFiles = async (route: string, frame: string, fromDay: number, toDay: number): Promise<FrameFileRows[] | null> =>
  (await GETFrameFilesCached(route, frame, { fromKey: fromDay, toKey: toDay }))?.files ?? null

/** Saves (or, with ss = 0, removes) one entry and brings back the delta of `cash-flow-entries`. */
export const postCashFlowEntry = (service: CashFlowEntriesService, entry: ICashFlowEntry): Promise<ICashFlowEntry> =>
  service.writeAndSync('cash-flow-entries', entry)
