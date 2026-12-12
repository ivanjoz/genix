import type { FrameFileRows } from '@genix/ui/cache'
import { getSunatRateRange } from '@ivanjoz/public-business-data'
import { Env } from '#core/env.ts'
import { todayUnixDay } from '#libs/helpers.ts'
import type { GetHandler } from '#libs/ui-runtime.svelte.ts'
import { WarehousesService } from '#routes/business/branches-warehouses/branches-warehouses.svelte.ts'
import { CajasService } from '#routes/finance/cash-banks/cajas.svelte.ts'
import { EXCHANGE_RATE_MAX_AGE_DAYS, calendarMonthKeys, latestSellRate } from '#routes/finance/exchange-rate/exchange-rate.ts'
import { BcrpDefaultRates } from '#routes/finance/exchange-rate/exchange-rate.svelte.ts'
import { ExpensesScheduledService } from '#routes/finance/expenses/expenses.svelte.ts'
import { formatTime } from '#libs/helpers.ts'
import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'
import { ClientProviderService, ClientProviderType } from '#services/crm/client-provider.svelte.ts'
import {
  CashFlowEntriesService, CashFlowExpensesService, fetchClientDebtFiles, fetchHistoryFrameFiles, getCashDocumentsDay,
  ManualCashMovementsService, PayrollCashProjectionService, readCachedClientDebtFiles, readCachedHistoryFrameFiles,
  type ICashDocumentDetail, type ICashFlowCommitment, type ICashFlowOldPayable, type ICashFlowServerWarning, type ICashFlowTaxOutlook,
} from '#services/finance/cash-flow.svelte.ts'
import { LoansService } from '#services/finance/loans.svelte.ts'
import { SalesPlanningService } from '#services/sales/sales-plan.svelte.ts'
import { ProductsService } from '#services/production/products.svelte.ts'
import { ProductStockSimpleService } from '#routes/logistics/products-stock/stock-movement.ts'
import { productAverageCosts } from '#core/stock-cost.ts'
import { plannedDailyUnits, salesPlanPullOf } from '#core/sales-plan.ts'
import { unitPriceInSoles } from '#routes/sales/sales-forecast/sales-forecast.ts'
import { CASH_FLOW_LAYER_KNOWN, CASH_FLOW_YEAR_DAYS, toPEN, type ICashFlowCell } from './cash-flow.ts'
import {
  cashDocumentRowsOf, clientCreditDaysWarning, closedPeriodTaxes, closedTaxCommitments, documentsOfItems, documentWarnings,
  DOCUMENT_WINDOW_DAYS, drilldownSelections, firstScanPeriod, KIND_SALE_OPEN, knownDocuments, oldPayableCommitments, salesTaxRatioOf,
  scanWarningRecords, sellRateLookup, splitTaxPeriods, taxPeriodBases, type ICashDocumentRow, type ITaxPeriodBase,
} from './cash-flow-documents.ts'
import { buildCommitments, manualMovementPeriods, oldPayablesOf } from './cash-flow-commitments.ts'
import {
  buildCashFlowSeries, buildDelayCurves, cashFlowWindowOf, clipSeries, clipWindowToFirstSale, costOfSalesOf, costWarnings, DELAY_CURVE_DAYS,
  forecastFlows, forecastTaxes, forecastWarnings, MIN_ENGINE_HISTORY_DAYS, packEngineRequest, PLAN_RECENT_SALES_DAYS,
  pullSalesForecastTowardPlan, recentProductSalesOf, restockRatiosOf, silenceWarnings,
  type ICashFlowSeriesBuild, type ICostOfSales, type IDelayCurves, type IEngineForecast, type IEngineSilence, type IEngineWorkerAnswer, type IRecentProductSales,
} from './cash-flow-forecast.ts'

const isoDateOf = (unixDay: number) => new Date(unixDay * 86400000).toISOString().slice(0, 10)

// SUnixTime = (unix − 1e9) / 2.
const unixDayOfSUnixTime = (sunixTime: number) => Math.floor((sunixTime * 2 + 1e9) / 86400)

