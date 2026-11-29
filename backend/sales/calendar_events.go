package sales

import (
	"app/core"
	"app/db"
	"app/sales/types"
	"encoding/json"
)

// superAdminUserID is the bootstrap user, the only one who writes the global calendar (see
// grantEveryRouteAccess in main-handlers.go).
const superAdminUserID = int32(1)

// PostCalendarEvents creates, updates or (ss = 0) deletes one event. IsGlobal targets the shared
// partition 0, writable only by the super-admin; anyone else writes their own company's partition.
func PostCalendarEvents(req *core.HandlerArgs) core.HandlerResponse {
	event := types.CalendarEvent{}
	if err := json.Unmarshal([]byte(*req.Body), &event); err != nil {
		return req.MakeErr("Error al deserializar el evento:", err)
	}

	partitionID := req.User.CompanyID
	if event.IsGlobal {
		if req.User.ID != superAdminUserID {
			return req.MakeErr("Solo el super-administrador puede editar los feriados globales.")
		}
		partitionID = types.CalendarGlobalCompanyID
	}
	event.CompanyID = partitionID
	event.UpdatedBy = req.User.ID
	event.Updated = core.SUnixTime()

	if event.Status == 0 {
		if event.ID <= 0 {
			return req.MakeErr("No se puede eliminar un evento que no se ha guardado.")
		}
	} else {
		event.Status = 1
		if err := types.ValidateCalendarEvent(&event); err != nil {
			return req.MakeErr(err)
		}
	}

	events := []types.CalendarEvent{event}
	if event.ID <= 0 {
		if err := db.Insert(&events); err != nil {
			return req.MakeErr("Error al registrar el evento:", err)
		}
		return req.MakeResponse(events[0])
	}

	// An update must hit an event of the same partition: the client's ID is not trusted.
	storedEvents := []types.CalendarEvent{}
	storedQuery := db.Query(&storedEvents)
	storedQuery.Select(storedQuery.ID).CompanyID.Equals(partitionID).ID.Equals(event.ID)
	if err := storedQuery.Exec(); err != nil {
		return req.MakeErr("Error al obtener el evento:", err)
	}
	if len(storedEvents) == 0 {
		return req.MakeErr("El evento no existe.")
	}

	eventTable := db.TableOf[types.CalendarEvent]()
	columnsToUpdate := db.Cols(eventTable.Status, eventTable.Updated, eventTable.UpdatedBy)
	// A delete only changes the status: the event keeps its date, type and name.
	if event.Status != 0 {
		columnsToUpdate = append(columnsToUpdate, eventTable.Date, eventTable.EventType, eventTable.Name)
	}
	if err := db.Update(&events, columnsToUpdate...); err != nil {
		return req.MakeErr("Error al guardar el evento:", err)
	}
	return req.MakeResponse(events[0])
}
