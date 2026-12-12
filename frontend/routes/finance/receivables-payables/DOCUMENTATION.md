---
schema: 1
page_id: finance.receivables-payables
route: /finance/receivables-payables
title: Receivables & Payables (Por Pagar y Cobrar)
status: implemented
visibility: tenant
description_en: >-
  Calendar of everything the company still has to collect and to pay, on the day each falls due:
  unpaid sales, purchase orders, expenses and assets bought on credit grouped by supplier, plus
  payroll, loan installments, recurring bills and closed-month taxes. Month or four-week calendar,
  one site at a time, overdue items in red and a total of what is overdue, plus a filterable report
  table of the same items.
description_es: >-
  Calendario de todo lo que la empresa aún tiene por cobrar y por pagar, en el día en que vence:
  ventas por cobrar, órdenes de compra, gastos y activos por pagar agrupados por proveedor, más
  planilla, cuotas de préstamos, gastos programados e impuestos de meses cerrados. Calendario por mes
  o por cuatro semanas, por sede, con lo vencido en rojo y el total vencido, más un reporte en tabla
  con filtros.
---

# Receivables & Payables (Por Pagar y Cobrar)

<!-- DOC-ID: page-purpose -->
## Page purpose

Receivables & Payables (`Por Pagar y Cobrar`, `cuentas por cobrar y por pagar`, `calendario de
cobros y pagos`, `vencimientos`) answers "what do I have to collect and pay each day, and to whom?".
It places every open receivable (`cuenta por cobrar`) and every open payable (`cuenta por pagar`) on
a calendar, on its due date (`fecha de vencimiento`), and groups busy days so they stay readable. The
**Report (Reporte)** tab lists the same items one per row, with filters.

The page only reads: it does not collect, pay or edit anything. A payment is registered on the page
that owns the document (sales, purchase orders, expenses, assets, loans, payroll); once registered,
the document leaves this calendar. For the cash balance day by day, use Projected Cash Flow
(`Flujo de Caja Proyectado`), which adds the same commitments to today's cash and forecasts future
sales and purchases; this calendar shows only what already exists or is already scheduled.

<!-- DOC-ID: concepts -->
## Business concepts (Conceptos del negocio)

- A **receivable** (`por cobrar`) is a sale whose customer still owes money: a sale that is still
  pending (`pendiente`) or delivered but unpaid (`entregada`). A sale already paid (`pagada`) or
  completed (`completada`) owes nothing and does not appear; neither does an annulled sale
  (`anulada`).
- A **payable** (`por pagar`) is any of:
  - a purchase order (`orden de compra`, `OC`) that is confirmed or fulfilled (`confirmada`,
    `cumplida`) and still has debt; a pending or cancelled order never appears;
  - a pending expense (`gasto pendiente`), including a recurring bill's period already registered
    as an expense; a fully paid expense or a non-cash posting does not appear;
  - an asset (`activo`) bought on credit and not fully paid, while it is still held; a disposed
    asset does not appear;
  - a **commitment** (`compromiso`) that no document holds yet, dated by the same rules as Projected
    Cash Flow: payroll net pay, contributions and CTS (`Planilla`), loan installments (`Cuotas de
    préstamos`), recurring bill periods not yet registered (`Gastos programados`), and the IGV,
    income tax prepayment or Nuevo RUS of closed months still owed (`Impuestos`).
- The amount shown is what is **still owed** (`saldo pendiente`), not the document total: a sale
  with a partial payment shows its remaining debt.
- The **due date** (`fecha de vencimiento`) is the sale's payment due date, the purchase order's
  payment date (`fecha de pago`), the expense's or asset's due date. A document without one is
  placed on its **issue date** (`fecha de emisión`) instead, and is flagged (see the warnings below).
- **Overdue** (`vencido`, `atrasado`) is anything whose date is before today. Unlike Projected Cash
  Flow, which moves overdue items to today, this calendar keeps each one on its own due date.

<!-- DOC-ID: capability.read-calendar -->
## See what is due each day (Ver lo que vence cada día)

### User intention (Intención del usuario)

See, day by day, which customers must pay and which suppliers, salaries, loans and taxes must be
paid, to plan collections (`cobranza`) and payments (`pagos`) for the month or the coming weeks.

### Where to find it (Dónde encontrarlo)