const NO_TAX_OUTLOOK: ICashFlowTaxOutlook = { Rules: { ChargesIgv: false, IncomeTaxRate: 0, NrusQuota: 0 }, Periods: [] }

type ISunatRates = Awaited<ReturnType<typeof getSunatRateRange>>

/** What a fit answers: the forecast, and the series it forecasts through days that recorded nothing. */
interface IEngineRun {
  forecast: IEngineForecast
  silences: IEngineSilence[]
}

/**
 * What the page draws, computed from one consistent set of sources and published whole: the page
 * never shows a figure computed while another source was still loading.
 */
export interface ICashFlowReport {
  /** The Known and Scheduled layers. Overdue ones are dated today: the grid shows them as Overdue. */
  commitments: ICashFlowCommitment[]
  /** The Forecast layer: the forecast documents as cash, then the taxes of the open and future periods. */
  forecastCommitments: ICashFlowCommitment[]
  /** The rule, document and forecast warnings; the page adds its own. */
  warnings: ICashFlowServerWarning[]
  /** The last 12 months' sales at today's cost: the report's average margin and the forecast's restock. */
  costOfSales: ICostOfSales | null
}

// The history frames the report computes from: read from the browser's cache or from the server.
interface ICashFlowFrames {
  /** cash-documents from the company's first day: the payables older than the window are owed today. */
  documentFiles: FrameFileRows[]
  delayFiles: FrameFileRows[]
  debtFiles: FrameFileRows[]
  saleFiles: FrameFileRows[]
}

// The open documents of the cash-documents frame, the closed periods' taxes and their warnings, plus
// what the open periods' forecast taxes start from.
interface ICashFlowDocuments {
  commitments: ICashFlowCommitment[]
  warnings: ICashFlowServerWarning[]
  openTaxBases: ITaxPeriodBase[]
  salesTaxRatio: number
  creditCarried: number
}

// The cash flow page's state. Every source is a delta table or a frame, cached in the browser; the
// page computes the rest (plan/CASH_FLOW_TABULAR_PLAN.md): the rule commitments (recurring bills, loans,
// the stored payroll projection, the tax periods), the open documents and their taxes from the
// cash-documents frame, the planned entries, the registers, the sites, the dollar rate the forecast
// restates with, and the Forecast layer from the history frames.
export class CashFlowState {
  today = todayUnixDay()
  cashBanksService = new CajasService()
  sitesService = new WarehousesService()
  entriesService = new CashFlowEntriesService()
  bcrpDefaultRates = new BcrpDefaultRates()
  clientsService = new ClientProviderService(ClientProviderType.CLIENT)
  // The sales plan bends the forecast sales toward it (plan/CASH_FLOW_FORECAST_PLAN.md §17).
  salesPlans = new SalesPlanningService()
  products = new ProductsService()
  // Today's average cost of each product: the cost of sales and what restocking it costs.
  stockRows = new ProductStockSimpleService()
  schedulesService = new ExpensesScheduledService()
  expensesService = new CashFlowExpensesService()
  loansService = new LoansService()
  payrollProjection = new PayrollCashProjectionService()
  manualMovements = new ManualCashMovementsService(manualMovementPeriods(this.today))

  /** Null until the first complete computation: the page shows "Loading..." instead of partial figures. */
  report = $state.raw<ICashFlowReport | null>(null)
  /** A load is running: with a report shown, it is being computed again with the server's changes. */
  isLoading = $state(false)
  loadError = $state('')

  // The last sell rate (× 1000), own or BCRP, at most a week old; 0 when there is none.
  usdSellRate = $derived(latestSellRate(companyGlobalInfo.exchangeRates, this.bcrpDefaultRates.ratesByMonthKey,
    this.today, EXCHANGE_RATE_MAX_AGE_DAYS))

  private worker: Worker | undefined
  private fitRunID = 0
  private pendingFits = new Map<number, { resolve: (engineRun: IEngineRun) => void, reject: (error: Error) => void }>()
  private loadID = 0

  constructor() {
    this.bcrpDefaultRates.load(calendarMonthKeys(new Date(), 2))
    this.load()
  }

