import { getSunatRateRange } from '@ivanjoz/public-business-data'
import { todayUnixDay } from '#libs/helpers.ts'
import type { GetHandler } from '#libs/ui-runtime.svelte.ts'
import { WarehousesService } from '#routes/business/branches-warehouses/branches-warehouses.svelte.ts'
import { cashDocumentRowsOf, sellRateLookup, type ICashDocumentRow } from '#routes/finance/cash-flow/cash-flow-documents.ts'
import { EXCHANGE_RATE_MAX_AGE_DAYS, calendarMonthKeys, latestSellRate } from '#routes/finance/exchange-rate/exchange-rate.ts'
import { BcrpDefaultRates } from '#routes/finance/exchange-rate/exchange-rate.svelte.ts'
import { ExpensesScheduledService } from '#routes/finance/expenses/expenses.svelte.ts'
import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'
import { getRecordsByID } from '@genix/ui/cache'
import type { IClientProvider } from '#services/crm/client-provider.svelte.ts'
import { CashFlowExpensesService, fetchHistoryFrameFiles, PayrollCashProjectionService } from '#services/finance/cash-flow.svelte.ts'
import { LoansService } from '#services/finance/loans.svelte.ts'
import { ReceivablesPayablesService } from '#services/finance/receivables-payables.svelte.ts'
import { calendarCommitmentsOf, openLinesOf, taxScanFirstDay, type IOpenLine } from './receivables-payables.ts'

const isoDateOf = (unixDay: number) => new Date(unixDay * 86400000).toISOString().slice(0, 10)

// The receivables & payables calendar's state: the open documents (GET.receivables-payables), the
// delta tables the cash flow dates its commitments from (recurring bills, loans, payroll, the tax
// payments), and the cash-documents rows of the closed tax periods. Every source is cached in the
// browser; the lines are recomputed whenever one of them changes.
export class ReceivablesPayablesState {
  today = todayUnixDay()
  documents = new ReceivablesPayablesService()
  sitesService = new WarehousesService()
  schedulesService = new ExpensesScheduledService()
  expensesService = new CashFlowExpensesService()
  loansService = new LoansService()
  payrollProjection = new PayrollCashProjectionService()
  bcrpDefaultRates = new BcrpDefaultRates()

  /** The clients and suppliers the open documents name, by ID (clients and suppliers share one table). */
  counterparties = $state.raw(new Map<number, IClientProvider>())
  taxDocumentRows = $state.raw<ICashDocumentRow[]>([])
  sellRateOfDay = $state.raw<(day: number) => number>(() => 1000)
  isLoading = $state(true)
  loadError = $state('')

  // The last sell rate (× 1000), own or BCRP, at most a week old; 0 when there is none.
  usdSellRate = $derived(latestSellRate(companyGlobalInfo.exchangeRates, this.bcrpDefaultRates.ratesByMonthKey,
    this.today, EXCHANGE_RATE_MAX_AGE_DAYS))

  constructor() {
    this.bcrpDefaultRates.load(calendarMonthKeys(new Date(), 2))
    this.load()
  }

  private get deltaServices(): GetHandler[] {
    return [
      companyGlobalInfo, this.documents, this.sitesService, this.schedulesService,
      this.expensesService, this.loansService, this.payrollProjection,
    ]
  }

  /** Every source: each delta service paints from the browser's cache, then syncs; the tax rows in parallel. */
  async load() {
    this.isLoading = true
    this.loadError = ''
    try {
      await Promise.all([...this.deltaServices.map((service) => service.fetch()), this.loadTaxDocumentRows()])
      await this.loadCounterparties()
    } catch (loadError) {
      console.error('[receivables-payables] load failed', loadError)
      this.loadError = loadError instanceof Error ? loadError.message : String(loadError)
    } finally {
      this.isLoading = false
    }
  }

  /** Only the clients and suppliers the open documents reference, from the by-IDs cache, not every client of the company. */
  private async loadCounterparties() {
    const { sales, purchaseOrders, expenses, assets } = this.documents
    const counterpartyIDs = [...new Set([
      ...sales.map((sale) => sale.ClientID), ...purchaseOrders.map((order) => order.ProviderID),
      ...expenses.map((expense) => expense.SupplierID), ...assets.map((asset) => asset.SupplierID),
    ].filter((counterpartyID) => counterpartyID > 0))]
    if (counterpartyIDs.length) this.counterparties = await getRecordsByID<IClientProvider>('client-provider-ids', counterpartyIDs)
  }

  /** The cash-documents rows of the closed tax periods, and the SUNAT sell rates their dollar rows restate with. */
  private async loadTaxDocumentRows() {
    const firstDay = taxScanFirstDay(this.today)
    const [frame, sunatRates] = await Promise.all([
      fetchHistoryFrameFiles('cash-documents', 'cash-documents', firstDay, this.today),
      getSunatRateRange(isoDateOf(firstDay - 10), isoDateOf(this.today)).catch((error) => {
        console.warn('[receivables-payables] SUNAT exchange rates unavailable:', error)
        return []
      }),
    ])
    this.sellRateOfDay = sellRateLookup(sunatRates, this.usdSellRate || 1000)
    this.taxDocumentRows = cashDocumentRowsOf(frame.files)
  }

  /** Every open line: the documents, then the commitments dated up to endDay. */
  linesUntil(endDay: number): IOpenLine[] {
    const commitments = calendarCommitmentsOf({
      today: this.today, endDay, company: companyGlobalInfo.company, taxDueCalendars: companyGlobalInfo.taxDueCalendars,
      calendarEvents: companyGlobalInfo.calendarEvents, schedules: this.schedulesService.records,
      scheduledExpenses: this.expensesService.scheduledExpenses, taxPayments: this.expensesService.taxPayments,
      loans: this.loansService.loans, payrollRows: this.payrollProjection.rows,
      taxDocumentRows: this.taxDocumentRows, sellRateOfDay: this.sellRateOfDay,
    })
    return openLinesOf({
      today: this.today, sales: this.documents.sales, purchaseOrders: this.documents.purchaseOrders,
      expenses: this.documents.expenses, assets: this.documents.assets, commitments,
    })
  }
}
