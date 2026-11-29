package types

import (
	"app/db"
	hr "app/hr/types"
	"testing"
)

func TestPayrollCashOf(t *testing.T) {
	payslips := []hr.Payslip{{NetPay: 250000, Lines: []hr.PayslipLine{
		{Kind: hr.ConceptKindEarning, Amount: 300000},
		{Kind: hr.ConceptKindEarning, Amount: 120000, OutsideNetPay: true},
		{Kind: hr.ConceptKindDeduction, Amount: 39000, PayableAccountCode: PCGEOnpPayable},
		{Kind: hr.ConceptKindDeduction, Amount: 11000, PayableAccountCode: PCGEStaffAdvances},
		{Kind: hr.ConceptKindEmployer, Amount: 27000, PayableAccountCode: PCGEEssaludPayable},
	}}}
	cash := PayrollCashOf(payslips)
	if cash.NetPay != 250000 || cash.Cts != 120000 {
		t.Fatalf("net pay / CTS: got %d %d", cash.NetPay, cash.Cts)
	}
	if cash.Contributions[PCGEOnpPayable] != 39000 || cash.Contributions[PCGEEssaludPayable] != 27000 || len(cash.Contributions) != 2 {
		t.Fatalf("an advance settled by a deduction moves no cash: got %v", cash.Contributions)
	}
}

func TestPayrollCashProjectionIDPacking(t *testing.T) {
	// The hand-packed ID must be the one the ORM packs from the schema's KeyIntPacking.
	id := PackPayrollCashProjectionID(2611, PayrollCashKindContribution, 40311)
	components := db.DecodePackedKey[PayrollCashProjection](id)
	if len(components) != 3 || components[0].Value != 2611 || components[1].Value != int64(PayrollCashKindContribution) ||
		components[2].Value != 40311 {
		t.Fatalf("packed ID decodes to %+v", components)
	}
}

func TestValidateCashFlowEntry(t *testing.T) {
	entry := CashFlowEntry{Name: " Dividendos ", Kind: CashFlowEntryDividend, Date: 20000, CurrencyType: CurrencyPEN, Amount: 5000}
	if err := ValidateCashFlowEntry(&entry); err == nil {
		t.Fatal("a dividend must be an outflow")
	}
	entry.Amount = -5000
	if err := ValidateCashFlowEntry(&entry); err != nil || entry.Name != "Dividendos" {
		t.Fatalf("valid entry rejected: %v", err)
	}
}
