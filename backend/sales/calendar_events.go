package sales

import (
	"app/core"
	"app/db"
	"app/sales/types"
	"encoding/json"
)

// PostCalendarEvents creates, updates or (ss = 0) deletes one sales event (types 1–4). IsGlobal
// targets the platform partition 0, writable only by the SaaS company; anyone else writes their own
// company's partition. The tax due dates of partition 0 are written by POST.tax-due-calendar.
//
// The ID is CalendarEventID(Date, EventType), so an event moved to another day or type changes ID:
// the new one is written and the old one deleted in the same transaction. Saving onto a day that
// already has an active event of that type is refused rather than overwriting it.
func PostCalendarEvents(req *core.HandlerArgs) core.HandlerResponse {
	event := types.CalendarEvent{}
	if err := json.Unmarshal([]byte(*req.Body), &event); err != nil {
		return req.MakeErr("Error al deserializar el evento:", err)
	}

	partitionID := req.User.CompanyID
	if event.IsGlobal {
		if req.User.CompanyID != core.SaasCompanyID {
			return req.MakeErr("Solo la empresa administradora de la plataforma puede editar los feriados globales.")
		}
		partitionID = types.CalendarGlobalCompanyID
	}
	event.CompanyID, event.UpdatedBy, event.Updated, event.Info = partitionID, req.User.ID, core.SUnixTime(), nil

	previousID := event.ID
	if event.Status == 0 {
		if previousID <= 0 {
			return req.MakeErr("No se puede eliminar un evento que no se ha guardado.")
		}
	} else {
		event.Status = 1
		if err := types.ValidateCalendarEvent(&event); err != nil {
			return req.MakeErr(err)
		}
		event.ID = types.CalendarEventID(event.Date, event.EventType)
	}
	isMove := previousID > 0 && previousID != event.ID

	eventTable := db.TableOf[types.CalendarEvent]()
	statusColumns := db.Cols(eventTable.Status, eventTable.Updated, eventTable.UpdatedBy)
	err := db.RunTransaction(func(transaction *db.Transaction) error {
		storedEvents := []types.CalendarEvent{{CompanyID: partitionID, ID: event.ID}}
		if isMove {
			storedEvents = append(storedEvents, types.CalendarEvent{CompanyID: partitionID, ID: previousID})
		}
		if err := db.LockByKeys(transaction, &storedEvents); err != nil {
			return core.Err("Error al obtener el evento:", err)
		}
		storedByID := map[int32]types.CalendarEvent{}
		for _, stored := range storedEvents {
			storedByID[stored.ID] = stored
		}

		// An edit or a delete must hit a sales event of this partition: the client's ID is not trusted.
		if previousID > 0 {
			previous, found := storedByID[previousID]
			if !found {
				return core.Err("El evento no existe.")
			}
			if previous.EventType == types.CalendarEventTaxDue {
				return core.Err("Los vencimientos tributarios se editan en Calendario Tributario.")
			}
		}
		if event.Status == 0 {
			return db.UpdateIn(transaction, &[]types.CalendarEvent{event}, statusColumns...)
		}
		if target, found := storedByID[event.ID]; found && target.Status > 0 && event.ID != previousID {
			return core.Err("Ya existe un evento de ese tipo en esa fecha:", target.Name)
		}

		if err := db.UpsertIn(transaction, &[]types.CalendarEvent{event}); err != nil {
			return core.Err("Error al guardar el evento:", err)
		}
		if isMove {
			movedFrom := types.CalendarEvent{CompanyID: partitionID, ID: previousID, Updated: event.Updated, UpdatedBy: event.UpdatedBy}
			return db.UpdateIn(transaction, &[]types.CalendarEvent{movedFrom}, statusColumns...)
		}
		return nil
	})
	if err != nil {
		return req.MakeErr(err)
	}
	return req.MakeResponse(event)
}
