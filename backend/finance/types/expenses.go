package types

import (
	business "app/business/types"
	"app/core"
	crm "app/crm/types"
	"app/db"
	"strconv"
	"strings"
)

// ExpenseScheduled is the recurring template. It only describes the cadence and the
// default amount; per-period payment state lives in the generated Expense rows.
type ExpenseScheduled struct {
	db.TableStruct[ExpenseScheduledTable, ExpenseScheduled]
	CompanyID    int32  `cb:"1"`
	ID           int32  `cb:"2"`
	Name         string `cb:"3"`
	Description  string `cb:"4"`
	CategoryID   int8   `cb:"5"`  // Static expense category (code-defined list).
	SupplierID   int32  `cb:"6"`  // Optional — who is paid.
	CurrencyType int8   `cb:"7"`  // 1 = PEN, 2 = USD.
	Amount       int32  `cb:"8"`  // Default expected amount per period, in cents.
	Frequency    int16  `cb:"9"`  // Packed cadence code CDD: cadence*100 + day.
	StartDate    int16  `cb:"10"` // UnixDay the schedule begins; anchors the month for N-monthly/yearly.
	EndDate      int16  `cb:"11"` // UnixDay the schedule stops (0 = open-ended).
	Status       int8   `json:"ss" cb:"ss,12"`
	Updated      int32  `json:"upd" cb:"upd,13"`
	Version      int16  `json:"ver" cb:"ver,14"`
	// Metadata is set only on the delta log records a Delta() read appends.
	Metadata  *string `json:"mdt" cb:"mdt,15"`
	UpdatedBy int32   `cb:"16"`
	Created   int32   `cb:"17"`
	CreatedBy int32   `cb:"18"`
	// AccountCode is the PCGE account every generated period is classified under.
	AccountCode int32 `cb:"19"`
	// SiteID is the site the bill belongs to (0 = the whole company), copied to every generated period.
	SiteID int16 `cb:"20"`
}

type ExpenseScheduledTable struct {
	db.TableStruct[ExpenseScheduledTable, ExpenseScheduled]
	CompanyID    db.Col[*ExpenseScheduledTable, int32]
	ID           db.Col[*ExpenseScheduledTable, int32]
	Name         db.Col[*ExpenseScheduledTable, string]
	Description  db.Col[*ExpenseScheduledTable, string]
	CategoryID   db.Col[*ExpenseScheduledTable, int8]
	SupplierID   db.Col[*ExpenseScheduledTable, int32]
	CurrencyType db.Col[*ExpenseScheduledTable, int8]
	Amount       db.Col[*ExpenseScheduledTable, int32]
	Frequency    db.Col[*ExpenseScheduledTable, int16]
	StartDate    db.Col[*ExpenseScheduledTable, int16]
	EndDate      db.Col[*ExpenseScheduledTable, int16]
	Status       db.Col[*ExpenseScheduledTable, int8]
	Updated      db.Col[*ExpenseScheduledTable, int32]
	Version      db.Col[*ExpenseScheduledTable, int16]
	UpdatedBy    db.Col[*ExpenseScheduledTable, int32]
	Created      db.Col[*ExpenseScheduledTable, int32]
	CreatedBy    db.Col[*ExpenseScheduledTable, int32]
	AccountCode  db.Col[*ExpenseScheduledTable, int32]
	SiteID       db.Col[*ExpenseScheduledTable, int16]
}

func (e ExpenseScheduledTable) GetSchema() db.TableSchema {
	return db.TableSchema{
		ID:           14,
		Name:         "expenses_scheduled",
		Partition:    e.CompanyID,
		UseSequences: true,
		Keys:         db.Cols(e.ID.Autoincrement(0)),
		// Delta() enumerates its filter column, so every Status value must be declared.
		FixedValues: []db.FixedValues{
			{Col: e.Status, Values: []int64{0, 1}},
		},
		Indexes: []db.Index{
			{Type: db.TypeDelta, Keys: db.Cols(e.Status)},
		},
	}
}

