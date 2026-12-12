package types

import (
	"testing"
	"time"
)

func unixDayOf(year int, month time.Month, day int) int16 {
	return int16(time.Date(year, month, day, 0, 0, 0, 0, time.UTC).Unix() / 86400)
}

// December 2026 falls due in January 2027 (SUNAT's 2026 page).
func december2026DueDays() []int16 {
	dueDays := []int16{}
	for _, day := range []int{18, 19, 20, 20, 21, 21, 22, 22, 25, 25, 26} {
		dueDays = append(dueDays, unixDayOf(2027, time.January, day))
	}
	return dueDays
}

func TestValidateTaxDueDays(t *testing.T) {
	if err := ValidateTaxDueDays(2612, december2026DueDays()); err != nil {
		t.Fatalf("the December 2026 schedule should be valid: %v", err)
	}

	if ValidateTaxDueDays(2612, december2026DueDays()[:10]) == nil {
		t.Error("a schedule without the buenos contribuyentes column was accepted")
	}

	insidePeriod := december2026DueDays()
	insidePeriod[3] = unixDayOf(2026, time.December, 31)
	if ValidateTaxDueDays(2612, insidePeriod) == nil {
		t.Error("a deadline inside the period it declares was accepted")
	}

	if ValidateTaxDueDays(2613, december2026DueDays()) == nil {
		t.Error("period 2613 was accepted")
	}
}
