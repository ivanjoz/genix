package types

import (
	"app/core"
	"app/db"
	"strings"
	"unicode/utf8"
)

// CalendarEvent is a dated fact the platform or a company keeps: a date that moves sales (holiday,
// payday, gratificación, commercial date — plan/SALES_FORECAST_PLAN.md §10.4) or a tax period's
// SUNAT due dates. Partition CompanyID = 0 is the platform's (the Peru holidays and the tax due
// dates, written only by the SaaS company); every other partition holds that company's own events.
//
// The ID is CalendarEventID(Date, EventType): one event per type and day. The forecast engines
// read a day's events by type only, so a second one of the same type would change nothing.
type CalendarEvent struct {
	db.TableStruct[CalendarEventTable, CalendarEvent]
	CompanyID int32 `cb:"1"`
	ID        int32 `cb:"2"`
	// Date is a UnixDay. A tax due-date event is dated on its tax period's first day.
	Date      int16  `cb:"3"`
	EventType int8   `cb:"4"`
	Name      string `cb:"5"`
	Status    int8   `json:"ss" cb:"ss,6"`
	Updated   int32  `json:"upd" cb:"upd,7"`
	Version   int16  `json:"ver" cb:"ver,8"`
	// Metadata is set only on the delta log records a Delta() read appends.
	Metadata  *string `json:"mdt" cb:"mdt,9"`
	UpdatedBy int32   `cb:"10"`
	// IsGlobal is request-only: the event is written to partition 0, which only the SaaS company may.
	IsGlobal bool `db:"-" cb:"11"`
	// Info carries the data of the event types that need more than a date; nil for the others.
	Info *CalendarEventInfo `cb:"12"`
}

// CalendarEventInfo is the extra data of an event, by type. Only CalendarEventTaxDue uses it today.
type CalendarEventInfo struct {
	// TaxPeriod is the YYMM of the tax period being declared (2601 = January 2026), not of the
	// month it falls due in.
	TaxPeriod int16 `cb:"1"`
	// TaxDueDays are TaxDueColumns UnixDays: one per RUC last digit 0–9, then the buenos
	// contribuyentes / UESP column.
	TaxDueDays []int16 `cb:"2"`
}

type CalendarEventTable struct {
	db.TableStruct[CalendarEventTable, CalendarEvent]
	CompanyID db.Col[*CalendarEventTable, int32]
	ID        db.Col[*CalendarEventTable, int32]
	Date      db.Col[*CalendarEventTable, int16]
	EventType db.Col[*CalendarEventTable, int8]
	Name      db.Col[*CalendarEventTable, string]
	Status    db.Col[*CalendarEventTable, int8]
	Updated   db.Col[*CalendarEventTable, int32]
	Version   db.Col[*CalendarEventTable, int16]
	UpdatedBy db.Col[*CalendarEventTable, int32]
	Info      db.Col[*CalendarEventTable, *CalendarEventInfo]
}

func (e CalendarEventTable) GetSchema() db.TableSchema {
	return db.TableSchema{
		ID:          128,
		Name:        "calendar_event",
		Partition:   e.CompanyID,
		Keys:        db.Cols(e.ID),
		FixedValues: []db.FixedValues{{Col: e.Status, Min: 0, Max: 1}},
		Indexes: []db.Index{
			// Active events, delta-synced per partition: the global one and the company's own.
			{Type: db.TypeDelta, Keys: db.Cols(e.Status)},
		},
	}
}

// The kinds of CalendarEvent.
const (
	CalendarEventHoliday        = int8(1)
	CalendarEventPayday         = int8(2)
	CalendarEventGratificacion  = int8(3)
	CalendarEventCommercialDate = int8(4)
	// CalendarEventTaxDue is a tax period's SUNAT due dates (Info.TaxDueDays). Platform-only, written
	// through POST.tax-due-calendar, and never sent to the forecast engines: they know types 1–4.
	CalendarEventTaxDue = int8(5)
)

// CalendarGlobalCompanyID is the partition of the events every company shares.
const CalendarGlobalCompanyID = int32(0)

// CalendarEventID is the key of the event of a type on a day: 2051805 is day 20518, type 5.
func CalendarEventID(date int16, eventType int8) int32 {
	return int32(date)*100 + int32(eventType)
}

const calendarEventNameMaxLength = 120

// ValidateCalendarEvent checks a sales event (types 1–4) about to be saved active; it trims the
// name in place. Tax due-date events are validated by accounting's ValidateTaxDueDays.
func ValidateCalendarEvent(event *CalendarEvent) error {
	event.Name = strings.TrimSpace(event.Name)
	if event.Date <= 0 {
		return core.Err("El evento debe tener una fecha válida.")
	}
	if event.EventType < CalendarEventHoliday || event.EventType > CalendarEventCommercialDate {
		return core.Err("El tipo de evento no es válido:", event.EventType)
	}
	if event.Name == "" {
		return core.Err("El evento debe tener un nombre.")
	}
	if utf8.RuneCountInString(event.Name) > calendarEventNameMaxLength {
		return core.Err("El nombre del evento no puede superar", calendarEventNameMaxLength, "caracteres.")
	}
	return nil
}