Menu **Finance & Accounting (Finanzas y Contabilidad) → Treasury (Tesorería) → Receivables & Payables
(Por Pagar y Cobrar)**, route `/finance/receivables-payables`, tab **Calendar (Calendario)**. Next
to the site selector, a switch picks the calendar view: **Month (Mes)** shows the month's weeks with
weekdays as columns; **4 weeks (4 semanas)** shows four weeks side by side, starting with the current
week, Monday to Sunday as rows. The period selector
shows the month (for example **Enero 2027**) or the four weeks' dates (`07/12 – 03/01`); its arrows
**Previous month (Mes anterior)** and **Next month (Mes siguiente)** move one month, or **Previous
week (Semana anterior)** and **Next week (Semana siguiente)** one week in the 4-week view. **Today
(Hoy)** appears only when another period is shown, and returns to the current one. The site selector
(`Sede`) at the left picks the lane, and keeps its choice when switching to the **Report (Reporte)**
tab.

### Required information and prerequisites (Requisitos previos)

Nothing has to be configured. Supplier and client names come from Clients and Suppliers; a supplier
that is not found shows as `Proveedor <number>`, and a document without a supplier is grouped under
**Sin proveedor**. A single sale without a client is titled with its number, such as `Venta 32902`.

### Business rules and rationale (Reglas y razón de negocio)

Each day's items become cards, in this order:

- **Receivables**: on a day with fewer than 4 open sales, one green card per sale, titled with the
  client's name. On a day with 4 or more, a single card such as **14 ventas por cobrar** with their
  total.
- **Payables of documents** (purchase orders, expenses, assets): always **one card per supplier**
  per day, with the number of documents (`docs`) and their total, the largest first. When a day has
  more than 5 suppliers, the 5 largest keep their own card and the rest fold into one card such as
  **+3 proveedores**.
- **Commitments**: one purple card per group per day: **Planilla**, **Cuotas de préstamos**,
  **Gastos programados**, **Impuestos**.

Soles and dollars are never added together on a card: a card with both shows `S/ …` and `US$ …`
separately. To order suppliers and to compute the day's net, dollars are converted at the latest
sell exchange rate (`tipo de cambio venta`).

Next to each day's number, a green or red figure is the **day's net** (`neto del día`): what is
collected less what is paid that day, in soles, rounded to whole soles.

Colors: green receivables, amber payables, purple commitments; any card holding an overdue item is
**red** with a clock icon, whatever its kind.

The site selector filters every figure on the page, including the overdue bar and the day's net,
before the cards are grouped: **Toda la empresa** shows everything; a site shows only its own
documents; **Empresa (sin sede)** shows what belongs to no site — payroll, loans, taxes, and
documents registered without a site. Payroll, loans and taxes therefore never appear under a single
site.

### Result and side effects (Resultado y efectos)

Nothing changes: the calendar only reads.

### Limitations (Limitaciones)

- Only closed months' taxes appear: the current month's IGV and income tax are not known until the
  month closes, so they are not shown (Projected Cash Flow forecasts them).
- A recurring bill period more than 60 days overdue that was never registered as an expense is no
  longer shown.
- The page shows no forecast: future sales or purchases not yet registered are not on it.
- A payment just registered on another page can take up to a minute to disappear from the calendar,
  because the page reuses the data it downloaded during that minute.

### Common questions and vocabulary (Preguntas y vocabulario)

- "¿Qué tengo que cobrar esta semana?", "¿a quién le debo pagar mañana?", "¿qué vence hoy?"
- "¿Cuánto le debo a un proveedor y cuándo vence?", "calendario de pagos a proveedores".
- "¿Por qué el día dice 14 ventas por cobrar y no el nombre del cliente?" — the day has 4 or more
  sales to collect, so they are one card; open it to see each sale.
- "¿Qué es +3 proveedores?" — the smallest suppliers of a busy day, grouped in one card.
- Vocabulary: cuentas por cobrar (CxC), cuentas por pagar (CxP), vencimientos, cobranza, deuda,
  saldo pendiente, OC, planilla, CTS, AFP, cuota, IGV, renta, Nuevo RUS.

<!-- DOC-ID: capability.open-documents -->
## See the documents behind a card (Ver los documentos de una tarjeta)

### User intention (Intención del usuario)

Know exactly which sales, orders, expenses or payments a card adds up, and to or from whom.

### Where to find it (Dónde encontrarlo)

Click any card on the calendar. A side panel opens, titled with the card and its date.

