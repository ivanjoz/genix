package finance

import "app/core"

var ModuleHandlers = core.AppRouterType{
	"GET.cash-banks":                  GetCashBanks,
	"POST.cash-banks":                 PostCashBanks,
	"GET.cash-banks-movements":        GetCashBankMovements,
	"GET.cash-bank-movement-by-id":    GetCashBankMovementByID,
	"GET.cash-banks-reconciliations":  GetCashReconciliation,
	"POST.cash-banks-reconciliation":  PostCashReconciliation,
	"POST.cash-banks-movement":        PostCashBankMovement,
	"GET.cash-banks-movements-manual": GetCashBanksMovementsManual,
	// Expenses module
	"GET.expenses":                  GetExpenses,
	"GET.expense-ids":               GetExpensesByIDs,
	"POST.expenses":                 PostExpenses,
	"GET.expenses-scheduled":        GetExpensesScheduled,
	"POST.expenses-scheduled":       PostExpensesScheduled,
	"POST.expense-schedule-periods": PostExpenseSchedulePeriods,
	"POST.expense-payment":          PostExpensePayment,
	// Cash flow forecast history frames
	"GET.cash-delay":     GetCashDelay,
	"GET.cash-documents": GetCashDocuments,
	// Cash flow drill-down: the open documents behind a cell
	"GET.cash-documents-day": GetCashDocumentsDay,
	// Receivables & payables calendar: the open-debt slice of each document table
	"GET.receivables-payables": GetReceivablesPayables,
	// Cash flow forecast: Known + Scheduled layers, planned entries
	"GET.cash-flow-entries":  GetCashFlowEntries,
	"POST.cash-flow-entries": PostCashFlowEntries,
	// Loans
	"GET.loans":         GetLoans,
	"POST.loans":        PostLoans,
	"POST.loan-payment": PostLoanPayment,
	// Exchange rates module
	"POST.exchange-rates": PostExchangeRates,
}
