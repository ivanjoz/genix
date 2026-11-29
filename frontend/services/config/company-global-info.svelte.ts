import { GetHandler } from '#libs/ui-runtime.svelte.ts'
import type { ICompany, ICompanyCulqi } from '#routes/company/configuration/empresas.svelte.ts'
import type { IExchangeRate } from '#routes/finance/exchange-rate/exchange-rate.ts'
import type { ITaxDueCalendar } from '#services/accounting/tax-due-calendar.svelte.ts'
import type { ISystemParameter } from '#services/services/system-parameters.svelte.ts'
import type { ICalendarEvent } from '#services/sales/calendar-events.svelte.ts'

// GET.company-global-info (backend/config/company_global_info.go): the small company-wide tables
// most pages read on load, in one request, each delta-synced with its own cursor. Every user of the
// company reads it, so the company comes without its secrets (FormApiKey, CulqiConfig): only the
// "Mi Empresa" page reads the full record, from GET.company-parameters.

interface ICompanyGlobalInfoResponse {
  Company?: ICompany[]
  SystemParameters?: ISystemParameter[]
  ExchangeRates?: IExchangeRate[]
  TaxDueCalendar?: ITaxDueCalendar[]
  GlobalEvents?: ICalendarEvent[]
  CompanyEvents?: ICalendarEvent[]
}

export class CompanyGlobalInfoService extends GetHandler {
  route = 'company-global-info'
  useCache = { min: 5, ver: 1 }
  keysIDs = { TaxDueCalendar: 'Period' }

  company = $state({ InvoiceSeries: [], Flags: [], FlagValues: [], CulqiConfig: {} as ICompanyCulqi } as unknown as ICompany)
  systemParameters = $state.raw<ISystemParameter[]>([])
  systemParametersMap = $state.raw(new Map<number, ISystemParameter>())
  /** One record per month (YYMM id), only the active ones. */
  exchangeRates = $state.raw<IExchangeRate[]>([])
  /** SUNAT's schedule, newest period first, only the active ones. */
  taxDueCalendars = $state.raw<ITaxDueCalendar[]>([])
  /** The global Peru holidays plus the company's own events, by date. Their IDs can collide, so a
   * row is told apart by IsGlobal. */
  calendarEvents = $state.raw<ICalendarEvent[]>([])

  private inFlightFetch: Promise<void> | null = null

  handler(result: ICompanyGlobalInfoResponse): void {
    const company = result?.Company?.[0]
    if (company) {
      // Omitted when empty; the configuration panels and the invoicing pages bind into them.
      this.company = { ...company, InvoiceSeries: company.InvoiceSeries || [], Flags: company.Flags || [],
        FlagValues: company.FlagValues || [], CulqiConfig: {} as ICompanyCulqi }
    }
    this.systemParameters = result?.SystemParameters || []
    this.systemParametersMap = new Map(this.systemParameters.map((parameter) => [parameter.ID, parameter]))
    this.exchangeRates = (result?.ExchangeRates || []).filter((rate) => rate.ss > 0)
    this.taxDueCalendars = (result?.TaxDueCalendar || []).filter((calendar) => calendar.ss > 0)
      .sort((left, right) => right.Period - left.Period)
    const globalEvents = (result?.GlobalEvents || []).map((event) => ({ ...event, IsGlobal: true }))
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