  // Every delta-cached source of the report; the page waits for all of them in each phase.
  private get deltaServices(): GetHandler[] {
    return [
      companyGlobalInfo, this.cashBanksService, this.sitesService, this.entriesService, this.clientsService, this.salesPlans,
      this.products, this.stockRows, this.schedulesService, this.expensesService, this.loansService, this.payrollProjection,
      this.manualMovements,
    ]
  }

  // isReady counts the responses merged into a service, whoever asked for them (CajasService also
  // fetches on its own): a different total means the sources changed since a computation began.
  private readyTicks(): number {
    return this.deltaServices.reduce((total, service) => total + service.isReady, 0)
  }

  /**
   * The delta-cache pattern over every source: first what the browser holds (no network), computed
   * and shown whole; then the server's changes, computed again only if a source changed. When any
   * source was never synced the first pass is skipped and the page waits for the server.
   */
  async load() {
    const loadID = ++this.loadID
    this.isLoading = true
    this.loadError = ''
    // The library keeps the rates in IndexedDB: read once, both passes restate with them.
    const sunatRatesRead = getSunatRateRange(isoDateOf(this.today - DOCUMENT_WINDOW_DAYS - 130), isoDateOf(this.today)).catch((error) => {
      console.warn('[cash-flow] SUNAT exchange rates unavailable:', error)
      return [] as ISunatRates
    })
    try {
      const servicesHaveCache = (await Promise.all(this.deltaServices.map((service) => service.readCache()))).every(Boolean)
      const cachedFrames = servicesHaveCache ? await this.readCachedFrames() : null
      let cachedReadyTicks = -1
      if (cachedFrames) {
        cachedReadyTicks = this.readyTicks()
        const cachedReport = await this.computeReport(cachedFrames, await sunatRatesRead)
        if (loadID !== this.loadID) return
        this.report = cachedReport
        console.debug('[cash-flow] report computed from the cache')
      }

      await Promise.all(this.deltaServices.map((service) => service.syncChanges()))
      const synced = await this.fetchFrames()
      if (cachedFrames && !synced.hasChanges && this.readyTicks() === cachedReadyTicks) {
        console.debug('[cash-flow] no changes on the server: the cached report stands')
        return
      }
      const syncedReport = await this.computeReport(synced.frames, await sunatRatesRead)
      if (loadID !== this.loadID) return
      this.report = syncedReport
      console.debug('[cash-flow] report computed from the server sync')
    } catch (loadError) {
      if (loadID !== this.loadID) return
      console.error('[cash-flow] load failed', loadError)
      this.loadError = loadError instanceof Error ? loadError.message : String(loadError)
    } finally {
      if (loadID === this.loadID) this.isLoading = false
    }
  }

  /** The frames' day ranges. cash-documents starts at the company's first day: older payables are owed today. */
  private frameRanges() {
    const window = cashFlowWindowOf(this.today)
    const firstDocumentsDay = Math.min(this.today - DOCUMENT_WINDOW_DAYS, unixDayOfSUnixTime(companyGlobalInfo.company.Created))
    return {
      documents: { from: firstDocumentsDay, to: this.today },
      delay: { from: this.today - DELAY_CURVE_DAYS, to: window.lastDay },
      sales: { from: window.startDay, to: window.lastDay },
    }
  }

  /** The frames as the browser holds them; null when one of them was never read. */
  private async readCachedFrames(): Promise<ICashFlowFrames | null> {
    const ranges = this.frameRanges()
    const [documentFiles, delayFiles, debtFiles, saleFiles] = await Promise.all([
      readCachedHistoryFrameFiles('cash-documents', 'cash-documents', ranges.documents.from, ranges.documents.to),
      readCachedHistoryFrameFiles('cash-delay', 'cash-delay', ranges.delay.from, ranges.delay.to),
      readCachedClientDebtFiles(),
      readCachedHistoryFrameFiles('sale-summary', 'sale-summary', ranges.sales.from, ranges.sales.to),
    ])
    if (!documentFiles || !delayFiles || !debtFiles || !saleFiles) return null
    return { documentFiles, delayFiles, debtFiles, saleFiles }
  }

