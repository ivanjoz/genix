package finance

import (
	"app/accounting"
	business "app/business/types"
	"app/core"
	crmTypes "app/crm/types"
	"app/db"
	financeModule "app/finance"
	financeTypes "app/finance/types"
	production "app/production/types"
	"app/seeds/base"
	"app/seeds/runner"
	_ "embed"
	"encoding/json"
	"fmt"
	"time"
)

//go:embed expense_suppliers.json
var expenseSupplierSeedJSON []byte

type expenseCadence int8

const (
	// A monthly bill that lives as an expense schedule: the period is materialized by the
	// schedule, and the supplier's bill is attached to it when it arrives.
	cadenceScheduledMonthly expenseCadence = iota + 1
	cadenceMonthlyDay
	cadenceQuarterlyDay
	cadenceWeekday
	cadenceRandomDay
	// The month's IGV and income-tax prepayment, computed from the previous month's activity.
	cadenceMonthlyTax
)

// expenseTemplate is one kind of expense the business incurs. Amounts are gross, in cents.
type expenseTemplate struct {
	key         string
	name        string
	categoryID  int8
	accountCode int32
	supplierRUC string // empty: no supplier, which only a document-less expense allows
	docType     int8
	docSeries   string
	minAmount   int32
	maxAmount   int32
	cadence     expenseCadence
	// Day of the month for the monthly cadences (past the month's end means its last day),
	// weekday 1=Mon..7=Sun for the weekly one.
	day int
	// Percent chance per day, for cadenceRandomDay.
	dailyChance  int
	payAfterDays int16
	isInventory  bool
	// storeNumber books the bill under the site of the store's warehouse (1-based into
	// Config.WarehouseIDs); 0 books it to the whole company. An inventory purchase takes its
	// warehouse's site on its own.
	storeNumber int
}

