package types

import (
	business "app/business/types"
	"app/db"
	finance "app/finance/types"
)

// Payment lifecycle of the acquisition, tracked on the asset itself. An asset is not an
// expense: buying one is cash turning into a balance-sheet item, not a cost, so the money
// owed for it lives here rather than in the expense register. Only depreciation is an expense.
const (
	AssetPaymentNone    int8 = 0 // Donated or contributed — no cash was ever owed.
	AssetPaymentPending int8 = 1 // Owed, in full or in part.
	AssetPaymentPaid    int8 = 2 // Settled.
)

// Asset lifecycle. An asset that is fully depreciated is still owned and still in the
// warehouse; only disposal removes it from the balance sheet.
const (
	AssetStatusRemoved          int8 = 0
	AssetStatusActive           int8 = 1
	AssetStatusFullyDepreciated int8 = 2
	AssetStatusDisposed         int8 = 3
)

// Asset is the accounting overlay on a stock row. The asset's *existence* is its stock —
// a ProductStock bucket when it is tracked as a group, a ProductStockDetail row when it
// has a serial — and this table holds only what stock cannot:
//
//   - Stock has no monetary or acquisition-date columns.
//   - The stock key packs WarehouseID, so a transfer would change the row's identity.
//   - ProductStock.SelfParse zeroes Status at quantity 0, so disposal would delete the
//     history the balance sheet still needs to read.
//
// Hence an autoincrement ID of its own, with (ProductID, SerialNumber) as the stable
// pointer back at the stock row and WarehouseID as a mutable mirror of where it is now.
type Asset struct {
	db.TableStruct[AssetTable, Asset]
	CompanyID int32 `cb:"1"`
	ID        int32 `cb:"2"`
	// The supply this instantiates: a Product row with Status = 2 and DepreciationMonths > 0.
	ProductID int32 `cb:"3"`
	// Empty when the acquisition is tracked as a group rather than per unit. Whether a serial
	// was entered is what decides granularity: one Asset per unit, or one per acquisition lot.
	SerialNumber string `cb:"4"`
	Quantity     int32  `cb:"5"` // 1 when serial-tracked; N for a grouped lot.
	WarehouseID  int32  `cb:"6"`
	Name         string `cb:"7"`
	Description  string `cb:"8"`
	SupplierID   int32  `cb:"9"`
	// The acquisition's own money, kept here rather than in an Expense row. 0 = donated:
	// nothing was owed, and PaymentStatus stays AssetPaymentNone.
	PurchaseAmount int32 `cb:"10"`
	PaidAmount     int32 `cb:"11"` // Server-maintained sum of payments applied.
	// The supplier's comprobante — the Registro de Compras row. See finance.PurchaseDocument.
	// The amounts are this row's share: an acquisition split into one row per serial splits
	// its factura the same way, and the book sums the rows back by document. The document's
	// currency is CurrencyType, and its total must equal PurchaseAmount.
	ProviderSnapshotID int32  `cb:"12"` // Frozen supplier identity (RCE fields 12-14).
	DocType            int8   `cb:"13"`
	DocSeries          string `cb:"14"`
	DocNumber          int64  `cb:"15"`
	DocIssueDate       int16  `cb:"16"`
	TaxableAmount      int32  `cb:"17"`
	TaxAmount          int32  `cb:"18"`
	UntaxedAmount      int32  `cb:"19"`
	OtherAmount        int32  `cb:"20"`
	ExchangeRate       int32  `cb:"21"`
	PaymentStatus      int8   `cb:"22"`
	DueDate            int16  `cb:"23"`
	// The real acquisition date, which is not Created: a donated or backdated asset is
	// registered long after it was acquired, and the schedule has to run from the latter.
	AcquisitionDate int16 `cb:"24"`
	// Book value at acquisition, in cents. Independent of what was paid.
	AcquisitionValue int32 `cb:"25"`
	// Copied from the Product at acquisition, so editing the catalog later never rewrites
	// the schedule of an asset already in service.
	DepreciationMonths int16 `cb:"26"`
	CurrencyType       int8  `cb:"27"` // 1 = PEN, 2 = USD.
	// Server-maintained running sum, and the UnixDay of the last period generated — which is
	// what makes lazy generation idempotent.
	AccumulatedDepreciation int32 `cb:"28"`
	LastDepreciationDate    int16 `cb:"29"`
	DisposalDate            int16 `cb:"30"` // 0 = still held.

	Status  int8  `json:"ss" cb:"ss,31"`
	Updated int32 `json:"upd" cb:"upd,32"`
	Version int16 `json:"ver" cb:"ver,33"`
	// Metadata is set only on the delta log records a Delta() read appends.
	Metadata  *string `json:"mdt" cb:"mdt,34"`
	UpdatedBy int32   `cb:"35"`
	Created   int32   `cb:"36"`
	CreatedBy int32   `cb:"37"`
	// AccountCode is the 33x it is booked under, which also names its depreciation pair.
	AccountCode int32 `cb:"38"`
	// SameDayCashBankID is the cash bank of the one payment that settled the whole purchase on its
	// AccountingDate; 0 when no payment did. See finance.SameDaySettlement.
	SameDayCashBankID int32 `cb:"39"`
	// SiteID is the site of WarehouseID (0 without one), set by StampSiteID on every write that sets
	// the warehouse: what the cash-documents frame sums by, since its ToFrames reads only the asset.
	SiteID int16 `cb:"40"`
}