  /** The frames from the server: only the files that changed travel. */
  private async fetchFrames(): Promise<{ frames: ICashFlowFrames, hasChanges: boolean }> {
    const ranges = this.frameRanges()
    const [documents, delay, debt, sales] = await Promise.all([
      fetchHistoryFrameFiles('cash-documents', 'cash-documents', ranges.documents.from, ranges.documents.to),
      fetchHistoryFrameFiles('cash-delay', 'cash-delay', ranges.delay.from, ranges.delay.to),
      fetchClientDebtFiles(),
      fetchHistoryFrameFiles('sale-summary', 'sale-summary', ranges.sales.from, ranges.sales.to),
    ])
    return {
      frames: { documentFiles: documents.files, delayFiles: delay.files, debtFiles: debt.files, saleFiles: sales.files },
      hasChanges: documents.hasChanges || delay.hasChanges || debt.hasChanges || sales.hasChanges,
    }
  }

  /**
   * The whole report from the services' current records and the given frames: the rule commitments,
   * the open documents and their taxes, then the engine forecasts from the same rows.
   */
  private async computeReport(frames: ICashFlowFrames, sunatRates: ISunatRates): Promise<ICashFlowReport> {
    const built = buildCommitments({
      today: this.today, endDay: this.today + CASH_FLOW_YEAR_DAYS, company: companyGlobalInfo.company,
      taxDueCalendars: companyGlobalInfo.taxDueCalendars, calendarEvents: companyGlobalInfo.calendarEvents,
      schedules: this.schedulesService.records, scheduledExpenses: this.expensesService.scheduledExpenses,
      taxPayments: this.expensesService.taxPayments, loans: this.loansService.loans, payrollRows: this.payrollProjection.rows,
      manualMovements: this.manualMovements.movements,
    })

    const window = cashFlowWindowOf(this.today)
    const firstDocumentDay = this.today - DOCUMENT_WINDOW_DAYS
    const firstRecentSaleDay = window.lastDay - PLAN_RECENT_SALES_DAYS + 1
    const recentProductSales = recentProductSalesOf(frames.saleFiles.filter((file) => (file.keys[0] as number) >= firstRecentSaleDay), PLAN_RECENT_SALES_DAYS)
    const unitCostOfProduct = productAverageCosts(this.stockRows.records)
    const costOfSales = costOfSalesOf(frames.saleFiles, unitCostOfProduct, (productID) => this.products.recordsMap.get(productID)?.TaxGroup || 0)
    // Dollar documents are restated at SUNAT's sell rate of their comprobante's day, as the taxes are.
    const sellRateOfDay = sellRateLookup(sunatRates, this.usdSellRate || 1000)
    const allRows = cashDocumentRowsOf(frames.documentFiles)
    const rows = allRows.filter((row) => row.date >= firstDocumentDay)
    const documents = this.documentsOf(rows, oldPayablesOf(allRows, this.today), frames.debtFiles, sellRateOfDay, built.taxOutlook)

    const seriesBuild = buildCashFlowSeries(rows, window, sellRateOfDay)
    const delayCurves = buildDelayCurves(frames.delayFiles, this.cashBanksService.Cajas, this.usdSellRate || 1000, this.today - DELAY_CURVE_DAYS)
    const salesWindow = clipWindowToFirstSale(window, seriesBuild.firstSaleDay ?? window.lastDay + 1)
    const productName = (productID: number) => this.products.recordsMap.get(productID)?.Name || `#${productID}`
    const plannedProductIDs = [...plannedDailyUnits(this.salesPlans.plans, this.salesPlans.curvesMap, this.today + 1, CASH_FLOW_YEAR_DAYS).keys()]
    const siteName = (siteID: number) => this.sitesService.SedesMap.get(siteID)?.Name || (siteID ? `#${siteID}` : 'Empresa')
    // Too little sales history for the engine: the Forecast layer then holds only the taxes.
    const hasEngineHistory = salesWindow.lastDay - salesWindow.startDay + 1 >= MIN_ENGINE_HISTORY_DAYS
    const engineRun = hasEngineHistory
      ? await this.fitEngine(clipSeries(seriesBuild.series, window, salesWindow), salesWindow)
      : null
    const forecastWarningList = [
      ...forecastWarnings({
        window: salesWindow, firstSaleDayBySite: seriesBuild.firstSaleDayBySite, series: seriesBuild.series, curves: delayCurves, siteName,
      }),
      ...silenceWarnings(engineRun?.silences || [], salesWindow.lastDay, siteName, (unixDay) => formatTime(unixDay, 'd-m-Y') as string),
      ...costWarnings(costOfSales, unitCostOfProduct, plannedProductIDs, productName),
    ]

    return {
      commitments: [...built.commitments, ...documents.commitments],
      forecastCommitments: this.forecastCommitmentsOf(engineRun?.forecast || null, seriesBuild, delayCurves, costOfSales, recentProductSales,
        built.taxOutlook, documents),
      warnings: [...built.warnings, ...documents.warnings, ...forecastWarningList],
      costOfSales,
    }
  }