// expenseTemplates is the minimarket's cost structure. The accounts follow the PCGE: 63x services
// by third parties, 64x taxes that are a cost, 40x taxes that settle a liability, 60x supplies.
var expenseTemplates = []expenseTemplate{
	{key: "rent-store-1", name: "Alquiler local Tienda 1", categoryID: 1, accountCode: 6352, supplierRUC: "20604511201",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F001", minAmount: 850000, maxAmount: 850000,
		cadence: cadenceScheduledMonthly, day: 1, payAfterDays: 2, storeNumber: 1},
	{key: "rent-store-2", name: "Alquiler local Tienda 2", categoryID: 1, accountCode: 6352, supplierRUC: "20604511202",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F001", minAmount: 620000, maxAmount: 620000,
		cadence: cadenceScheduledMonthly, day: 1, payAfterDays: 3, storeNumber: 2},
	{key: "electricity", name: "Energía eléctrica", categoryID: 2, accountCode: 6361, supplierRUC: "20604511203",
		docType: financeTypes.PurchaseDocTypeUtilityBill, docSeries: "S001", minAmount: 240000, maxAmount: 330000,
		cadence: cadenceScheduledMonthly, day: 8, payAfterDays: 12},
	{key: "water", name: "Agua potable y alcantarillado", categoryID: 2, accountCode: 6363, supplierRUC: "20604511204",
		docType: financeTypes.PurchaseDocTypeUtilityBill, docSeries: "S002", minAmount: 38000, maxAmount: 52000,
		cadence: cadenceScheduledMonthly, day: 12, payAfterDays: 14},
	{key: "internet", name: "Internet fibra óptica", categoryID: 2, accountCode: 6365, supplierRUC: "20604511205",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F701", minAmount: 18990, maxAmount: 18990,
		cadence: cadenceScheduledMonthly, day: 5},
	{key: "phone", name: "Telefonía móvil", categoryID: 2, accountCode: 6364, supplierRUC: "20604511206",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F702", minAmount: 12900, maxAmount: 14500,
		cadence: cadenceScheduledMonthly, day: 18},
	{key: "accounting", name: "Honorarios contables", categoryID: 9, accountCode: 6323, supplierRUC: "10457812301",
		docType: financeTypes.PurchaseDocTypeFeeReceipt, docSeries: "E001", minAmount: 120000, maxAmount: 120000,
		cadence: cadenceScheduledMonthly, day: 28, payAfterDays: 2},
	{key: "security", name: "Servicio de seguridad", categoryID: 9, accountCode: 638, supplierRUC: "20604511208",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F003", minAmount: 350000, maxAmount: 350000,
		cadence: cadenceScheduledMonthly, day: 28, payAfterDays: 5},
	{key: "cleaning", name: "Servicio de limpieza", categoryID: 9, accountCode: 638, supplierRUC: "20604511209",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F004", minAmount: 180000, maxAmount: 180000,
		cadence: cadenceScheduledMonthly, day: 28, payAfterDays: 5},
	{key: "pos-software", name: "Licencia sistema POS", categoryID: 10, accountCode: 639, supplierRUC: "20604511214",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F005", minAmount: 9900, maxAmount: 9900,
		cadence: cadenceScheduledMonthly, day: 3},

	{key: "advertising", name: "Publicidad (volantes y redes sociales)", categoryID: 8, accountCode: 6371, supplierRUC: "20604511210",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F006", minAmount: 40000, maxAmount: 120000,
		cadence: cadenceRandomDay, dailyChance: 7, payAfterDays: 7},
	{key: "freight", name: "Fletes y movilidad", categoryID: 7, accountCode: 6311, supplierRUC: "20604511211",
		docType: financeTypes.PurchaseDocTypeBoleta, docSeries: "B001", minAmount: 3000, maxAmount: 15000,
		cadence: cadenceWeekday, day: 6},
	{key: "refrigeration", name: "Mantenimiento de equipos de frío", categoryID: 6, accountCode: 6343, supplierRUC: "20604511212",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F007", minAmount: 35000, maxAmount: 90000,
		cadence: cadenceRandomDay, dailyChance: 4, payAfterDays: 10},
	{key: "supplies", name: "Compra de insumos", categoryID: 4, supplierRUC: "20604511213",
		docType: financeTypes.PurchaseDocTypeFactura, docSeries: "F008", cadence: cadenceRandomDay, dailyChance: 30,
		payAfterDays: 15, isInventory: true},
	{key: "bank-fees", name: "Comisiones bancarias", categoryID: 10, accountCode: 639,
		minAmount: 2500, maxAmount: 6000, cadence: cadenceMonthlyDay, day: 31},
	{key: "itf", name: "Impuesto a las transacciones financieras", categoryID: 5, accountCode: 6412,
		minAmount: 1500, maxAmount: 4000, cadence: cadenceMonthlyDay, day: 31},
	{key: "municipal", name: "Arbitrios municipales", categoryID: 5, accountCode: 643,
		minAmount: 45000, maxAmount: 45000, cadence: cadenceQuarterlyDay, day: 28},
	{key: "igv", name: "Pago de IGV del mes anterior", categoryID: 5, accountCode: 40111,
		cadence: cadenceMonthlyTax, day: 15},
	{key: "income-tax", name: "Pago a cuenta del Impuesto a la Renta", categoryID: 5, accountCode: 40171,
		cadence: cadenceMonthlyTax, day: 15},
}