// Expense.Type says what the money became, which is what keeps a purchase off the P&L when
// it belongs on the balance sheet instead.
//
// Buying a fixed asset is deliberately absent: an asset is not an expense at all, so it
// writes no row here. Its cost, its payment state and its supplier live on accounting.Asset,
// and the only thing it ever contributes to this table is its monthly depreciation.
const (
	ExpenseTypeSimple       int8 = 1 // Straight to P&L.
	ExpenseTypeInventory    int8 = 2 // Cash → stock. Becomes cost when consumed or sold.
	ExpenseTypeDepreciation int8 = 4 // Non-cash. One period of an asset's depreciation.
)

// ExpenseStatusPosted is the lifecycle slot for entries that are never paid, because no
// cash is involved. Type-4 depreciation rows live here, which is what keeps them out of
// the Pend. Pago and Pagados tabs without any of those queries having to know about Type.
const ExpenseStatusPosted int8 = 3

// Expense is one concrete amount owed: a one-time bill (ExpenseScheduledID = 0) or a
// single materialized period of a schedule, carrying its own (possibly adjusted)
// amount plus payment state.
type Expense struct {
	db.TableStruct[ExpenseTable, Expense]
	CompanyID          int32  `cb:"1"`
	ID                 int32  `cb:"2"`
	ExpenseScheduledID int32  `cb:"3"` // 0 = one-time; otherwise → ExpenseScheduled.ID.
	PeriodDate         int16  `cb:"4"` // UnixDay identifying the period (dedupes period generation).
	Name               string `cb:"5"`
	Description        string `cb:"6"`
	Type               int8   `cb:"7"` // ExpenseType* — what the money became.
	CategoryID         int8   `cb:"8"`
	SupplierID         int32  `cb:"9"`
	AssetID            int32  `cb:"10"` // Type 4 → the accounting.Asset being depreciated.
	ProductID          int32  `cb:"11"` // Type 2 → the supply purchased.
	// Type 2 only: where the units landed and how many. Stored so the expense says what it
	// bought without having to reconstruct it from the movement ledger.
	WarehouseID  int32 `cb:"12"`
	Quantity     int32 `cb:"13"`
	CurrencyType int8  `cb:"14"` // 1 = PEN, 2 = USD.
	Date         int16 `cb:"15"` // UnixDay the expense was incurred.
	DueDate      int16 `cb:"16"` // UnixDay payment is due.
	Amount       int32 `cb:"17"` // Total owed for this expense/period, in cents.
	// The supplier's comprobante — the Registro de Compras row. See PurchaseDocument; the
	// document's currency is CurrencyType, and its total must equal Amount.
	ProviderSnapshotID int32  `cb:"18"` // Frozen supplier identity (RCE fields 12-14).
	DocType            int8   `cb:"19"`
	DocSeries          string `cb:"20"`
	DocNumber          int64  `cb:"21"`
	DocIssueDate       int16  `cb:"22"`
	TaxableAmount      int32  `cb:"23"`
	TaxAmount          int32  `cb:"24"`
	UntaxedAmount      int32  `cb:"25"`
	OtherAmount        int32  `cb:"26"`
	ExchangeRate       int32  `cb:"27"`
	PaidAmount         int32  `cb:"28"`              // Positive running sum of payments applied (server-maintained).
	Status             int8   `json:"ss" cb:"ss,29"` // 0 removed · 1 pending · 2 fully paid · 3 posted (non-cash).
	Updated            int32  `json:"upd" cb:"upd,30"`
	Version            int16  `json:"ver" cb:"ver,31"`
	// Metadata is set only on the delta log records a Delta() read appends.
	Metadata  *string `json:"mdt" cb:"mdt,32"`
	UpdatedBy int32   `cb:"33"`
	Created   int32   `cb:"34"`
	CreatedBy int32   `cb:"35"`
	// AccountCode is the PCGE account the expense is classified under: an expense account for a
	// simple expense, the supply's account for an inventory one. 0 on depreciation (Type 4),
	// whose accounts follow from the asset, and on a simple expense nobody classified yet.
	AccountCode int32 `cb:"36"`
	// Period is the YYMM of AccountingDate (core.PeriodOfDay): the pinned key of the period delta
	// index the accounting operations sync a month through. Set by StampPeriod on every write.
	Period int16 `cb:"37"`
	// SameDayCashBankID is the cash bank of the one payment that settled the whole expense on its
	// AccountingDate; 0 when no payment did. See SameDaySettlement.
	SameDayCashBankID int32 `cb:"38"`
	// ProductionOrderID is the subcontracted production order a workshop's invoice is for
	// (docs/MANUFACTURING_PLAN.md §8, M19): the order compares what was agreed with what was invoiced.
	ProductionOrderID int32 `cb:"39"`
	// SiteID is the site the expense belongs to (0 = the whole company): what cash-documents sums by,
	// since its ToFrames reads only the expense. An inventory expense takes its warehouse's site.
	SiteID int16 `cb:"40"`
	// Origin classifies the expense for the browser's delta syncs (ExpenseOrigin*): derived on every
	// write by SelfParse from ExpenseScheduledID, Type and AccountCode, never taken from the client.
	Origin int8 `cb:"41"`
}

