package finance

import (
	accounting "app/accounting/types"
	"app/core"
	"app/db"
	"app/finance/types"
	logistics "app/logistics/types"
	sales "app/sales/types"

	"golang.org/x/sync/errgroup"
)

// GET.receivables-payables : every document still owing money, one delta list per table, for the
// receivables & payables calendar (plan/RECEIVABLES_PAYABLES_CALENDAR_PLAN.md §3). Each list is the
// open-debt slice of a delta index, so a document that gets paid, cancelled or annulled leaves its
// slice and reaches the browser as a removed ID. The browser groups and dates them; the loans,
// payroll and taxes come from the cash flow's own delta tables.
func GetReceivablesPayables(req *core.HandlerArgs) core.HandlerResponse {
	companyID := req.User.CompanyID
	saleOrders := []sales.SaleOrder{}
	purchaseOrders := []logistics.PurchaseOrder{}
	expenses := []types.Expense{}
	assets := []accounting.Asset{}

	errGroup := errgroup.Group{}
	// A sale still owes while Pending or Delivered; Paid and Completed are settled.
	errGroup.Go(func() error {
		query := db.Query(&saleOrders)
		query.Select(query.ID, query.Date, query.ClientID, query.SiteID, query.Status, query.DebtAmount,
			query.PaymentDueDate, query.CurrencyType).
			CompanyID.Equals(companyID).
			Delta(req.GetDeltaCursor("Sales"), sales.OrderStatusPending, sales.OrderStatusDelivered)
		if err := query.Exec(); err != nil {
			return core.Err("Error al obtener las ventas por cobrar:", err)
		}
		return nil
	})
	// A committed order (Confirmed or Fulfilled) whose PaymentStatus says it still owes.
	errGroup.Go(func() error {
		query := db.Query(&purchaseOrders)
		query.Select(query.ID, query.Date, query.ProviderID, query.SiteID, query.Status, query.DebtAmount,
			query.PaymentDate, query.DocIssueDate, query.DocSeries, query.DocNumber, query.CurrencyType, query.PaymentStatus).
			CompanyID.Equals(companyID).PaymentStatus.Equals(logistics.PurchaseOrderPaymentPending).
			Delta(req.GetDeltaCursor("PurchaseOrders"), logistics.PurchaseOrderStatusConfirmed, logistics.PurchaseOrderStatusFulfilled)
		if err := query.Exec(); err != nil {
			return core.Err("Error al obtener las órdenes de compra por pagar:", err)
		}
		return nil
	})
	// An expense's Status is its payment state: 1 pending.
	errGroup.Go(func() error {
		query := db.Query(&expenses)
		query.Select(query.ID, query.Name, query.Date, query.DueDate, query.SupplierID, query.SiteID,
			query.ExpenseScheduledID, query.Origin, query.Amount, query.PaidAmount, query.CurrencyType, query.Status).
			CompanyID.Equals(companyID).
			Delta(req.GetDeltaCursor("Expenses"), int8(1))
		if err := query.Exec(); err != nil {
			return core.Err("Error al obtener los gastos pendientes:", err)
		}
		return nil
	})
	// An asset still held (Active or FullyDepreciated) whose purchase is still owed.
	errGroup.Go(func() error {
		query := db.Query(&assets)
		query.Select(query.ID, query.Name, query.AcquisitionDate, query.DueDate, query.SupplierID, query.SiteID,
			query.Status, query.PaymentStatus, query.PurchaseAmount, query.PaidAmount, query.CurrencyType).
			CompanyID.Equals(companyID).PaymentStatus.Equals(accounting.AssetPaymentPending).
			Delta(req.GetDeltaCursor("Assets"), accounting.AssetStatusActive, accounting.AssetStatusFullyDepreciated)
		if err := query.Exec(); err != nil {
			return core.Err("Error al obtener los activos por pagar:", err)
		}
		return nil
	})
	if err := errGroup.Wait(); err != nil {
		return req.MakeErr(err)
	}
	return req.MakeResponse(&map[string]any{
		"Sales": saleOrders, "PurchaseOrders": purchaseOrders, "Expenses": expenses, "Assets": assets,
	})
}