### Required information and prerequisites (Requisitos previos)

None.

### Business rules and rationale (Reglas y razón de negocio)

The panel lists one row per item, ordered by date and then by largest amount, with the same columns
as the report table:

- **Date (Fecha)**: the due date, or the issue date for a document without one; red when overdue.
- **Supplier / Client (Proveedor / Cliente)**: the client or supplier name; **Sin cliente** or
  **Sin proveedor** for a document registered without one; empty for payroll, loans, recurring bills
  and taxes.
- **Type (Tipo)**: Venta, Orden de compra, Gasto, Activo, or the commitment group (Planilla, Cuotas
  de préstamos, Gastos programados, Impuestos).
- **Concept (Concepto)**: for example `Venta 1581302`, `OC F001-33` (or `OC <number>` without a
  comprobante), the expense or asset name, or the commitment such as `Planilla 2612 · neto`.
- **Collect / Pay (Cobrar / Pagar)**: **Por cobrar** in green or **Por pagar** in red.
- **Issued (Emisión)**: the document's issue date; empty for a commitment.
- **Days overdue (Días vencido)**: how many days past its due date; empty when not overdue, and
  **Sin vencimiento** when the document has no due date.
- **Amount (Monto)**: positive in green for what is collected, negative in red for what is paid.

### Result and side effects (Resultado y efectos)

Nothing changes.

### Limitations (Limitaciones)

The panel does not open the document or register a payment; go to the page that owns it.

### Common questions and vocabulary (Preguntas y vocabulario)

- "¿Qué ventas forman esta tarjeta?", "¿qué facturas del proveedor vencen ese día?",
  "detalle de la tarjeta".

<!-- DOC-ID: capability.report -->
## Filter receivables and payables in a table (Filtrar cuentas por cobrar y pagar en una tabla)

### User intention (Intención del usuario)

List what is owed one item per row and narrow it down: everything owed to one supplier, only what
is overdue, only dollars, only the purchase orders due this month, or search a name or document.

### Where to find it (Dónde encontrarlo)

Tab **Report (Reporte)** of **Receivables & Payables (Por Pagar y Cobrar)**. The filters open from
the purple search button at the left of the toolbar; next to it, a strip shows the filters that are
set. The **Buscar** box, the site selector (`Sede`) and the purple download button sit at the right
of the toolbar; the site selector is the same as the calendar's and applies first.

### Required information and prerequisites (Requisitos previos)

None.

### Business rules and rationale (Reglas y razón de negocio)

The table has the columns described in "See the documents behind a card" and the same items as the
calendar. Filters, all optional (**Todos** leaves one open), combine with each other and apply as
soon as they change, with no search button to press:

- **Due from (Vence desde)** and **Due until (Vence hasta)**: the due-date range; a document without
  a due date is filtered by its issue date. Both start empty, so every pending document shows,
  however old and however far ahead it falls due. Payroll, loan installments, taxes and scheduled
  expenses repeat without end, so while **Vence hasta** is empty they show only up to today plus
  30 days; set a later **Vence hasta** to see them further ahead.
- **Collect / Pay (Cobrar / Pagar)**: **Por cobrar** or **Por pagar**.
- **Type (Tipo)**: Venta, Orden de compra, Gasto, Activo, Gastos programados, Planilla, Cuotas de
  préstamos or Impuestos.
- **State (Estado)**: **Vencido** (due date before today), **Por vencer** (due today or later), or
  **Sin vencimiento** (no due date, whatever its issue date).
