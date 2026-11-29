package types

import (
	"app/core"
	"app/db"
	hr "app/hr/types"
	"slices"
)

// PayrollCashProjection is what the payroll will cost in cash, month by month, as the cash flow
// forecast reads it (plan/CASH_FLOW_TABULAR_PLAN.md §4): one row per period and flow, from last month
// to PayrollCashProjectionMonthsAhead months ahead. A closed run's month is Known (what it still owes);
// any other month is Scheduled, projected by the payroll engine over the current staff and contracts.
//
// The backend stores it because the browser cannot compute it: the projection runs the payroll
// engine over the HR tables, which the cash flow page does not load. Recalculated on every HR write
// (RecalculatePayrollCashProjection) and by the cron when the month or the legal values change.
// The browser dates each row itself (payday, SUNAT calendar, AFP business day).
type PayrollCashProjection struct {
	db.TableStruct[PayrollCashProjectionTable, PayrollCashProjection]
	CompanyID int32 `cb:"1"`
	// ID packs Period, Kind and SourceID: a row is identified by what it is, so a recalculation
	// overwrites the same row and only writes what changed.
	ID     int64 `cb:"2"`
	Period int16 `cb:"3"`
	Kind   int8  `cb:"4"` // PayrollCashKind*
	// SourceID is the payable account of a contribution, the employee of a contract-missing warning.
	SourceID int32 `cb:"5"`
	// Amount is what the flow still owes, positive cents in soles; 0 on a warning or the marker.
	Amount int64 `cb:"6"`
	Layer  int8  `cb:"7"` // CashFlowLayerKnown or CashFlowLayerScheduled
	// PayDate is the closed run's own pay date, on every row of its period; 0 when it set none. The
	// browser dates the net pay and the 419 withholdings on it instead of the calendar's payday.
	PayDate int16  `cb:"8"`
	Label   string `cb:"9"` // the employee's name on a contract-missing warning
	// ComputedPeriod and InputsStamp live on the computation marker only: the month the projection
	// was computed in and the newest HR input it read. The cron recalculates when either is behind.
	ComputedPeriod int16   `cb:"10"`
	InputsStamp    int32   `cb:"11"`
	Status         int8    `json:"ss" cb:"ss,12"`
	Updated        int32   `json:"upd" cb:"upd,13"`
	Version        int16   `json:"ver" cb:"ver,14"`
	Metadata       *string `json:"mdt" cb:"mdt,15"`
}

type PayrollCashProjectionTable struct {
	db.TableStruct[PayrollCashProjectionTable, PayrollCashProjection]
	CompanyID      db.Col[*PayrollCashProjectionTable, int32]
	ID             db.Col[*PayrollCashProjectionTable, int64]
	Period         db.Col[*PayrollCashProjectionTable, int16]
	Kind           db.Col[*PayrollCashProjectionTable, int8]
	SourceID       db.Col[*PayrollCashProjectionTable, int32]
	Amount         db.Col[*PayrollCashProjectionTable, int64]
	Layer          db.Col[*PayrollCashProjectionTable, int8]
	PayDate        db.Col[*PayrollCashProjectionTable, int16]
	Label          db.Col[*PayrollCashProjectionTable, string]
	ComputedPeriod db.Col[*PayrollCashProjectionTable, int16]
	InputsStamp    db.Col[*PayrollCashProjectionTable, int32]
	Status         db.Col[*PayrollCashProjectionTable, int8]
	Updated        db.Col[*PayrollCashProjectionTable, int32]
	Version        db.Col[*PayrollCashProjectionTable, int16]
}

func (e PayrollCashProjectionTable) GetSchema() db.TableSchema {
	return db.TableSchema{
		ID:            132,
		Name:          "payroll_cash_projection",
		Partition:     e.CompanyID,
		Keys:          db.Cols(e.ID),
		KeyIntPacking: db.Cols(e.Period.Size(14), e.Kind.Size(4), e.SourceID.Size(31)),
		FixedValues:   []db.FixedValues{{Col: e.Status, Values: []int64{0, 1}}},
		Indexes: []db.Index{
			// GET.hr-payroll-cash-projection syncs the live rows; a row that drops out is set to 0.
			{Type: db.TypeDelta, Keys: db.Cols(e.Status)},
		},
	}
}

// PackPayrollCashProjectionID is the row's ID, packed as the schema's KeyIntPacking declares.
func PackPayrollCashProjectionID(period int16, kind int8, sourceID int32) int64 {
	return int64(period)<<35 | int64(kind)<<31 | int64(sourceID)
}