// The origins of an expense: what GET.expenses?origin= syncs. The cash flow forecast reads the
// scheduled periods (which ones exist, the last amounts) and the tax payments (what each tax
// period already paid); everything else is a one-time expense.
const (
	ExpenseOriginOneTime    int8 = 0
	ExpenseOriginScheduled  int8 = 1
	ExpenseOriginTaxPayment int8 = 2
)

// SelfParse derives Origin. A partial update that writes AccountCode must write Origin too: the
// ORM keeps a delta key the update leaves out at its stored value.
func (e *Expense) SelfParse() {
	switch {
	case e.ExpenseScheduledID != 0:
		e.Origin = ExpenseOriginScheduled
	case e.Type != ExpenseTypeDepreciation && IsTaxPayableAccount(e.AccountCode):
		e.Origin = ExpenseOriginTaxPayment
	default:
		e.Origin = ExpenseOriginOneTime
	}
}

// AccountingDate is the day the expense is booked on: a depreciation row (no comprobante, no
// DocIssueDate) on its Date, any other expense on its DocIssueDate, which is its own Date when it
// has no comprobante (NormalizePurchaseDocument).
func (e *Expense) AccountingDate() int16 {
	if e.Type == ExpenseTypeDepreciation || e.DocIssueDate == 0 {
		return e.Date
	}
	return e.DocIssueDate
}

// StampSiteAndDueDate sets the site and the due date the cash flow forecast reads: an inventory
// expense belongs to its warehouse's site, any other to the site the form picked (0 = the whole
// company), and an expense with no due date falls due under its supplier's credit days.
func (e *Expense) StampSiteAndDueDate(companyID int32) error {
	if e.Type == ExpenseTypeInventory && e.WarehouseID > 0 {
		siteIDByWarehouseID, err := business.SiteIDsOfWarehouses(companyID, []int32{e.WarehouseID})
		if err != nil {
			return err
		}
		e.SiteID = siteIDByWarehouseID[e.WarehouseID]
	} else if err := business.ValidateSiteID(companyID, e.SiteID); err != nil {
		return err
	}
	if e.DueDate == 0 {
		dueDate, err := crm.DueDateByCreditDays(companyID, e.SupplierID, e.Date)
		if err != nil {
			return err
		}
		e.DueDate = dueDate
	}
	return nil
}

// StampPeriod sets Period from AccountingDate.
func (e *Expense) StampPeriod() {
	e.Period = core.PeriodOfDay(e.AccountingDate())
}

