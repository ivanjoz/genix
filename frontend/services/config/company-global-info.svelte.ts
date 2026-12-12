import { GetHandler } from '#libs/ui-runtime.svelte.ts'
import type { ICompany, ICompanyCulqi } from '#routes/company/configuration/empresas.svelte.ts'
import type { IExchangeRate } from '#routes/finance/exchange-rate/exchange-rate.ts'
import { CALENDAR_EVENT_TAX_DUE, type ICalendarEvent } from '#services/sales/calendar-events.svelte.ts'

// GET.company-global-info (backend/config/company_global_info.go): the small company-wide tables
// most pages read on load, in one request, each delta-synced with its own cursor. Every user of the
// company reads it, so the company comes without its secrets (FormApiKey, CulqiConfig): only the
// "Mi Empresa" page reads the full record, from GET.company-parameters.

interface ICompanyGlobalInfoResponse {
  Company?: ICompany[]
  ExchangeRates?: IExchangeRate[]
  /** The platform's events: the Peru holidays and SUNAT's tax due dates. */
  GlobalEvents?: ICalendarEvent[]
  CompanyEvents?: ICalendarEvent[]
}

export class CompanyGlobalInfoService extends GetHandler {
  route = 'company-global-info'
  useCache = { min: 5, ver: 2 }

  company = $state({ InvoiceSeries: [], Flags: [], FlagValues: [], CulqiConfig: {} as ICompanyCulqi } as unknown as ICompany)
  /** One record per month (YYMM id), only the active ones. */
  exchangeRates = $state.raw<IExchangeRate[]>([])
  /** SUNAT's schedule (the global tax due-date events), newest period first, only the active ones. */
  taxDueCalendars = $state.raw<ICalendarEvent[]>([])
  /** The global Peru holidays plus the company's own events, by date: the sales event types only,
   * the ones the forecast engines read. A global and a company event of the same type and day share
   * an ID, so a row is told apart by IsGlobal. */
  calendarEvents = $state.raw<ICalendarEvent[]>([])

  private inFlightFetch: Promise<void> | null = null

  handler(result: ICompanyGlobalInfoResponse): void {
    const company = result?.Company?.[0]
    if (company) {
      // Omitted when empty; the configuration panels and the invoicing pages bind into them. A JSON
      // response omits the zero tax setup too (colbin sends it), and the cash flow's taxes do math on it.
      this.company = { ...company, InvoiceSeries: company.InvoiceSeries || [], Flags: company.Flags || [],
        FlagValues: company.FlagValues || [], CulqiConfig: {} as ICompanyCulqi,
        TaxRegime: company.TaxRegime || 0, IncomeTaxPrepaymentRate: company.IncomeTaxPrepaymentRate || 0,
        NrusCategory: company.NrusCategory || 0 }
    }
    this.exchangeRates = (result?.ExchangeRates || []).filter((rate) => rate.ss > 0)
    // The tax due dates share the global partition with the holidays but never reach the forecast
    // engines, which know only the sales types (1–4).
    const isTaxDue = (event: ICalendarEvent) => event.EventType === CALENDAR_EVENT_TAX_DUE
    this.taxDueCalendars = (result?.GlobalEvents || []).filter((event) => isTaxDue(event) && event.ss > 0)
      .sort((left, right) => right.Date - left.Date)
    const globalEvents = (result?.GlobalEvents || []).filter((event) => !isTaxDue(event))
      .map((event) => ({ ...event, IsGlobal: true }))
    const companyEvents = (result?.CompanyEvents || []).map((event) => ({ ...event, IsGlobal: false }))
    this.calendarEvents = [...globalEvents, ...companyEvents].sort((left, right) => left.Date - right.Date)
  }

  /** Several components of a page ask for it at once: they share one request. */
  fetch(): Promise<void> {
    this.inFlightFetch ??= super.fetch().finally(() => { this.inFlightFetch = null })
    return this.inFlightFetch
  }
}

/** The one instance every page reads: the route is cached for 5 minutes. */
export const companyGlobalInfo = new CompanyGlobalInfoService()
