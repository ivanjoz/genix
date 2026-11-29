package types

import (
	finance "app/finance/types"
	"slices"
	"testing"
)

func TestPurchaseOrderPurposeValues(t *testing.T) {
	order := PurchaseOrder{Lines: []PurchaseOrderLine{
		{ProductID: 1, Quantity: 2, Price: 500},                     // a product: merchandise
		{ProductID: 2, Quantity: 1, Price: 300, AccountCode: 6021},  // a raw material: supplies
		{ProductID: 3, Quantity: 4, Price: 100},                     // merchandise again, summed
		{ProductID: 4, Quantity: 1, Price: 2000, AccountCode: 3361}, // equipment
	}}
	expected := []finance.CashDocumentPurposeValue{
		{Purpose: finance.PurchasePurposeMerchandise, Value: 1400}, {Purpose: finance.PurchasePurposeSupplies, Value: 300},
		{Purpose: finance.PurchasePurposeEquipment, Value: 2000},
	}
	if purposeValues := order.PurposeValues(); !slices.Equal(purposeValues, expected) {
		t.Fatalf("got %+v", purposeValues)
	}
}