type ExpenseTable struct {
	db.TableStruct[ExpenseTable, Expense]
	CompanyID          db.Col[*ExpenseTable, int32]
	ID                 db.Col[*ExpenseTable, int32]
	ExpenseScheduledID db.Col[*ExpenseTable, int32]
	PeriodDate         db.Col[*ExpenseTable, int16]
	Name               db.Col[*ExpenseTable, string]
	Description        db.Col[*ExpenseTable, string]
	Type               db.Col[*ExpenseTable, int8]
	CategoryID         db.Col[*ExpenseTable, int8]
	SupplierID         db.Col[*ExpenseTable, int32]
	AssetID            db.Col[*ExpenseTable, int32]
	ProductID          db.Col[*ExpenseTable, int32]
	WarehouseID        db.Col[*ExpenseTable, int32]
	Quantity           db.Col[*ExpenseTable, int32]
	CurrencyType       db.Col[*ExpenseTable, int8]
	Date               db.Col[*ExpenseTable, int16]
	DueDate            db.Col[*ExpenseTable, int16]
	Amount             db.Col[*ExpenseTable, int32]
	ProviderSnapshotID db.Col[*ExpenseTable, int32]
	DocType            db.Col[*ExpenseTable, int8]
	DocSeries          db.Col[*ExpenseTable, string]
	DocNumber          db.Col[*ExpenseTable, int64]
	DocIssueDate       db.Col[*ExpenseTable, int16]
	TaxableAmount      db.Col[*ExpenseTable, int32]
	TaxAmount          db.Col[*ExpenseTable, int32]
	UntaxedAmount      db.Col[*ExpenseTable, int32]
	OtherAmount        db.Col[*ExpenseTable, int32]
	ExchangeRate       db.Col[*ExpenseTable, int32]
	PaidAmount         db.Col[*ExpenseTable, int32]
	Status             db.Col[*ExpenseTable, int8]
	Updated            db.Col[*ExpenseTable, int32]
	Version            db.Col[*ExpenseTable, int16]
	UpdatedBy          db.Col[*ExpenseTable, int32]
	Created            db.Col[*ExpenseTable, int32]
	CreatedBy          db.Col[*ExpenseTable, int32]
	AccountCode        db.Col[*ExpenseTable, int32]
	Period             db.Col[*ExpenseTable, int16]
	// SameDayCashBankID is the cash bank of the payment that settled the expense on its AccountingDate.
	SameDayCashBankID db.Col[*ExpenseTable, int32]
	ProductionOrderID db.Col[*ExpenseTable, int32]
	SiteID            db.Col[*ExpenseTable, int16]
	Origin            db.Col[*ExpenseTable, int8]
}

func (e ExpenseTable) GetSchema() db.TableSchema {
	return db.TableSchema{
		ID:           13,
		Name:         "expenses",
		Partition:    e.CompanyID,
		UseSequences: true,
		// A period's supplies reception of an older expense reaches it through the by-IDs cache.
		CacheByIDs: true,
		Keys:       db.Cols(e.ID.Autoincrement(0)),
		// Sizes the Status slot of the delta index. 3 = posted non-cash (depreciation).
		FixedValues: []db.FixedValues{
			{Col: e.Status, Min: 0, Max: 3},
			{Col: e.Period, Min: 0, Max: 9912},
			{Col: e.Origin, Min: 0, Max: 2},
		},
		Indexes: []db.Index{
			// A schedule's periods, read by POST.expense-schedule-periods to create the missing ones.
			{Type: db.TypeCacheGroup, Keys: db.Cols(e.ExpenseScheduledID)},
			// An asset's depreciation ledger: one cache group per asset.
			{Type: db.TypeCacheGroup, Keys: db.Cols(e.AssetID)},
			// Status is the sync filter: a first sync lists the statuses the handler asks for.
			{Type: db.TypeDelta, Keys: db.Cols(e.Status)},
			// One log per accounting period: GET.accounting-operations syncs a month through it.
			{Type: db.TypeDelta, Keys: db.Cols(e.Period, e.Status)},
			// One log per origin: GET.expenses?origin= syncs the scheduled periods and the tax payments.
			{Type: db.TypeDelta, Keys: db.Cols(e.Origin, e.Status)},
			// The Registro de Compras reads a period of documents, one indexed read per day.
			{Type: db.TypeCacheGroup, Keys: db.Cols(e.DocIssueDate)},
		},
		DataFrames: []db.DataFrame{{
			Shared: CashDocumentsFrame, Version: 2, ToFrames: db.ToFrames((*Expense).ToCashDocumentFrames),
			OwnedRows: OwnedCashDocumentKinds(CashDocumentKindExpenseOpen, CashDocumentKindExpenseSettled,
				CashDocumentKindScheduledExpenseOpen, CashDocumentKindScheduledExpenseSettled),
		}},
	}
}