// The kinds of row.
const (
	PayrollCashKindNetPay       int8 = 1 // the net pay, on payday
	PayrollCashKindCts          int8 = 2 // the CTS deposit, by the 15th
	PayrollCashKindContribution int8 = 3 // one payable account (SourceID): EsSalud, ONP, 5ta, AFP…
	// PayrollCashKindContractMissing is the payroll-contract-missing warning of one employee
	// (SourceID) on the payroll without a contract in force today.
	PayrollCashKindContractMissing int8 = 4
	// PayrollCashKindRunOpen is the payroll-run-open warning: last month has no closed run.
	PayrollCashKindRunOpen int8 = 5
	// PayrollCashKindMarker is the single row that records when the projection was computed.
	PayrollCashKindMarker int8 = 9
)

// PayrollCashProjectionMonthsAhead covers the cash flow's year ahead, plus one month of slack so a
// month change never leaves the window's last month uncovered before the cron recalculates.
const PayrollCashProjectionMonthsAhead = 13

// RecalculatePayrollCashProjection recomputes a company's payroll cash and writes only the rows that
// changed: a new or different row is upserted live, a row that is no longer produced is set to 0.
func RecalculatePayrollCashProjection(companyID int32) error {
	data, err := hr.LoadPayrollData(companyID)
	if err != nil {
		return err
	}
	runs := []hr.PayrollRun{}
	runQuery := db.Query(&runs)
	runQuery.Select().CompanyID.Equals(companyID)
	if err := runQuery.Exec(); err != nil {
		return core.Err("Error al obtener las planillas:", err)
	}
	computed, err := computePayrollCashProjection(companyID, &data, runs, core.FechaUnix())
	if err != nil {
		return err
	}

	stored := []PayrollCashProjection{}
	storedQuery := db.Query(&stored)
	storedQuery.Select().CompanyID.Equals(companyID)
	if err := storedQuery.Exec(); err != nil {
		return core.Err("Error al obtener la proyección de la planilla:", err)
	}
	storedByID := map[int64]PayrollCashProjection{}
	for _, row := range stored {
		storedByID[row.ID] = row
	}

	rowsToWrite := []PayrollCashProjection{}
	computedIDs := map[int64]bool{}
	for _, row := range computed {
		row.ID = PackPayrollCashProjectionID(row.Period, row.Kind, row.SourceID)
		computedIDs[row.ID] = true
		if storedRow, isStored := storedByID[row.ID]; isStored && isSamePayrollCashRow(storedRow, row) {
			continue
		}
		rowsToWrite = append(rowsToWrite, row)
	}
	for _, storedRow := range stored {
		if storedRow.Status != 0 && !computedIDs[storedRow.ID] {
			storedRow.Status = 0
			rowsToWrite = append(rowsToWrite, storedRow)
		}
	}
	if len(rowsToWrite) == 0 {
		return nil
	}
	if err := db.Upsert(&rowsToWrite); err != nil {
		return core.Err("Error al guardar la proyección de la planilla:", err)
	}
	return nil
}

func isSamePayrollCashRow(stored, computed PayrollCashProjection) bool {
	return stored.Status == computed.Status && stored.Amount == computed.Amount && stored.Layer == computed.Layer &&
		stored.PayDate == computed.PayDate && stored.Label == computed.Label &&
		stored.ComputedPeriod == computed.ComputedPeriod && stored.InputsStamp == computed.InputsStamp
}