  /** Fits the engine off the main thread; each run answers its own runID. */
  private fitEngine(series: ICashFlowSeriesBuild['series'], window: ReturnType<typeof cashFlowWindowOf>): Promise<IEngineRun> {
    const runID = ++this.fitRunID
    if (!this.worker) {
      this.worker = new Worker(new URL('./cash-flow.worker.ts', import.meta.url), { type: 'module', name: 'cash-flow' })
      this.worker.onmessage = (event: MessageEvent<IEngineWorkerAnswer>) => {
        const answer = event.data
        const pendingFit = this.pendingFits.get(answer.runID)
        if (!pendingFit) return
        this.pendingFits.delete(answer.runID)
        if ('error' in answer) pendingFit.reject(new Error(`Forecast failed: ${answer.error}`))
        else pendingFit.resolve({ forecast: answer.forecast, silences: answer.silences })
      }
    }
    const calendarEvents = companyGlobalInfo.calendarEvents.filter((event) => event.ss > 0)
    const request = packEngineRequest(runID, `c${Env.getCompanyID()}`, series, window, CASH_FLOW_YEAR_DAYS + 1, calendarEvents)
    const fitted = new Promise<IEngineRun>((resolve, reject) => this.pendingFits.set(runID, { resolve, reject }))
    this.worker.postMessage(request, [
      request.calendarDays.buffer, request.calendarTypes.buffer, request.siteIDs.buffer, request.productIDs.buffer,
      request.categoryIDs.buffer, request.values.buffer,
    ])
    return fitted
  }

  /**
   * The frame's open documents as the Known layer, the closed periods' taxes, and the document
   * warnings (counts and amounts per document day and site: the frame keeps no documents). The
   * payables older than the window are owed today.
   */
  private documentsOf(rows: ICashDocumentRow[], oldPayables: ICashFlowOldPayable[], debtFiles: FrameFileRows[],
    sellRateOfDay: (day: number) => number, taxOutlook: ICashFlowTaxOutlook | null): ICashFlowDocuments {
    const outlook = taxOutlook || NO_TAX_OUTLOOK
    const known = knownDocuments(rows, this.today, sellRateOfDay)
    const { closed, open } = splitTaxPeriods(taxPeriodBases(rows, outlook, sellRateOfDay), this.today)
    const { dues, creditCarried } = closedPeriodTaxes(closed, outlook.Rules)
    const closedTaxes = closedTaxCommitments(dues, this.today)

    const warningRecords = known.warningRecords
    for (const [code, records] of scanWarningRecords(rows, firstScanPeriod(outlook, this.today), sellRateOfDay)) warningRecords.set(code, records)
    const siteName = (siteID: number) => this.sitesService.SedesMap.get(siteID)?.Name || (siteID ? `#${siteID}` : 'Empresa')
    const warnings = documentWarnings(warningRecords, (date, siteID) => `${formatTime(date, 'd-m-Y')} · ${siteName(siteID)}`)
    if (closedTaxes.unpaid.length) {
      warnings.push({ Code: 'tax-period-unpaid', AmountAtStakePEN: closedTaxes.unpaidAmount, Records: closedTaxes.unpaid, RecordCount: closedTaxes.unpaid.length })
    }
    const oldPayablesLocal = oldPayables.reduce((total, oldPayable) =>
      total + oldPayable.Local + Math.round(oldPayable.Dollars * (this.usdSellRate || 1000) / 1000), 0)
    if (oldPayablesLocal > 0) warnings.push({ Code: 'payables-before-window', AmountAtStakePEN: oldPayablesLocal, Records: [], RecordCount: 1 })

    return {
      commitments: [...known.commitments, ...oldPayableCommitments(oldPayables, this.today), ...closedTaxes.commitments],
      warnings: [...warnings, ...clientCreditDaysWarning(debtFiles, this.clientsService.recordsMap)],
      openTaxBases: open, salesTaxRatio: salesTaxRatioOf(closed), creditCarried,
    }
  }