// prepareExpenses seeds the expense suppliers, loads the supplies the inventory purchases buy, and
// makes sure every monthly bill has its expense schedule.
func prepareExpenses(run *runner.Run) error {
	supplierSeeds := []runner.PartySeed{}
	if err := json.Unmarshal(expenseSupplierSeedJSON, &supplierSeeds); err != nil {
		return core.Err("error al leer el JSON de proveedores de gastos:", err)
	}
	// A supplier's credit days are how long its bills wait to be paid, so an expense saved without a due
	// date falls due on the day the run pays it.
	creditDaysByRUC := map[string]int16{}
	for _, template := range expenseTemplates {
		creditDaysByRUC[template.supplierRUC] = max(creditDaysByRUC[template.supplierRUC], template.payAfterDays)
	}
	for seedIndex := range supplierSeeds {
		supplierSeeds[seedIndex].CreditDays = creditDaysByRUC[supplierSeeds[seedIndex].RegistryNumber]
	}
	suppliers, err := base.SaveAndLoadParties(run, supplierSeeds, crmTypes.ClientProviderTypeProvider)
	if err != nil {
		return core.Err("No se pudieron sembrar los proveedores de gastos:", err)
	}
	run.ExpenseSupplierByRUC = map[string]int32{}
	for _, supplier := range suppliers {
		run.ExpenseSupplierByRUC[supplier.RegistryNumber] = supplier.ID
	}
	for _, template := range expenseTemplates {
		if template.supplierRUC != "" && run.ExpenseSupplierByRUC[template.supplierRUC] == 0 {
			return core.Err("el gasto", template.key, "apunta a un proveedor que no se sembró:", template.supplierRUC)
		}
	}

	// Consumables only: a depreciable supply is bought as a fixed asset, never as an expense.
	supplies := []production.Product{}
	supplyQuery := db.Query(&supplies)
	supplyQuery.Select(supplyQuery.ID, supplyQuery.Name, supplyQuery.Price, supplyQuery.DepreciationMonths).
		CompanyID.Equals(run.UserToken.CompanyID).Status.Equals(production.ProductStatusSupply)
	if err := supplyQuery.Exec(); err != nil {
		return core.Err("error al consultar los insumos:", err)
	}
	run.ExpenseSupplies = []production.Product{}
	for _, supply := range supplies {
		if supply.DepreciationMonths == 0 && supply.Price > 0 {
			run.ExpenseSupplies = append(run.ExpenseSupplies, supply)
		}
	}
	if len(run.ExpenseSupplies) == 0 {
		return core.Err("no hay insumos consumibles: el catálogo de insumos de base está vacío")
	}
	return ensureExpenseSchedules(run)
}

// ensureExpenseSchedules creates the schedule of every monthly bill that does not exist yet,
// matched by name, starting on the first simulated day so each month gets its period.
func ensureExpenseSchedules(run *runner.Run) error {
	request := run.MakeRequest("GET.expenses-scheduled", nil, "")
	storedSchedules := []financeTypes.ExpenseScheduled{}
	if err := runner.DecodeResponse(run.Send(request, financeModule.GetExpensesScheduled), &storedSchedules); err != nil {
		return err
	}
	run.ExpenseScheduleByKey = map[string]int32{}
	scheduleIDByName := map[string]int32{}
	for _, schedule := range storedSchedules {
		if schedule.Status == 1 {
			scheduleIDByName[schedule.Name] = schedule.ID
		}
	}

	firstUnixDay := core.TimeToFechaUnix(run.RealNow) - int16(run.Config.Days-1)
	for _, template := range expenseTemplates {
		if template.cadence != cadenceScheduledMonthly {
			continue
		}
		if scheduleID := scheduleIDByName[template.name]; scheduleID > 0 {
			run.ExpenseScheduleByKey[template.key] = scheduleID
			continue
		}
		siteID, err := expenseTemplateSiteID(run, template)
		if err != nil {
			return err
		}
		schedule := financeTypes.ExpenseScheduled{
			SiteID:       siteID,
			Name:         template.name,
			CategoryID:   template.categoryID,
			AccountCode:  template.accountCode,
			SupplierID:   run.ExpenseSupplierByRUC[template.supplierRUC],
			CurrencyType: financeTypes.CurrencyPEN,
			Amount:       (template.minAmount + template.maxAmount) / 2,
			// Monthly cadence (2) on the template's day.
			Frequency: int16(200 + template.day),
			StartDate: firstUnixDay,
		}
		bodyBytes, err := json.Marshal(schedule)
		if err != nil {
			return err
		}
		createRequest := run.MakeRequest("POST.expenses-scheduled", nil, string(bodyBytes))
		createdSchedule := financeTypes.ExpenseScheduled{}
		if err := runner.DecodeResponse(run.Send(createRequest, financeModule.PostExpensesScheduled), &createdSchedule); err != nil {
			return core.Err("no se pudo crear el gasto programado", template.name, ":", err)
		}
		run.ExpenseScheduleByKey[template.key] = createdSchedule.ID
	}
	return nil
}

