import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'
import type { ICalendarEvent } from '#services/sales/calendar-events.svelte.ts'

// SUNAT's monthly due-date schedule, shared by every company; only the SaaS company writes it
// (System → Calendario Tributario). Each period is a platform calendar event (EventType
// CALENDAR_EVENT_TAX_DUE, Info.TaxPeriod / Info.TaxDueDays) read from GET.company-global-info
// (companyGlobalInfo.taxDueCalendars, newest period first). The server sets its Date and ID.

/** Saves the schedules and brings back the delta of `company-global-info`. */
export const postTaxDueCalendar = (events: ICalendarEvent[]): Promise<ICalendarEvent[]> =>
  companyGlobalInfo.writeAndSync('tax-due-calendar', events)
