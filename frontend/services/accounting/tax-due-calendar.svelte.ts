import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts'

// Mirrors backend/accounting/types/tax_due_calendar.go. SUNAT's monthly due-date schedule, shared
// by every company of the country; only the SaaS company writes it (System → Calendario Tributario).
// Read from GET.company-global-info (companyGlobalInfo.taxDueCalendars, newest period first).

export interface ITaxDueCalendar {
  /** YYMM of the tax period declared (not of the month it falls due in). */
  Period: number
  /** 11 UnixDays: RUC last digit 0–9, then buenos contribuyentes / UESP. */
  DueDays: number[]
  ss: number
  upd: number
}

/** Saves the schedules and brings back the delta of `company-global-info`. */
export const postTaxDueCalendar = (calendars: ITaxDueCalendar[]): Promise<ITaxDueCalendar[]> =>
  companyGlobalInfo.writeAndSync('tax-due-calendar', calendars)
