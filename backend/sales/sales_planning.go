package sales

import (
	"app/core"
	"app/db"
	"app/sales/types"
	"encoding/json"

	"golang.org/x/sync/errgroup"
)

// GetSalesPlanning answers the sales plans and the seasonality curves they are spread with: every
// page that reads one reads the other. Each table is delta-synced with its own cursor, read in
// parallel. Delta() keeps only active rows on a first sync and every status afterwards, so the
// client can evict deleted ones.
func GetSalesPlanning(req *core.HandlerArgs) core.HandlerResponse {
	salesPlanning, seasonalityCurves := []types.SalesPlanning{}, []types.SeasonalityCurve{}
	readGroup := errgroup.Group{}
	readGroup.Go(func() error {
		query := db.Query(&salesPlanning)
		query.CompanyID.Equals(req.User.CompanyID).Delta(req.GetDeltaCursor("SalesPlanning"), 1)
		return query.Exec()
	})
	readGroup.Go(func() error {
		query := db.Query(&seasonalityCurves)
		query.CompanyID.Equals(req.User.CompanyID).Delta(req.GetDeltaCursor("SeasonalityCurves"), 1)
		return query.Exec()
	})
	if err := readGroup.Wait(); err != nil {
		return req.MakeErr("Error al obtener la planificación de ventas:", err)
	}
	return core.MakeResponse(req, &map[string]any{"SalesPlanning": salesPlanning, "SeasonalityCurves": seasonalityCurves})
}

func PostSalesPlanning(req *core.HandlerArgs) core.HandlerResponse {
	payload := []types.SalesPlanning{}
	if err := json.Unmarshal([]byte(*req.Body), &payload); err != nil {
		return req.MakeErr("Error al deserializar la planificación de ventas:", err)
	}

	for i := range payload {
		record := &payload[i]
		if record.ProductID <= 0 {
			return req.MakeErr("Cada planificación debe tener un producto válido.")
		}
		// Preserve incoming ID so the frontend can map TempID -> ID after the merge.
		record.TempID = record.ID
		record.CompanyID = req.User.CompanyID
	}

	nowTime := core.SUnixTime()
	t := types.SalesPlanningTable{}
	err := db.Merge(&payload,
		db.Cols(t.Created),
		func(prev, current *types.SalesPlanning) bool {
			current.CompanyID = req.User.CompanyID
			current.Created = prev.Created
			current.Updated = nowTime
			current.UpdatedBy = req.User.ID
			return true
		},
		func(current *types.SalesPlanning) {
			current.CompanyID = req.User.CompanyID
			current.Created = nowTime
			current.Updated = nowTime
			current.UpdatedBy = req.User.ID
			if current.Status == 0 {
				current.Status = 1
			}
		},
	)
	if err != nil {
		return req.MakeErr("Error al guardar la planificación de ventas:", err)
	}

	return req.MakeResponse(payload)
}

func PostSeasonalityCurve(req *core.HandlerArgs) core.HandlerResponse {
	payload := []types.SeasonalityCurve{}
	if err := json.Unmarshal([]byte(*req.Body), &payload); err != nil {
		return req.MakeErr("Error al deserializar las curvas de estacionalidad:", err)
	}

	for i := range payload {
		record := &payload[i]
		if len(record.Name) < 2 {
			return req.MakeErr("Cada curva de estacionalidad debe tener un nombre.")
		}
		record.TempID = record.ID
		record.CompanyID = req.User.CompanyID
	}

	nowTime := core.SUnixTime()
	t := types.SeasonalityCurveTable{}
	err := db.Merge(&payload,
		db.Cols(t.Created),
		func(prev, current *types.SeasonalityCurve) bool {
			current.CompanyID = req.User.CompanyID
			current.Created = prev.Created
			current.Updated = nowTime
			current.UpdatedBy = req.User.ID
			return true
		},
		func(current *types.SeasonalityCurve) {
			current.CompanyID = req.User.CompanyID
			current.Created = nowTime
			current.Updated = nowTime
			current.UpdatedBy = req.User.ID
			if current.Status == 0 {
				current.Status = 1
			}
		},
	)
	if err != nil {
		return req.MakeErr("Error al guardar las curvas de estacionalidad:", err)
	}

	return req.MakeResponse(payload)
}
