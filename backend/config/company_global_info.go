package config

import (
	accounting "app/accounting/types"
	"app/config/types"
	"app/core"
	"app/db"
	finance "app/finance/types"
	hr "app/hr/types"
	sales "app/sales/types"

	"golang.org/x/sync/errgroup"
)

// GetCompanyGlobalInfo answers, in one request, the small company-wide tables most pages read on
// load: the company itself, its system parameters, its exchange rates, SUNAT's due-date calendar
// and the calendar events (the global Peru holidays and the company's own). Each response key is
// delta-synced with its own cursor; the tables are read in parallel, one database round-trip.
//
// Every user of the company reads it, so the company row goes without its secrets (FormApiKey,
// CulqiConfig): only GET.company-parameters, restricted to "Mi Empresa", sends the full record.
// The companies table has no partition, so it cannot serve a delta: its single row is a replace.
func GetCompanyGlobalInfo(req *core.HandlerArgs) core.HandlerResponse {
	companyID := req.User.CompanyID
	var company *types.Company
	systemParameters := []types.SystemParameters{}
	exchangeRates := []finance.ExchangeRate{}
	taxDueCalendar := []accounting.TaxDueCalendar{}
	globalEvents, companyEvents := []sales.CalendarEvent{}, []sales.CalendarEvent{}

	readGroup := errgroup.Group{}
	readGroup.Go(func() (err error) {
		company, err = getCompanyByID(companyID)
		return err
	})
	readGroup.Go(func() error {
		query := db.Query(&systemParameters)
		query.CompanyID.Equals(companyID).Delta(req.GetDeltaCursor("SystemParameters"))
		return query.Exec()
	})
	readGroup.Go(func() error {
		// Only active rates on a first sync, every status afterwards so deleted months are evicted.
		query := db.Query(&exchangeRates)
		query.CompanyID.Equals(companyID).Delta(req.GetDeltaCursor("ExchangeRates"), 1)
		return query.Exec()
	})
	readGroup.Go(func() error {
		query := db.Query(&taxDueCalendar)
		query.Select().CountryID.Equals(hr.CountryIDPeru).Delta(req.GetDeltaCursor("TaxDueCalendar"))
		return query.Exec()
	})
	readGroup.Go(func() error {
		query := db.Query(&globalEvents)
		query.Select().CompanyID.Equals(sales.CalendarGlobalCompanyID).Delta(req.GetDeltaCursor("GlobalEvents"), int8(1))
		return query.Exec()
	})
	readGroup.Go(func() error {
		query := db.Query(&companyEvents)
		query.Select().CompanyID.Equals(companyID).Delta(req.GetDeltaCursor("CompanyEvents"), int8(1))
		return query.Exec()
	})
	if err := readGroup.Wait(); err != nil {
		return req.MakeErr("Error al obtener la información de la empresa:", err)
	}
	if company == nil {
		return req.MakeErr("No se encontró la empresa.")
	}

	company.FormApiKey = ""
	company.CulqiConfig = types.CulqiConfig{}
	return core.MakeResponse(req, &map[string]any{
		"Company":          core.WithDeltaReplace([]types.Company{*company}),
		"SystemParameters": systemParameters,
		"ExchangeRates":    exchangeRates,
		"TaxDueCalendar":   taxDueCalendar,
		"GlobalEvents":     globalEvents,
		"CompanyEvents":    companyEvents,
	})
}