- **Currency (Moneda)**: **S/** or **US$**.
- **Supplier / Client (Proveedor / Cliente)**: lists only the clients and suppliers that have items
  in the site and date range.
- **Search (Buscar)**: text found in the concept or in the client or supplier name, such as a
  document number, a supplier's name, or `sin cliente`.

### Result and side effects (Resultado y efectos)

Nothing changes: the report only reads.

The download button (icon only, at the right end of the toolbar) saves the rows the table shows,
with the same site, filters and search, as an Excel file named `por-pagar-y-cobrar-<date>.xlsx`.
The file has the table's columns plus **Moneda**; **Monto** is a plain number, negative for what is
to be paid, so the file can be summed. With no rows, it warns that there is nothing to export.

### Limitations (Limitaciones)

- Payroll, loan installments and recurring bills are projected only up to **Vence hasta**; when it
  is empty (the default), up to today plus 30 days. Documents appear whatever their date.
- The report shows no totals row, on screen or in the Excel file.

### Common questions and vocabulary (Preguntas y vocabulario)

- "¿Cuánto le debo a este proveedor?", "listado de cuentas por pagar", "reporte de cuentas por
  cobrar vencidas", "deudas en dólares", "ventas sin cliente por cobrar".
- "¿Por qué no aparece una cuenta que vence en dos meses?" — widen **Vence hasta**.

<!-- DOC-ID: capability.overdue-and-warnings -->
## Review what is overdue and what has no due date (Revisar lo vencido y lo que no tiene vencimiento)

### User intention (Intención del usuario)

Know how much is already late to collect and to pay, and find documents registered without a due
date, which may be on the wrong day.

### Where to find it (Dónde encontrarlo)

Above the calendar, when there is something to show:

- The red bar **Vencido · por cobrar S/ … · por pagar S/ …** totals every overdue item of the
  selected site, in any month, not only the month on screen. Clicking it opens the list of overdue
  items.
- The amber notice **N documentos sin fecha de vencimiento, mostrados en su fecha de emisión**
  counts the documents placed on their issue date because they have no due date. Clicking it opens
  their list.

### Required information and prerequisites (Requisitos previos)

None.

### Business rules and rationale (Reglas y razón de negocio)

Overdue totals are kept per currency. The overdue items also stay red on their own due dates in the
calendar, so moving to an earlier month shows them where they fell due. Every overdue sale counts,
however old.

### Result and side effects (Resultado y efectos)

Nothing changes. To clear an overdue item, register its collection or payment on its own page, or
correct its due date there.

### Limitations (Limitaciones)

The calendar does not mark a document as uncollectible or write it off.

### Common questions and vocabulary (Preguntas y vocabulario)

- "¿Cuánto tengo vencido por cobrar?", "deudas vencidas", "pagos atrasados", "morosidad".
- "¿Por qué una compra aparece en la fecha en que la registré?" — it has no due date; set its payment
  date on its own page.

<!-- DOC-ID: troubleshooting -->
## Common problems (Problemas comunes)

- **I paid a document but it is still on the calendar.** Wait a minute and reload the page: the page
  reuses the data it downloaded during the last minute. If it remains, check on the document's page
  that the payment covered its whole balance; a partial payment only lowers the amount.
- **A purchase order does not appear.** Only confirmed or fulfilled orders with debt appear; a
  pending (not yet confirmed) or cancelled order does not.
- **A site shows no payroll or loans.** They belong to the company, not to a site: choose **Toda la
  empresa** or **Empresa (sin sede)**.
- **No tax card this month.** Taxes appear only once their month is closed and only while something
  remains owed for that month.

<!-- DOC-ID: related-pages -->
## Related pages and workflows (Páginas y procesos relacionados)

- **Projected Cash Flow (Flujo de Caja Proyectado)**: the cash balance day by day with the same
  commitments plus forecast sales and purchases.
- **Purchase Orders (Órdenes de Compra)**: confirm orders, set their payment date and register
  supplier payments.
- **Expenses (Gastos)**: register expenses, due dates and their payments.
- **Loans (Préstamos)**: installments and their payments.
- **Cash & Banks (Cajas y Bancos)**: the movements already collected and paid.

### FILES

```yaml
schema: 1
hash_algorithm: sha256
files:
  - path: frontend/routes/finance/receivables-payables/+page.svelte
    role: page
    hash: sha256:d994e9a13fe2c246297a621bb3a5997cef2ddb93d60f50efec6c6f72987a0e17
    supports:
      - page-purpose
      - capability.read-calendar
      - capability.open-documents
      - capability.report
      - capability.overdue-and-warnings
      - troubleshooting
  - path: frontend/routes/finance/receivables-payables/ReceivablesPayablesCard.svelte
    role: user-interface
    hash: sha256:8541136dd79a87b61ccf963d2981179ce844f8dce41e3e414fac8432477562d8
    supports:
      - capability.read-calendar
  - path: frontend/routes/finance/receivables-payables/ReceivablesPayablesTable.svelte
    role: user-interface
    hash: sha256:b397027cc16e0892c877af6abf6b8b1c95377c87933b8d926ca4de83c90a70c0
    supports:
      - capability.open-documents
      - capability.report
  - path: frontend/routes/finance/receivables-payables/ReceivablesPayablesReportFilter.svelte
    role: user-interface
    hash: sha256:4ff6466b604baa8513a3949c2a204088fb74d7588b3ce51b1c62f7203f7e2e0c
    supports:
      - capability.report
  - path: frontend/routes/finance/receivables-payables/receivables-payables.excel.ts
    role: user-interface
    hash: sha256:940203a0a028fbbbfca66547d872d7ef607d1c8513cdb4f5de71b143fa71157b
    supports:
      - capability.report
  - path: frontend/routes/finance/receivables-payables/receivables-payables.ts
    role: business-logic
    hash: sha256:a8968adf821dfc41fb28d74c9924e9ff0127244f07469fba21dccabc6dd62bf4
    supports:
      - concepts
      - capability.read-calendar
      - capability.open-documents
      - capability.report
      - capability.overdue-and-warnings
      - troubleshooting
  - path: frontend/routes/finance/receivables-payables/receivables-payables.svelte.ts
    role: frontend-service
    hash: sha256:7e0c405d59d774cffa5051f4a4f6e7afedd934fe8fcd4d8153ab59a9321735be
    supports:
      - capability.read-calendar
      - capability.report
  - path: frontend/routes/finance/receivables-payables/receivables-payables.utils.ts
    role: user-interface
    hash: sha256:27526a0f31f4961032c9bb0910d52923db4577bd0a04ccac7e81fe0a0e4aa990
    supports:
      - capability.read-calendar
  - path: frontend/packages/genix-ui/calendar/CalendarPeriodSelector.svelte
    role: user-interface
    hash: sha256:84ab7755d4e4099d36c6a5f19b4a10155ac518423fe08c4d942fc7c7384ad627
    supports:
      - capability.read-calendar
  - path: frontend/services/finance/receivables-payables.svelte.ts
    role: frontend-service
    hash: sha256:d30544f3a5d7dcfd71bbc474aedb02e55d2d5c72329b4cbbf9bd88883c5f39a0
    supports:
      - capability.read-calendar
      - troubleshooting
  - path: frontend/routes/finance/cash-flow/cash-flow-commitments.ts
    role: business-logic
    hash: sha256:eba310eaafd06405899603f8ea1becd87a6a9f517cd04443625089b02d4b8cf1
    supports:
      - concepts
      - capability.read-calendar
  - path: frontend/routes/finance/cash-flow/cash-flow-documents.ts
    role: business-logic
    hash: sha256:0db74336d821fb5621dd52e97921f86f3478b511834b6be4ef95e099cf8cbf74
    supports:
      - concepts
      - capability.read-calendar
      - troubleshooting
  - path: frontend/routes/finance/cash-flow/cash-flow.ts
    role: shared-domain
    hash: sha256:d76da248662c7d423dd4e5d6acc28d0fad81258fdc725f80750098243d7475a6
    supports:
      - capability.read-calendar
  - path: backend/finance/receivables_payables.go
    role: backend-handler
    hash: sha256:f7e61fcc3bb95d678ac36280edbba33444e651daab106420aa662f3f509bbae7
    supports:
      - concepts
      - troubleshooting
  - path: backend/logistics/types/purchase_order.go
    role: data-model
    hash: sha256:1683de21800f34f8e05171f339ecf4a19c011b596e46d3572978712c04a37a99
    supports:
      - concepts
      - troubleshooting
  - path: backend/logistics/purchase-order-management.go
    role: business-logic
    hash: sha256:dfbb255d3282e851a4857e7a3fb848f63e82f23f7cdb069a28874fda0487a39c
    supports:
      - troubleshooting
  - path: backend/sales/types/sales.go
    role: data-model
    hash: sha256:eb12a8618875f553dde08cc030e215ce3a9c4f33abb10acb9e52b1341d6d43f3
    supports:
      - concepts
  - path: backend/finance/types/expenses.go
    role: data-model
    hash: sha256:936f3f5f9ca5ab1c9187c5380c90d067eed27dfbd4aa92400c367771fb295d4b
    supports:
      - concepts
  - path: backend/accounting/types/asset.go
    role: data-model
    hash: sha256:72179042f57fbef2e0715e31666254ba63a216ab3bd093df7f1d70a34dd16d4c
    supports:
      - concepts
  - path: db/modules.toml
    role: page
    hash: sha256:bf1fa329c9cce9f20234c768bee2c5b2a395c03fa346e48d27fa7e8bd56583f9
    supports:
      - capability.read-calendar
```