// ToCashDocumentFrames is what the expense adds to the cash-documents frame: cash spending only. A tax
// payment (401x, Origin 2) is synced apart through GET.expenses?origin=2, depreciation moves no cash, and a removed or posted
// expense adds nothing. A schedule's period writes its own Kinds, which the forecast's history skips
// (the schedule projects them). The open part is what its payments left.
func (e *Expense) ToCashDocumentFrames(lines []CashDocumentFrame) []CashDocumentFrame {
	isCashSpending := e.Type == ExpenseTypeSimple || e.Type == ExpenseTypeInventory
	isLive := e.Status == 1 || e.Status == 2
	if !isCashSpending || !isLive || IsTaxPayableAccount(e.AccountCode) {
		return lines
	}
	openKind, settledKind := CashDocumentKindExpenseOpen, CashDocumentKindExpenseSettled
	if e.ExpenseScheduledID != 0 {
		openKind, settledKind = CashDocumentKindScheduledExpenseOpen, CashDocumentKindScheduledExpenseSettled
	}
	return AppendCashDocumentFrames(lines, CashDocument{
		Date: e.Date, SiteID: e.SiteID, OpenKind: openKind, SettledKind: settledKind, Purpose: e.PurchasePurpose(),
		DueDate: e.DueDate, DocumentDate: e.DocIssueDate, IsForeignCurrency: e.CurrencyType == CurrencyUSD,
		Groups: PurchaseCashGroups(e.PurchaseDocument(), e.Amount), OpenAmount: e.Amount - e.PaidAmount,
	})
}

// PurchasePurpose is what the expense buys: its category says merchandise outright; an inventory
// expense bought a supply, whose account tells supplies, equipment or other; a simple expense
// (rent, services) is other.
func (e *Expense) PurchasePurpose() int8 {
	if e.CategoryID == ExpenseCategoryMerchandise {
		return PurchasePurposeMerchandise
	}
	if e.Type == ExpenseTypeInventory {
		return PurchasePurposeOfAccount(e.AccountCode)
	}
	return PurchasePurposeOther
}

// IsTaxPayableAccount is true for the 401x accounts (tributos por pagar): a payment of IGV, renta or
// another tax to the State, which the cash flow forecast projects from the tax rules, not from history.
func IsTaxPayableAccount(accountCode int32) bool {
	return strings.HasPrefix(strconv.Itoa(int(accountCode)), "401")
}

func (e *Expense) PurchaseDocument() PurchaseDocument {
	return PurchaseDocument{
		DocType: e.DocType, DocSeries: e.DocSeries, DocNumber: e.DocNumber, DocIssueDate: e.DocIssueDate,
		TaxableAmount: e.TaxableAmount, TaxAmount: e.TaxAmount, UntaxedAmount: e.UntaxedAmount,
		OtherAmount: e.OtherAmount, CurrencyType: e.CurrencyType, ExchangeRate: e.ExchangeRate,
	}
}

func (e *Expense) SetPurchaseDocument(document PurchaseDocument) {
	e.DocType, e.DocSeries, e.DocNumber = document.DocType, document.DocSeries, document.DocNumber
	e.DocIssueDate = document.DocIssueDate
	e.TaxableAmount, e.TaxAmount = document.TaxableAmount, document.TaxAmount
	e.UntaxedAmount, e.OtherAmount = document.UntaxedAmount, document.OtherAmount
	e.CurrencyType, e.ExchangeRate = document.CurrencyType, document.ExchangeRate
}
