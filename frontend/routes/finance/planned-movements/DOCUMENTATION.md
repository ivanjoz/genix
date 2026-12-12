---
schema: 1
page_id: finance.planned-movements
route: /finance/planned-movements
title: Planned Movements (Movimientos Planificados)
status: implemented
visibility: tenant
description_en: >-
  The future one-off cash movements no document or rule predicts: capital expenditure, dividends,
  capital contributions, other income and other outflows. Each one has a date, site, currency and
  amount, and the projected cash flow adds it as its Planned row.
description_es: >-
  Los movimientos de caja futuros y puntuales que ningún documento ni regla predice: inversiones
  (capex), dividendos, aportes de capital, otros ingresos y otras salidas. Cada uno tiene fecha,
  sede, moneda y monto, y el flujo de caja proyectado lo suma en su fila Planificado.
---

# Planned Movements (Movimientos Planificados)

<!-- DOC-ID: page-purpose -->
## Page purpose

Planned Movements (`Movimientos Planificados`, `entradas planificadas`) is where the user writes
down a future cash movement that Genix cannot predict from any sale, purchase, expense, payroll,
loan or tax: buying a machine, paying dividends to the partners, a capital contribution
(`aporte de capital`) from the owners. The Projected Cash Flow (`Flujo de Caja Proyectado`) adds
these movements to its forecast.

The page only plans: it does not pay, collect or book anything. Actual movements of money are
registered in Cash & Banks (`Cajas & Bancos`) and Cash Movements (`Cajas Movimientos`).

<!-- DOC-ID: capability.planned-entries -->
## Plan one-off movements (Planificar movimientos puntuales)

### User intention (Intención del usuario)

Add a future movement no document or rule predicts, so the projected cash flow counts it: buying
equipment, paying dividends, an owner's capital contribution.

### Where to find it (Dónde encontrarlo)

**Finance & Accounting (Finanzas y Contabilidad) → Treasury (Tesorería) → Planned Movements
(Movimientos Planificados)** at `/finance/planned-movements`. **Entry (Entrada)** adds a row dated
a week from today; cells are edited in place: **Date (dd-mm-yyyy) (Fecha (dd-mm-aaaa))**,
**Description (Descripción)**, **Kind (Tipo)**, **Site (Sede)**, **Currency (Moneda)** and
**Amount (Monto)**. The delete icon removes an entry after confirmation.

### Required information and prerequisites (Requisitos previos)

A description, an amount and a date. The kind starts as **Other outflow (Otra salida)** and the
currency as soles (S/). The site is optional: without one, or with **Company lane (no site)
(Empresa (sin sede))**, the entry goes to the company lane.

### Business rules and rationale (Reglas y razón de negocio)

- Kinds: **Capital expenditure (Inversión (capex))**, **Dividend (Dividendos)** and **Other
  outflow (Otra salida)** take money out; **Capital contribution (Aporte de capital)** and **Other
  income (Otro ingreso)** bring it in. The amount is typed positive and the kind gives its sign:
  outflows show in red.
- A row is saved as soon as it has a description, an amount and a date, and every later edit saves
  it again; there is no save button. A row still missing one of them is not saved and is lost when
  the page is left.
- Currency is soles (S/) or dollars (US$); the cash flow converts dollars at the latest sell
  exchange rate.
- Only entries dated today or later count. A past entry shows its date in red, stops counting and
  raises a warning in the projected cash flow: move or delete it.

### Result and side effects (Resultado y efectos)

The entry appears in **Projected Cash Flow (Flujo de Caja Proyectado)** as the **Planned
(Planificado)** row of its site, on its date, and in the charts. It does not move any cash or
create any accounting entry. Deleting it removes it from the forecast.

### Limitations (Limitaciones)

- An entry is a single date: it does not repeat. Recurring payments belong in recurring bills
  (`gastos programados`) of Expenses.
- An entry is not linked to the purchase, loan or payment that later makes it real: once that
  document is registered, delete the entry or the forecast counts it twice.

### Common questions and vocabulary (Preguntas y vocabulario)

- ¿Cómo agrego una compra futura al flujo de caja? ¿Dónde pongo el reparto de dividendos? ¿Cómo
  registro un aporte de los socios? ¿Cómo proyecto la compra de una máquina?
- Movimientos planificados, entradas planificadas, ingresos y egresos extraordinarios, inversión,
  capex, dividendos, aporte de capital, presupuesto de caja.

<!-- DOC-ID: related-pages -->
## Related pages and workflows (Páginas y procesos relacionados)

- **Projected Cash Flow (Flujo de Caja Proyectado)** shows the planned movements with the rest of
  the forecast and warns about past-dated ones.
- **Expenses (Gastos)** holds recurring bills, for payments that repeat.
- **Loans (Préstamos)** holds loans with their installment schedule; do not plan installments here.
- **Cash & Banks (Cajas & Bancos)** registers the actual movements of money.

### FILES

```yaml
schema: 1
hash_algorithm: sha256
files:
  - path: db/modules.toml
    role: user-interface
    hash: sha256:41d3340d2386f9454c4c92e0ab075625e933280d66516c05348a298c9927df74
    supports: [capability.planned-entries]
  - path: frontend/routes/finance/planned-movements/+page.svelte
    role: page
    hash: sha256:c8e5051d929207c7720de3895b29aa29710c1f3b980202ae96c2187076d3ec2f
    supports: [page-purpose, capability.planned-entries]
  - path: frontend/routes/finance/planned-movements/PlannedEntriesTable.svelte
    role: user-interface
    hash: sha256:218dc5f4bc8082e216ec224c42d4baf1e04dbd55ede0bad629e8d3515e579214
    supports: [capability.planned-entries]
  - path: frontend/routes/finance/cash-flow/cash-flow.ts
    role: business-logic
    hash: sha256:d76da248662c7d423dd4e5d6acc28d0fad81258fdc725f80750098243d7475a6
    supports: [capability.planned-entries]
  - path: frontend/routes/finance/cash-flow/cash-flow-warnings.ts
    role: business-logic
    hash: sha256:2841eff719db76d18fc05be25a3cefec0e4fbc1c7edbed7037c63f393fde425d
    supports: [capability.planned-entries, related-pages]
  - path: frontend/services/finance/cash-flow.svelte.ts
    role: frontend-service
    hash: sha256:ce714b5bc83b270dff8092af3407c9a00a6abcb9ebdff931ae34179b47715bb4
    supports: [capability.planned-entries]
  - path: backend/finance/cash_flow_entries.go
    role: backend-handler
    hash: sha256:8532b6f2669b2814e005a508c7e5ffe77931d795991a2a6895aa5252436d1e43
    supports: [capability.planned-entries]
  - path: backend/finance/types/cash_flow_entry.go
    role: data-model
    hash: sha256:27eb1b6af078829fff0a3d6680e7e10e5f19bcf63ee25c13d308bf0264fb0679
    supports: [capability.planned-entries]
```
