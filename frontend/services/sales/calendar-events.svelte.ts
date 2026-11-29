import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'

// Mirrors backend sales/types/calendar_event.go.
export interface ICalendarEvent {
  ID: number
  // UnixDay
  Date: number
  EventType: number
  Name: string
  // Request flag on save; on read, set from the list the event came in (the global partition 0).
  IsGlobal?: boolean
  ss: number
  upd?: number
}

export const CALENDAR_EVENT_TYPES = [
  { id: 1, name: 'Holiday|Feriado' },
  { id: 2, name: 'Payday|Día de pago' },
  { id: 3, name: 'Gratificación|Gratificación' },
  { id: 4, name: 'Commercial date|Fecha comercial' },
]

// The super-admin (bootstrap user 1) is the only one who may edit the global holidays.
export const SUPER_ADMIN_USER_ID = 1

// The events are read from GET.company-global-info (companyGlobalInfo.calendarEvents): the global
// Peru holidays plus the company's own, merged into one list by date.

/** Creates or updates an event (ss = 0 deletes it) and brings back the delta of `company-global-info`. */
export const postCalendarEvent = (event: ICalendarEvent): Promise<ICalendarEvent> =>
  companyGlobalInfo.writeAndSync('calendar-events', event)
