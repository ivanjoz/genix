package base

import (
	accountingTypes "app/accounting/types"
	"testing"
	"time"
)

// Catches transcription typos in the SUNAT schedule: every deadline is a business day, digits share
// a day in pairs (2–3, 4–5, 6–7, 8–9), the days never go backwards across the columns, and every row
// passes the handler's validation.
func TestSunatDueDays2026AreConsistent(t *testing.T) {
	if len(sunatDueDays2026) != 12 {
		t.Fatalf("expected the 12 periods of 2026, got %d", len(sunatDueDays2026))
	}
	for period, daysOfMonth := range sunatDueDays2026 {
		dueDays := sunatDueDaysOf(period, daysOfMonth)
		for column, dueDay := range dueDays {
			if weekday := time.Unix(int64(dueDay)*86400, 0).UTC().Weekday(); weekday == time.Saturday || weekday == time.Sunday {
				t.Errorf("period %d column %d falls on a %s", period, column, weekday)
			}
			if column > 0 && dueDay < dueDays[column-1] {
				t.Errorf("period %d column %d is earlier than column %d", period, column, column-1)
			}
		}
		for _, pairedDigit := range []int{2, 4, 6, 8} {
			if daysOfMonth[pairedDigit] != daysOfMonth[pairedDigit+1] {
				t.Errorf("period %d: digits %d and %d should share a day", period, pairedDigit, pairedDigit+1)
			}
		}
		if err := accountingTypes.ValidateTaxDueDays(period, dueDays); err != nil {
			t.Errorf("period %d: %v", period, err)
		}
	}
}
