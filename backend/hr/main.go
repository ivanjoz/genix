package hr

import "app/core"

// ModuleHandlers are the routes of the HR (RRHH) module. Route names carry the "hr-" prefix, and
// every route is mapped in backend/access.toml: people routes under "Personal", every route that
// carries money under "Planilla" (see plan/HR_PAYROLL_PLAN.md §2.2). The legal parameters are
// written only by the SaaS company (saasOnlyRoutes in main-handlers.go).
//
// Every other write recalculates the payroll cash projection the cash flow forecast reads
// (withPayrollCashProjection); the legal values reach it through its cron.
var ModuleHandlers = core.AppRouterType{
	"GET.hr-org":                     GetOrganization,
	"POST.hr-departments":            withPayrollCashProjection(PostDepartment),
	"POST.hr-positions":              withPayrollCashProjection(PostPosition),
	"GET.hr-employees":               GetEmployees,
	"GET.hr-employees-ids":           GetEmployeesByIDs,
	"POST.hr-employees":              withPayrollCashProjection(PostEmployee),
	"GET.hr-dependents":              GetDependents,
	"POST.hr-dependents":             withPayrollCashProjection(PostDependent),
	"GET.hr-contracts-agreements":    GetContractsAgreements,
	"POST.hr-contracts-agreements":   withPayrollCashProjection(PostContractAgreement),
	"GET.hr-legal-parameters":        GetLegalParameters,
	"POST.hr-legal-parameters":       PostLegalParameter,
	"POST.hr-afp-rates":              PostAfpRates,
	"GET.hr-payroll-config":          GetPayrollConfig,
	"POST.hr-concepts":               withPayrollCashProjection(PostConcept),
	"GET.hr-employee-concepts":       GetEmployeeConcepts,
	"POST.hr-employee-concepts":      withPayrollCashProjection(PostEmployeeConcept),
	"GET.hr-employee-records":        GetEmployeeRecords,
	"POST.hr-employee-records":       withPayrollCashProjection(PostEmployeeRecord),
	"POST.hr-loans":                  withPayrollCashProjection(PostLoan),
	"POST.hr-pay-advances":           withPayrollCashProjection(PostPayAdvances),
	"POST.hr-payroll-runs":           withPayrollCashProjection(PostPayrollRun),
	"POST.hr-payroll-calculate":      withPayrollCashProjection(PostPayrollCalculate),
	"POST.hr-payroll-ensure":         withPayrollCashProjection(PostPayrollEnsure),
	"POST.hr-payroll-close":          withPayrollCashProjection(PostPayrollClose),
	"POST.hr-payroll-reopen":         withPayrollCashProjection(PostPayrollReopen),
	"POST.hr-payroll-paid":           withPayrollCashProjection(PostPayrollPaid),
	"POST.hr-payroll-contributions":  withPayrollCashProjection(PostPayrollContributions),
	"GET.hr-payslips":                GetPayslips,
	"GET.hr-payslips-ids":            GetPayslipsByIDs,
	"GET.hr-payslips-employee":       GetEmployeePayslips,
	"GET.hr-payroll-cash-projection": GetPayrollCashProjection,
}
