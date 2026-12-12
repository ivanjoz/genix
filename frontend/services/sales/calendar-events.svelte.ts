import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'

// Mirrors backend sales/types/calendar_event.go.
export interface ICalendarEvent {
  /** Date * 100 + EventType, assigned by the server: one event per type and day. */
  ID: number
  // UnixDay. A tax due-date event is dated on its tax period's first day.
  Date: number
  EventType: number
  Name: string
  // Request flag on save; on read, set from the list the event came in (the global partition 0).
  IsGlobal?: boolean
  /** The data of the types that need more than a date: only CALENDAR_EVENT_TAX_DUE today. */
  Info?: ICalendarEventInfo
  ss: number
  upd?: number
}

export interface ICalendarEventInfo {
  /** YYMM of the tax period declared (not of the month it falls due in). */
  TaxPeriod: number
  /** 11 UnixDays: RUC last digit 0–9, then buenos contribuyentes / UESP. */
  TaxDueDays: number[]
}

/** The sales event types: the only ones the commercial calendar edits and the forecast engines read. */
export const CALENDAR_EVENT_TYPES = [
  { id: 1, name: 'Holiday|Feriado' },
  { id: 2, name: 'Payday|Día de pago' },
  { id: 3, name: 'Gratificación|Gratificación' },
  { id: 4, name: 'Commercial date|Fecha comercial' },
]

/** A tax period's SUNAT due dates: platform-only, edited in System → Calendario Tributario. */
export const CALENDAR_EVENT_TAX_DUE = 5

// The events are read from GET.company-global-info (companyGlobalInfo.calendarEvents): the global
// Peru holidays plus the company's own, merged into one list by date.

/** Creates or updates an event (ss = 0 deletes it) and brings back the delta of `company-global-info`. */
export const postCalendarEvent = (event: ICalendarEvent): Promise<ICalendarEvent> =>
  companyGlobalInfo.writeAndSync('calendar-events', event)