  /**
   * The documents behind a cell's frame items (GET.cash-documents-day, one call per Kind and purpose),
   * each in place of the items it stands for; the cell's other items stay as they are.
   */
  async drilldownItems(items: ICashFlowCell['items'], siteID: number | undefined): Promise<ICashFlowCell['items']> {
    const selections = drilldownSelections(items)
    if (selections.length === 0) return items
    const documentItems: ICashFlowCell['items'] = []
    for (const selection of selections) {
      const answer = await getCashDocumentsDay(selection.kind, selection.purpose, selection.dates, siteID)
      const documents = documentsOfItems(items, selection, answer || [])
      const sign = selection.kind === KIND_SALE_OPEN ? 1 : -1
      documentItems.push(...documents.map((document: ICashDocumentDetail) => ({
        label: document.Label, date: document.Date, dueDate: document.DueDate, layer: CASH_FLOW_LAYER_KNOWN,
        amountPEN: sign * toPEN(document.Amount, document.CurrencyType, this.usdSellRate || 1000),
      })))
    }
    return [...items.filter((item) => !item.kind), ...documentItems]
  }

  /** The forecast documents as cash, then the taxes of the open and future periods on top. */
  private forecastCommitmentsOf(engineForecast: IEngineForecast | null, seriesBuild: ICashFlowSeriesBuild, delayCurves: IDelayCurves,
    costOfSales: ICostOfSales | null, recentProductSales: IRecentProductSales, taxOutlook: ICashFlowTaxOutlook | null,
    documents: ICashFlowDocuments): ICashFlowCommitment[] {
    const endDay = this.today + CASH_FLOW_YEAR_DAYS - 1
    const pulledForecast = engineForecast && this.pulledTowardSalesPlan(engineForecast, recentProductSales)
    const flows = pulledForecast
      ? forecastFlows(pulledForecast, delayCurves, this.today, endDay,
        costOfSales ? restockRatiosOf(costOfSales, seriesBuild.restockShares, seriesBuild.restockTaxRatio) : [])
      : { commitments: [], salesByDay: new Map<number, number>(), spendingByDay: new Map<number, number>() }
    const taxes = taxOutlook
      ? forecastTaxes({
        rules: taxOutlook.Rules, openBases: documents.openTaxBases, salesTaxRatio: documents.salesTaxRatio,
        creditCarried: documents.creditCarried, salesByDay: flows.salesByDay, spendingByDay: flows.spendingByDay,
        purchaseTaxRatio: seriesBuild.purchaseTaxRatio,
      })
      : []
    return [...flows.commitments, ...taxes]
  }

  /** The engine's sales bent toward the sales plan, by the pull the company set in its flags. */
  private pulledTowardSalesPlan(engineForecast: IEngineForecast, recentProductSales: IRecentProductSales): IEngineForecast {
    const plannedUnitsByProduct = plannedDailyUnits(this.salesPlans.plans, this.salesPlans.curvesMap, engineForecast.firstDay, engineForecast.horizon)
    const listPriceOf = (productID: number) => {
      const product = this.products.recordsMap.get(productID)
      return product ? unitPriceInSoles(product, this.usdSellRate) : undefined
    }
    const pull = salesPlanPullOf(companyGlobalInfo.company.FlagValues)
    return pullSalesForecastTowardPlan(engineForecast, plannedUnitsByProduct, recentProductSales, listPriceOf, pull)
  }

  destroy() {
    this.worker?.terminate()
  }
}
