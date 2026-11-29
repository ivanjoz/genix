package types

import (
	"app/core"
	hr "app/hr/types"
)

// The cash flow forecast is computed in the browser from tabular data (plan/CASH_FLOW_TABULAR_PLAN.md):
// the cash-documents and cash-delay frames, the delta tables of schedules, loans, expenses and
// calendars, and the payroll cash projection the backend stores (payroll_cash_projection.go), because
// projecting a payroll runs the payroll engine over HR tables the browser does not load.

// Layers: Known is recorded already; Scheduled is what a rule (schedule, payroll, loan) will record.
const (
	CashFlowLayerKnown     int8 = 1
	CashFlowLayerScheduled int8 = 2
)

// PayrollCash is the cash a month's payslips move: the net pay on payday, the CTS deposit, and what
// the deductions and employer contributions owe each payable account.
type PayrollCash struct {
	NetPay        int64
	Cts           int64
	Contributions map[int32]int64 // by payable account
}

// PayrollCashOf sums a month's payslips. Only the payroll contribution payables count: a deduction
// that settles an advance or a staff loan moves no cash on its own.
func PayrollCashOf(payslips []hr.Payslip) PayrollCash {
	contributionAccounts := DocumentPaymentAccounts[CashMovementTypePayrollContributions]
	cash := PayrollCash{Contributions: map[int32]int64{}}
	for _, payslip := range payslips {
		cash.NetPay += int64(payslip.NetPay)
		for _, line := range payslip.Lines {
			if line.OutsideNetPay {
				cash.Cts += int64(line.Amount)
			}
			isContribution := line.Kind == hr.ConceptKindDeduction || line.Kind == hr.ConceptKindEmployer
			if isContribution && core.Contains(contributionAccounts, line.PayableAccountCode) {
				cash.Contributions[line.PayableAccountCode] += int64(line.Amount)
			}
		}
	}
	return cash
}
