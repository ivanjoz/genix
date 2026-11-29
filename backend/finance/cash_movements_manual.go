package finance

import (
	"app/core"
	"app/db"
	"app/finance/types"
	"fmt"

	"golang.org/x/sync/errgroup"
)

// cashMovementsManualMaxPeriods bounds GET.cash-banks-movements-manual: the cash flow forecast reads
// the last 90 days, which span at most 4 periods.
const cashMovementsManualMaxPeriods = 4

// GetCashBanksMovementsManual answers, for every cash bank of the company, the movements registered
// by hand that the cash flow forecast warns about: unspecified ones (type 1) and the Cobros (type 7),
// where a loan nobody registered shows up. One response key and delta cursor per period ("P2611"),
// read in parallel through the (Period, SameDayMovement, Type) delta index. The periods travel in the
// route (?periods=2609,2610,2611), so a new month is a new cached list that starts with a full sync.
func GetCashBanksMovementsManual(req *core.HandlerArgs) core.HandlerResponse {
	periods := req.GetQueryIntSlice("periods")
	if len(periods) == 0 || len(periods) > cashMovementsManualMaxPeriods {
		return req.MakeErr(fmt.Sprintf("Envíe entre 1 y %d periodos.", cashMovementsManualMaxPeriods))
	}
	movementsByPeriod := map[int16]*[]types.CashBankMovement{}
	response := map[string]any{}
	for _, period := range periods {
		if period%100 < 1 || period%100 > 12 {
			return req.MakeErr("El periodo no es válido:", period)
		}
		movements := &[]types.CashBankMovement{}
		movementsByPeriod[int16(period)], response[cashMovementsManualKey(int16(period))] = movements, movements
	}

	readGroup := errgroup.Group{}
	for period, movements := range movementsByPeriod {
		readGroup.Go(func() error {
			// SameDayMovement is left unpinned: its FixedValues enumerate both values.
			query := db.Query(movements)
			query.Select(query.ID, query.CashBankID, query.Date, query.Type, query.Amount, query.CounterAccountCode).
				CompanyID.Equals(req.User.CompanyID).Period.Equals(period).
				Delta(req.GetDeltaCursor(cashMovementsManualKey(period)),
					types.CashMovementTypeUnspecified, types.CashMovementTypeCollection)
			return query.Exec()
		})
	}
	if err := readGroup.Wait(); err != nil {
		return req.MakeErr("Error al obtener los movimientos de caja manuales:", err)
	}
	return req.MakeResponse(&response)
}

// cashMovementsManualKey is the response key, and delta cursor name, of one period.
func cashMovementsManualKey(period int16) string {
	return fmt.Sprintf("P%d", period)
}