// expenseTemplateSiteID is the site a template's bills are booked under: its store's warehouse's site,
// or 0 (the whole company) for a template with no store.
func expenseTemplateSiteID(run *runner.Run, template expenseTemplate) (int16, error) {
	if template.storeNumber <= 0 {
		return 0, nil
	}
	if template.storeNumber > len(run.Config.WarehouseIDs) {
		return 0, core.Err("el gasto", template.key, "apunta a la tienda", template.storeNumber, "que no tiene almacén")
	}
	warehouseID := run.Config.WarehouseIDs[template.storeNumber-1]
	siteIDByWarehouseID, err := business.SiteIDsOfWarehouses(run.UserToken.CompanyID, []int32{warehouseID})
	if err != nil {
		return 0, err
	}
	return siteIDByWarehouseID[warehouseID], nil
}

// runExpensesStep settles the payments that fall due today, then books the day's expenses. Both
// checkpoint after every write.
func runExpensesStep(run *runner.Run, dayStart time.Time) error {
	unixDay := core.TimeToFechaUnix(dayStart)

	paymentTime := dayStart.Add(10*time.Hour + 15*time.Minute)
	for paymentIndex := 0; paymentIndex < len(run.State.PendingExpensePayments); {
		pendingPayment := run.State.PendingExpensePayments[paymentIndex]
		if pendingPayment.PayDay > unixDay {
			paymentIndex++
			continue
		}
		if err := payExpense(run, pendingPayment.ExpenseID, pendingPayment.Amount, paymentTime); err != nil {
			return err
		}
		paymentTime = paymentTime.Add(time.Second)
		run.State.PendingExpensePayments = append(run.State.PendingExpensePayments[:paymentIndex],
			run.State.PendingExpensePayments[paymentIndex+1:]...)
		if err := run.SaveState(); err != nil {
			return err
		}
	}

	if !run.State.ExpensePlanDrawn {
		run.State.ExpensePlan = planDayExpenses(run, dayStart)
		run.State.ExpensePlanDrawn = true
		if err := run.SaveState(); err != nil {
			return err
		}
	}

	for planIndex := run.State.CompletedExpenses; planIndex < len(run.State.ExpensePlan); planIndex++ {
		bookedAt := dayStart.Add(10*time.Hour + 30*time.Minute + time.Duration(planIndex)*time.Minute)
		if err := bookPlannedExpense(run, run.State.ExpensePlan[planIndex], bookedAt); err != nil {
			return core.Err("gasto", run.State.ExpensePlan[planIndex].TemplateKey, ":", err)
		}
		run.State.CompletedExpenses = planIndex + 1
		if err := run.SaveState(); err != nil {
			return err
		}
	}
	return nil
}

// planDayExpenses decides which expenses fall on this day and draws their amounts and payment
// outcome: most are paid in full, some partially, a few stay pending, as a real payables list.
func planDayExpenses(run *runner.Run, dayStart time.Time) []runner.PlannedExpense {
	unixDay := core.TimeToFechaUnix(dayStart)
	dayPlan := []runner.PlannedExpense{}

	for _, template := range expenseTemplates {
		if !expenseFallsOnDay(run, template, dayStart) {
			continue
		}
		planned := runner.PlannedExpense{TemplateKey: template.key}

		switch {
		case template.cadence == cadenceMonthlyTax:
			planned.Amount = previousMonthTax(run, template.key, dayStart)
			if planned.Amount <= 0 {
				continue
			}
		case template.isInventory:
			supply := run.ExpenseSupplies[run.Random.Intn(len(run.ExpenseSupplies))]
			planned.ProductID = supply.ID
			planned.WarehouseID = run.Config.WarehouseIDs[run.Random.Intn(len(run.Config.WarehouseIDs))]
			planned.Quantity = int32(5 + run.Random.Intn(26))
			planned.UnitPrice = supply.Price
			planned.Amount = planned.UnitPrice * planned.Quantity
		default:
			planned.Amount = int32(run.RandomInRange(int(template.minAmount), int(template.maxAmount)))
		}

		// A document-less charge (taxes, bank fees) is debited on the spot.
		paymentOutcome := run.Random.Intn(100)
		switch {
		case template.docType == financeTypes.PurchaseDocTypeNone || paymentOutcome < 85:
			planned.PayAmount = planned.Amount
		case paymentOutcome < 95:
			planned.PayAmount = planned.Amount / 2
		}
		planned.PayDay = unixDay + template.payAfterDays
		dayPlan = append(dayPlan, planned)
	}
	return dayPlan
}

