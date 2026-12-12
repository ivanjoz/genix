package types

import (
	"app/core"
)

// SUNAT's due-date schedule for the monthly obligations (IGV, renta pagos a cuenta, PLAME, NRUS
// cuota) of one tax period. RS 281-2022/SUNAT sets every deadline as a business day of the following
// month by the RUC's last digit; SUNAT turns that into calendar dates once a year
// (sunat.gob.pe/orientacion/cronogramas/<year>/cObligacionMensual<year>.html). The dates are
// transcribed from that page, never computed: decreed non-working days move them.
//
// A period's schedule is stored as a platform calendar event (sales CalendarEvent, EventType
// CalendarEventTaxDue, partition 0) written only by the SaaS company (System → Calendario
// Tributario). These are its rules; the table lives in sales/types, which already depends on this
// package.

// TaxDueColumns is the number of due days: RUC last digits 0–9 plus the buenos contribuyentes column.
const TaxDueColumns = 11

// ValidateTaxDueDays checks a schedule about to be saved active: a real period and every deadline
// after the period's last day, since a tax is declared once its month has closed.
func ValidateTaxDueDays(period int16, dueDays []int16) error {
	month := period % 100
	if period < 2001 || month < 1 || month > 12 {
		return core.Err("El periodo", period, "no es válido (formato AAMM).")
	}
	if len(dueDays) != TaxDueColumns {
		return core.Err("El periodo", period, "debe tener", TaxDueColumns,
			"vencimientos (dígitos 0 al 9 y buenos contribuyentes).")
	}
	nextPeriod := period + 1
	if month == 12 {
		nextPeriod = period + 100 - 11
	}
	firstDayAfterPeriod := core.PeriodFirstDay(nextPeriod)
	for column, dueDay := range dueDays {
		if dueDay < firstDayAfterPeriod {
			return core.Err("El vencimiento", column+1, "del periodo", period,
				"debe caer después del cierre del periodo.")
		}
	}
	return nil
}