// StampSiteID sets SiteID from the asset's warehouse: 0 without one, else its site, refusing a
// warehouse that doesn't exist.
func (e *Asset) StampSiteID() error {
	if e.WarehouseID == 0 {
		e.SiteID = 0
		return nil
	}
	siteIDByWarehouseID, err := business.SiteIDsOfWarehouses(e.CompanyID, []int32{e.WarehouseID})
	if err != nil {
		return err
	}
	e.SiteID = siteIDByWarehouseID[e.WarehouseID]
	return nil
}

// ToCashDocumentFrames is what the acquisition adds to the cash-documents frame while the asset is
// held and was bought (a donation owes nothing): its price by tax group from its comprobante, the open
// part what is still owed, due on DueDate.
func (e *Asset) ToCashDocumentFrames(lines []finance.CashDocumentFrame) []finance.CashDocumentFrame {
	isHeld := e.Status == AssetStatusActive || e.Status == AssetStatusFullyDepreciated
	if !isHeld || e.PaymentStatus == AssetPaymentNone {
		return lines
	}
	return finance.AppendCashDocumentFrames(lines, finance.CashDocument{
		Date: e.AcquisitionDate, SiteID: e.SiteID, OpenKind: finance.CashDocumentKindAssetOpen,
		SettledKind: finance.CashDocumentKindAssetSettled, DueDate: e.DueDate, DocumentDate: e.DocIssueDate,
		IsForeignCurrency: e.CurrencyType == finance.CurrencyUSD,
		Groups:            finance.PurchaseCashGroups(e.PurchaseDocument(), e.PurchaseAmount), OpenAmount: e.PendingAmount(),
	})
}

// AccountingDate is the day the acquisition is booked on: its comprobante's date, else the day
// it was acquired.
func (e *Asset) AccountingDate() int16 {
	if e.DocIssueDate != 0 {
		return e.DocIssueDate
	}
	return e.AcquisitionDate
}

type AssetTable struct {
	db.TableStruct[AssetTable, Asset]
	CompanyID               db.Col[*AssetTable, int32]
	ID                      db.Col[*AssetTable, int32]
	ProductID               db.Col[*AssetTable, int32]
	SerialNumber            db.Col[*AssetTable, string]
	Quantity                db.Col[*AssetTable, int32]
	WarehouseID             db.Col[*AssetTable, int32]
	Name                    db.Col[*AssetTable, string]
	Description             db.Col[*AssetTable, string]
	SupplierID              db.Col[*AssetTable, int32]
	PurchaseAmount          db.Col[*AssetTable, int32]
	PaidAmount              db.Col[*AssetTable, int32]
	ProviderSnapshotID      db.Col[*AssetTable, int32]
	DocType                 db.Col[*AssetTable, int8]
	DocSeries               db.Col[*AssetTable, string]
	DocNumber               db.Col[*AssetTable, int64]
	DocIssueDate            db.Col[*AssetTable, int16]
	TaxableAmount           db.Col[*AssetTable, int32]
	TaxAmount               db.Col[*AssetTable, int32]
	UntaxedAmount           db.Col[*AssetTable, int32]
	OtherAmount             db.Col[*AssetTable, int32]
	ExchangeRate            db.Col[*AssetTable, int32]
	PaymentStatus           db.Col[*AssetTable, int8]
	DueDate                 db.Col[*AssetTable, int16]
	AcquisitionDate         db.Col[*AssetTable, int16]
	AcquisitionValue        db.Col[*AssetTable, int32]
	DepreciationMonths      db.Col[*AssetTable, int16]
	CurrencyType            db.Col[*AssetTable, int8]
	AccumulatedDepreciation db.Col[*AssetTable, int32]
	LastDepreciationDate    db.Col[*AssetTable, int16]
	DisposalDate            db.Col[*AssetTable, int16]
	Status                  db.Col[*AssetTable, int8]
	Updated                 db.Col[*AssetTable, int32]
	Version                 db.Col[*AssetTable, int16]
	UpdatedBy               db.Col[*AssetTable, int32]
	Created                 db.Col[*AssetTable, int32]
	CreatedBy               db.Col[*AssetTable, int32]
	AccountCode             db.Col[*AssetTable, int32]
	// SameDayCashBankID is the cash bank of the payment that settled the asset on its AccountingDate.
	SameDayCashBankID db.Col[*AssetTable, int32]
	SiteID            db.Col[*AssetTable, int16]
}