func expenseFallsOnDay(run *runner.Run, template expenseTemplate, dayStart time.Time) bool {
	switch template.cadence {
	case cadenceScheduledMonthly, cadenceMonthlyDay, cadenceMonthlyTax:
		return runner.IsMonthDay(dayStart, template.day)
	case cadenceQuarterlyDay:
		return int(dayStart.Month())%3 == 0 && runner.IsMonthDay(dayStart, template.day)
	case cadenceWeekday:
		// Go counts Sunday as 0; the templates count it as 7.
		return (int(dayStart.Weekday())+6)%7+1 == template.day
	case cadenceRandomDay:
		return run.Random.Intn(100) < template.dailyChance
	}
	return false
}

// previousMonthTax computes the tax paid this month for the previous one, from the sales and
// purchases the run generated: IGV is the sales IGV less the purchases' tax credit, and the income
// tax prepayment is 1.5% of the net sales. A month the run did not cover owes nothing here.
func previousMonthTax(run *runner.Run, templateKey string, dayStart time.Time) int32 {
	previousMonthDay := core.TimeToFechaUnix(dayStart.AddDate(0, -1, 0))
	totals := run.State.TaxTotalsByPeriod[core.PeriodOfDay(previousMonthDay)]
	if totals == nil {
		return 0
	}
	if templateKey == "igv" {
		salesIGV := totals.SalesGross * 18 / 118
		return int32(max(salesIGV-totals.PurchaseTaxIGV, 0))
	}
	return int32(totals.SalesGross * 100 / 118 * 15 / 1000)
}

// bookPlannedExpense writes one planned expense through the route its kind uses, then pays it now
// or queues the payment for its day.
func bookPlannedExpense(run *runner.Run, planned runner.PlannedExpense, bookedAt time.Time) error {
	template := findExpenseTemplate(planned.TemplateKey)
	unixDay := core.TimeToFechaUnix(bookedAt)
	document := runner.MakePurchaseDocument(template.docType, template.docSeries,
		run.NextDocNumber(template.key), unixDay, planned.Amount)
	dueDay := unixDay + template.payAfterDays

	core.SetHistoricalUnix(bookedAt.Unix())
	bookedExpense := financeTypes.Expense{}
	var err error
	switch {
	case template.cadence == cadenceScheduledMonthly:
		bookedExpense, err = billSchedulePeriod(run, template, unixDay, dueDay, planned.Amount, document)
	case template.isInventory:
		bookedExpense, err = postInventoryExpense(run, template, planned, unixDay, document)
	default:
		siteID, siteErr := expenseTemplateSiteID(run, template)
		if siteErr != nil {
			return siteErr
		}
		// No DueDate: the server sets it from the supplier's credit days (its payAfterDays), the path
		// a user leaving it empty takes.
		expense := financeTypes.Expense{
			Name:         template.name,
			Type:         financeTypes.ExpenseTypeSimple,
			CategoryID:   template.categoryID,
			AccountCode:  template.accountCode,
			SupplierID:   run.ExpenseSupplierByRUC[template.supplierRUC],
			SiteID:       siteID,
			CurrencyType: financeTypes.CurrencyPEN,
			Date:         unixDay,
			Amount:       planned.Amount,
		}
		expense.SetPurchaseDocument(document)
		bookedExpense, err = postExpense(run, expense)
	}
	if err != nil {
		return err
	}
	run.AddPurchaseTax(unixDay, document.TaxAmount)
	run.State.Stats.Expenses++

	if planned.PayAmount <= 0 {
		return nil
	}
	if planned.PayDay <= unixDay {
		return payExpense(run, bookedExpense.ID, planned.PayAmount, bookedAt.Add(30*time.Second))
	}
	run.State.PendingExpensePayments = append(run.State.PendingExpensePayments,
		runner.PendingExpensePayment{ExpenseID: bookedExpense.ID, PayDay: planned.PayDay, Amount: planned.PayAmount})
	return nil
}

