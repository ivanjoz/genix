package invoicing

import "app/core"

// ModuleHandlers routes the electronic-invoicing APIs.
//
// The paths are the ones access.toml grants (ids 35 and 36) and
// core/api_routes.generated.go numbers, so adding one here means adding it in
// both of those too, or the route exists and nobody can reach it.
var ModuleHandlers = core.AppRouterType{
	// Issuing has no endpoint: the document is created with the sale and sent by
	// the cron sweep. POST.invoice-retry pushes one out ahead of the sweep, or
	// again after a failure.
	"POST.invoice-retry": PostInvoiceRetry,
	"GET.invoices":       GetInvoices,
	"GET.invoice-xml":    GetInvoiceXML,

	// Series travel inline on the company record, so GET.company-global-info is how
	// they are read. Writing them is its own route: the company form must not be
	// able to overwrite a series, nor a series save the company.
	"POST.invoice-series": PostInvoiceSeries,

	// SUNAT credentials: the SOL user and the signing certificate, both stored
	// encrypted and never returned to the client.
	"GET.company-secrets":       GetCompanySecrets,
	"POST.company-secrets":      PostCompanySecrets,
	"POST.company-secrets-test": PostCompanySecretsTest,
}