func (e AssetTable) GetSchema() db.TableSchema {
	return db.TableSchema{
		ID:         52,
		Name:       "accounting_asset",
		Partition:  e.CompanyID,
		CacheByIDs: true,
		Keys:       db.Cols(e.ID.Autoincrement(0)),
		// Delta() enumerates its filter column, so every Status value must be declared.
		FixedValues: []db.FixedValues{
			{Col: e.Status, Min: 0, Max: 3},
			{Col: e.PaymentStatus, Min: 0, Max: 2},
		},
		Indexes: []db.Index{
			{Type: db.TypeDelta, Keys: db.Cols(e.Status)},
			// The assets still owed (GET.receivables-payables): PaymentStatus pinned to Pending by an
			// equality, Status (Active, FullyDepreciated) by the Delta() values, so a disposed or
			// removed asset leaves the slice.
			{Type: db.TypeDelta, Keys: db.Cols(e.PaymentStatus, e.Status)},
			// "Which assets exist for this supply?" — the Activos list groups by catalog row.
			{Type: db.TypeLocalIndex, Keys: db.Cols(e.ProductID)},
			// Serial lookup, for resolving an asset from the stock detail row it shadows.
			{Type: db.TypeLocalIndex, Keys: db.Cols(e.SerialNumber)},
			// The Registro de Compras reads a period of documents, one indexed read per day.
			{Type: db.TypeCacheGroup, Keys: db.Cols(e.DocIssueDate)},
		},
		DataFrames: []db.DataFrame{{
			Shared: finance.CashDocumentsFrame, Version: 1, ToFrames: db.ToFrames((*Asset).ToCashDocumentFrames),
			OwnedRows: finance.OwnedCashDocumentKinds(finance.CashDocumentKindAssetOpen, finance.CashDocumentKindAssetSettled),
		}},
	}
}

func (e *Asset) PurchaseDocument() finance.PurchaseDocument {
	return finance.PurchaseDocument{
		DocType: e.DocType, DocSeries: e.DocSeries, DocNumber: e.DocNumber, DocIssueDate: e.DocIssueDate,
		TaxableAmount: e.TaxableAmount, TaxAmount: e.TaxAmount, UntaxedAmount: e.UntaxedAmount,
		OtherAmount: e.OtherAmount, CurrencyType: e.CurrencyType, ExchangeRate: e.ExchangeRate,
	}
}

func (e *Asset) SetPurchaseDocument(document finance.PurchaseDocument) {
	e.DocType, e.DocSeries, e.DocNumber = document.DocType, document.DocSeries, document.DocNumber
	e.DocIssueDate = document.DocIssueDate
	e.TaxableAmount, e.TaxAmount = document.TaxableAmount, document.TaxAmount
	e.UntaxedAmount, e.OtherAmount = document.UntaxedAmount, document.OtherAmount
	e.CurrencyType, e.ExchangeRate = document.CurrencyType, document.ExchangeRate
}

// PendingAmount is what is still owed on the acquisition. Nothing is owed on a donation.
func (e *Asset) PendingAmount() int32 {
	pending := e.PurchaseAmount - e.PaidAmount
	if pending < 0 {
		return 0
	}
	return pending
}

// BookValue is what the asset is still worth: acquisition cost less everything depreciated
// so far. Never negative — the final period is sized to land exactly on zero.
func (e *Asset) BookValue() int32 {
	remaining := e.AcquisitionValue - e.AccumulatedDepreciation
	if remaining < 0 {
		return 0
	}
	return remaining
}
