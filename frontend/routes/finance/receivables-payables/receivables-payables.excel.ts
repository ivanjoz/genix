import { downloadExcel, type ExcelTableColumn } from '@genix/ui/excel'
import { tr } from '#core/store.svelte.ts'
import { formatTime } from '#libs/helpers.ts'
import { byDueDateThenAmount, daysOverdueOf, LINE_TYPE_NAMES, lineTypeOf, type IOpenLine } from './receivables-payables.ts'
import { CURRENCY_SYMBOLS } from './receivables-payables.utils.ts'

// The report tab's rows as a sheet, in the table's order and columns. Unlike the table, the amount
// leaves as a signed number (payables negative) with its currency in its own column, so the file
// can be summed and filtered per currency.
const dayText = (unixDay: number) => unixDay ? formatTime(unixDay, 'd-m-Y') as string : ''

const reportExcelColumns = (today: number, counterpartyLabel: (line: IOpenLine) => string): ExcelTableColumn<IOpenLine>[] => [
  { header: 'Due date|Fecha', getValue: (line) => dayText(line.date) },
  { header: 'Supplier / Client|Proveedor / Cliente', getValue: (line) => counterpartyLabel(line) },
  { header: 'Type|Tipo', getValue: (line) => tr(LINE_TYPE_NAMES[lineTypeOf(line)] || '') },
  { header: 'Concept|Concepto', getValue: (line) => tr(line.label) },
  { header: 'Collect / Pay|Cobrar / Pagar', getValue: (line) => tr(line.direction < 0 ? 'To pay|Por pagar' : 'To collect|Por cobrar') },
  { header: 'Issued|Emisión', getValue: (line) => dayText(line.documentDate) },
  { header: 'Days overdue|Días vencido',
    getValue: (line) => line.hasDueDate ? (daysOverdueOf(line, today) || '') : tr('No due date|Sin vencimiento') },
  { header: 'Currency|Moneda', getValue: (line) => CURRENCY_SYMBOLS[line.currencyType] || '' },
  { header: 'Amount|Monto', getValue: (line) => Number((line.direction * line.amount / 100).toFixed(2)) },
]

/** Downloads the report's lines, as filtered on screen, as an .xlsx named after today's date. */
export async function exportReportToExcel(lines: IOpenLine[], today: number, counterpartyLabel: (line: IOpenLine) => string) {
  const title = tr('Receivables & Payables|Por Pagar y Cobrar')
  await downloadExcel({
    fileName: `por-pagar-y-cobrar-${formatTime(today, 'Y-m-d')}.xlsx`,
    creator: 'Genix',
    includeTitleRow: true,
    includeGroupedHeaders: true,
    headerRowIndex: 2,
    sheet: {
      sheetName: title,
      title: `${title} — ${dayText(today)}`,
      columns: reportExcelColumns(today, counterpartyLabel),
      records: [...lines].sort(byDueDateThenAmount),
    },
  })
}
