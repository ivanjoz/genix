package accounting

import (
	"app/accounting/types"
	"app/core"
	"app/db"
	sales "app/sales/types"
	"encoding/json"
)

// PostTaxDueCalendar saves the SUNAT schedules of one or more tax periods (SaaS only, see
// saasOnlyRoutes) as platform calendar events: partition 0, EventType CalendarEventTaxDue, dated on
// the period's first day. The ID derives from that date, so a period saved again overwrites its
// event; Status 0 deletes it.
func PostTaxDueCalendar(req *core.HandlerArgs) core.HandlerResponse {
	events := []sales.CalendarEvent{}
	if err := json.Unmarshal([]byte(*req.Body), &events); err != nil {
		return req.MakeErr("Error al deserializar el body:", err)
	}
	if len(events) == 0 {
		return req.MakeErr("No se enviaron periodos.")
	}
	now := core.SUnixTime()
	for index := range events {
		event := &events[index]
		if event.Info == nil {
			return req.MakeErr("El vencimiento tributario no tiene periodo.")
		}
		if event.Status != 0 {
			if err := types.ValidateTaxDueDays(event.Info.TaxPeriod, event.Info.TaxDueDays); err != nil {
				return req.MakeErr(err)
			}
			event.Status = 1
		}
		event.CompanyID, event.EventType = sales.CalendarGlobalCompanyID, sales.CalendarEventTaxDue
		event.Date = core.PeriodFirstDay(event.Info.TaxPeriod)
		event.ID = sales.CalendarEventID(event.Date, event.EventType)
		event.Updated, event.UpdatedBy = now, req.User.ID
	}
	if err := db.Upsert(&events); err != nil {
		return req.MakeErr("Error al guardar el calendario tributario:", err)
	}
	return req.MakeResponse(events)
}