// billSchedulePeriod materializes the schedule's period for today (the clock is frozen on it) and
// attaches the supplier's bill: its actual amount, its comprobante and its due date.
func billSchedulePeriod(run *runner.Run, template expenseTemplate, unixDay int16, dueDay int16,
	amount int32, document financeTypes.PurchaseDocument) (financeTypes.Expense, error) {

	scheduleID := run.ExpenseScheduleByKey[template.key]
	request := run.MakeRequest("POST.expense-schedule-periods", nil, fmt.Sprintf(`{"ScheduleID":%d}`, scheduleID))
	if err := runner.DecodeResponse(run.Send(request, financeModule.PostExpenseSchedulePeriods), &map[string]any{}); err != nil {
		return financeTypes.Expense{}, err
	}
	// The browser reads the periods from its GET.expenses?origin=1 delta; the seed reads them directly.
	periods := []financeTypes.Expense{}
	periodQuery := db.Query(&periods)
	periodQuery.Select().CompanyID.Equals(run.UserToken.CompanyID).ExpenseScheduledID.Equals(scheduleID)
	if err := periodQuery.Exec(); err != nil {
		return financeTypes.Expense{}, err
	}
	for _, period := range periods {
		if period.PeriodDate != unixDay {
			continue
		}
		period.Amount = amount
		period.DueDate = dueDay
		period.SetPurchaseDocument(document)
		return postExpense(run, period)
	}
	return financeTypes.Expense{}, core.Err("el gasto programado", template.name, "no generó el periodo del día", unixDay)
}

// postInventoryExpense sends no DueDate: the server sets it from the supplier's credit days.
func postInventoryExpense(run *runner.Run, template expenseTemplate, planned runner.PlannedExpense,
	unixDay int16, document financeTypes.PurchaseDocument) (financeTypes.Expense, error) {

	supplyName := ""
	for _, supply := range run.ExpenseSupplies {
		if supply.ID == planned.ProductID {
			supplyName = supply.Name
		}
	}
	payload := accounting.InventoryExpensePayload{
		Name:             fmt.Sprint(template.name, ": ", supplyName),
		CategoryID:       template.categoryID,
		SupplierID:       run.ExpenseSupplierByRUC[template.supplierRUC],
		Date:             unixDay,
		ProductID:        planned.ProductID,
		WarehouseID:      planned.WarehouseID,
		Quantity:         planned.Quantity,
		UnitPrice:        planned.UnitPrice,
		PurchaseDocument: document,
	}
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return financeTypes.Expense{}, err
	}
	request := run.MakeRequest("POST.expense-inventory", nil, string(bodyBytes))
	createdExpense := financeTypes.Expense{}
	return createdExpense, runner.DecodeResponse(run.Send(request, accounting.PostInventoryExpense), &createdExpense)
}

func postExpense(run *runner.Run, expense financeTypes.Expense) (financeTypes.Expense, error) {
	bodyBytes, err := json.Marshal(expense)
	if err != nil {
		return financeTypes.Expense{}, err
	}
	request := run.MakeRequest("POST.expenses", nil, string(bodyBytes))
	savedExpense := financeTypes.Expense{}
	return savedExpense, runner.DecodeResponse(run.Send(request, financeModule.PostExpenses), &savedExpense)
}

// payExpense pays from the expense cash register, topping it up first when it cannot cover it.
func payExpense(run *runner.Run, expenseID int32, amount int32, paidAt time.Time) error {
	if err := run.EnsureCashBalance(run.BankCashBankID, amount, paidAt.Add(-time.Second)); err != nil {
		return err
	}
	bodyBytes, err := json.Marshal(map[string]any{
		"ExpenseID":  expenseID,
		"CashBankID": run.BankCashBankID,
		"Amount":     amount,
		"Date":       core.TimeToFechaUnix(paidAt),
	})
	if err != nil {
		return err
	}
	core.SetHistoricalUnix(paidAt.Unix())
	request := run.MakeRequest("POST.expense-payment", nil, string(bodyBytes))
	if response := run.Send(request, financeModule.PostExpensePayment); response.StatusCode != 200 {
		return core.Err("no se pudo pagar el gasto", expenseID, ":", response.Error)
	}
	run.State.Stats.ExpensePayments++
	return nil
}

func findExpenseTemplate(templateKey string) expenseTemplate {
	for _, template := range expenseTemplates {
		if template.key == templateKey {
			return template
		}
	}
	panic("expense template not found: " + templateKey)
}