// computePayrollCashProjection covers last month to PayrollCashProjectionMonthsAhead. A closed run is
// Known: what it still owes (net pay until it is paid, each contribution less its payments). A month
// without a closed run is Scheduled: the payroll engine projects it over the current staff and
// contracts, each projected month feeding the next one's history (5ta, provisions).
func computePayrollCashProjection(companyID int32, data *hr.PayrollData, runs []hr.PayrollRun, today int16) ([]PayrollCashProjection, error) {
	currentPeriod := core.PeriodOfDay(today)
	rows := []PayrollCashProjection{{CompanyID: companyID, Kind: PayrollCashKindMarker,
		ComputedPeriod: currentPeriod, InputsStamp: data.InputsStamp(), Status: 1}}

	for _, employee := range data.Employees {
		if !hr.IsOnPayroll(employee, currentPeriod) {
			continue
		}
		if _, hasContract := hr.FindContractInForce(hr.ContractsOf(data.Contracts, employee.ID), today); !hasContract {
			rows = append(rows, PayrollCashProjection{CompanyID: companyID, Period: currentPeriod,
				Kind: PayrollCashKindContractMissing, SourceID: employee.ID,
				Label: employee.FirstName + " " + employee.LastName, Status: 1})
		}
	}

	runByPeriod := map[int16]hr.PayrollRun{}
	for _, run := range runs {
		if run.Status != hr.StatusDeleted {
			runByPeriod[run.Period] = run
		}
	}
	firstPeriod, lastPeriod := core.AddPeriods(currentPeriod, -1), core.AddPeriods(currentPeriod, PayrollCashProjectionMonthsAhead)
	for period := firstPeriod; period <= lastPeriod; period = core.NextPeriod(period) {
		run, hasRun := runByPeriod[period]
		isClosed := hasRun && run.Status >= hr.PayrollStatusClosed
		if period == firstPeriod && !isClosed {
			rows = append(rows, PayrollCashProjection{CompanyID: companyID, Period: period, Kind: PayrollCashKindRunOpen, Status: 1})
		}
		var cash PayrollCash
		layer, payDate := CashFlowLayerScheduled, int16(0)
		if isClosed {
			layer, payDate = CashFlowLayerKnown, run.PayDate
			runPayslips := slices.DeleteFunc(slices.Clone(data.History), func(payslip hr.Payslip) bool { return payslip.RunID != run.ID })
			cash = PayrollCashOf(runPayslips)
			if run.Status == hr.PayrollStatusPaid {
				cash.NetPay, cash.Cts = 0, 0
			}
			if err := subtractContributionPayments(companyID, run.ID, cash.Contributions); err != nil {
				return nil, err
			}
		} else {
			cash = PayrollCashOf(projectPayrollMonth(data, period))
		}

		addRow := func(kind int8, sourceID int32, amount int64) {
			if amount > 0 {
				rows = append(rows, PayrollCashProjection{CompanyID: companyID, Period: period, Kind: kind,
					SourceID: sourceID, Amount: amount, Layer: layer, PayDate: payDate, Status: 1})
			}
		}
		addRow(PayrollCashKindNetPay, 0, cash.NetPay)
		addRow(PayrollCashKindCts, 0, cash.Cts)
		for accountCode, amount := range cash.Contributions {
			addRow(PayrollCashKindContribution, accountCode, amount)
		}
	}
	return rows, nil
}

// projectPayrollMonth runs the payroll engine for a month nobody closed yet, and adds the result to
// the history as closed so the following projected months read it.
func projectPayrollMonth(data *hr.PayrollData, period int16) []hr.Payslip {
	run := hr.PayrollRun{Period: period, ID: -int32(period)}
	payslips := []hr.Payslip{}
	for _, employee := range data.Employees {
		payslip, ok := hr.CalculatePeriodPayslip(data.PeriodInputFor(employee, run, 0, 0))
		if !ok {
			continue
		}
		payslip.RunID, payslip.Status = run.ID, hr.PayrollStatusClosed
		payslips = append(payslips, payslip)
	}
	data.History = append(data.History, payslips...)
	return payslips
}

// subtractContributionPayments takes off each payable what the run's contribution payments paid.
func subtractContributionPayments(companyID int32, runID int32, contributions map[int32]int64) error {
	movements := []CashBankMovement{}
	query := db.Query(&movements)
	query.Select(query.Type, query.CounterAccountCode, query.Amount).CompanyID.Equals(companyID).
		DocumentID.Equals(int64(runID))
	if err := query.Exec(); err != nil {
		return core.Err("Error al obtener los pagos de la planilla:", err)
	}
	for _, movement := range movements {
		if movement.Type == CashMovementTypePayrollContributions {
			contributions[movement.CounterAccountCode] += int64(movement.Amount) // payments are negative
		}
	}
	return nil
}

// IsPayrollCashProjectionStale is the cron's check: the projection was computed in an earlier month,
// the legal values changed since (they are written for every company at once, by the SaaS), or the
// company has never been projected.
func IsPayrollCashProjectionStale(companyID int32, legalNewestUpdated int32) (bool, error) {
	markers := []PayrollCashProjection{}
	query := db.Query(&markers)
	query.Select(query.ComputedPeriod, query.InputsStamp).CompanyID.Equals(companyID).
		ID.Equals(PackPayrollCashProjectionID(0, PayrollCashKindMarker, 0))
	if err := query.Exec(); err != nil {
		return false, core.Err("Error al obtener la proyección de la planilla:", err)
	}
	if len(markers) == 0 {
		return true, nil
	}
	marker := markers[0]
	return marker.ComputedPeriod != core.PeriodOfDay(core.FechaUnix()) || marker.InputsStamp < legalNewestUpdated, nil
}
