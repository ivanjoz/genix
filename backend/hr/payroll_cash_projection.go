package hr

import (
	"app/core"
	"app/db"
	finance "app/finance/types"
	"app/hr/types"
)

// payrollCashProjectionActionID is the recurring cron, one row per company, that keeps the payroll
// cash projection current through what no HR write announces: the month change, and the legal
// values the SaaS writes for every company at once.
const (
	payrollCashProjectionActionID     = int16(7)
	payrollCashProjectionFrameMinutes = int8(120)
)

func init() {
	core.RegisterActionHandler(payrollCashProjectionActionID,
		"Recalcular la proyección de caja de la planilla", RecalculateStalePayrollCashProjection)
}

// GetPayrollCashProjection syncs the company's payroll cash projection (finance.PayrollCashProjection):
// what each month's payroll will cost, which the cash flow forecast dates and draws. Delta-synced.
func GetPayrollCashProjection(req *core.HandlerArgs) core.HandlerResponse {
	rows := []finance.PayrollCashProjection{}
	query := db.Query(&rows)
	query.Select().CompanyID.Equals(req.User.CompanyID).Delta(req.GetDeltaCursor(), int8(1))
	if err := query.Exec(); err != nil {
		return req.MakeErr("Error al obtener la proyección de la planilla:", err)
	}
	return req.MakeResponse(rows)
}

// withPayrollCashProjection recalculates the company's payroll cash projection after a successful HR
// write: every HR write can change what a month's payroll costs (staff, contracts, records, concepts,
// runs, payments). A failed recalculation is logged, not returned: the write already succeeded, and
// the cron retries the projection.
func withPayrollCashProjection(handler func(*core.HandlerArgs) core.HandlerResponse) func(*core.HandlerArgs) core.HandlerResponse {
	return func(req *core.HandlerArgs) core.HandlerResponse {
		response := handler(req)
		if response.StatusCode == 200 {
			if err := RecalculatePayrollCashProjection(req.User.CompanyID); err != nil {
				core.Log("Error al recalcular la proyección de caja de la planilla::", req.User.CompanyID, err)
			}
		}
		return response
	}
}

// RecalculatePayrollCashProjection recalculates the company's projection and makes sure its recurring
// cron is scheduled (idempotent: a row already pending for the next frame is left as is).
func RecalculatePayrollCashProjection(companyID int32) (err error) {
	if err = finance.RecalculatePayrollCashProjection(companyID); err != nil {
		return err
	}
	// ScheduleRecurringCronAction panics on a database error: the projection is already saved.
	defer func() {
		if recovered := recover(); recovered != nil {
			err = core.Err("Error al programar el recálculo de la proyección de la planilla:", recovered)
		}
	}()
	core.ScheduleRecurringCronAction(core.CronAction{ActionID: payrollCashProjectionActionID, CompanyID: companyID,
		Params: core.ExecArgs{Param1: int64(companyID)}}, payrollCashProjectionFrameMinutes)
	return nil
}

// RecalculateStalePayrollCashProjection is the cron of one company (Param1): it recalculates the
// projection only when it is stale (finance.IsPayrollCashProjectionStale).
func RecalculateStalePayrollCashProjection(args *core.ExecArgs) core.FuncResponse {
	companyID := int32(args.Param1)
	if companyID == 0 {
		return args.MakeErr("Falta la empresa (Param1).")
	}
	legal, err := types.LoadLegalValues(types.CountryIDPeru)
	if err != nil {
		return args.MakeErr("Error al obtener los parámetros legales:", err)
	}
	isStale, err := finance.IsPayrollCashProjectionStale(companyID, legal.NewestUpdated())
	if err != nil {
		return args.MakeErr(err.Error())
	}
	if !isStale {
		args.AddMessage("La proyección está al día.")
		return core.FuncResponse{}
	}
	if err := finance.RecalculatePayrollCashProjection(companyID); err != nil {
		return args.MakeErr(err.Error())
	}
	args.AddMessage("Proyección recalculada.")
	return core.FuncResponse{}
}
