<script lang="ts">
  import VTable from '#components/vTable/VTable.svelte'
  import type { ITableColumn } from '#components/vTable/types.ts'
  import { tr } from '#core/store.svelte.ts'
  import { formatTime } from '#libs/helpers.ts'
  import { byDueDateThenAmount, daysOverdueOf, LINE_TYPE_NAMES, lineTypeOf, type IOpenLine } from './receivables-payables.ts'
  import { formatCurrencyAmount } from './receivables-payables.utils.ts'

  // One row per open line, by due date then largest amount: the report tab, and the side layer of a
  // card, the overdue bar or the missing-due-date warning.
  let { lines, today, counterpartyLabel, disableVirtualizer = false, css = '' }: {
    lines: IOpenLine[], today: number, counterpartyLabel: (line: IOpenLine) => string, disableVirtualizer?: boolean, css?: string,
  } = $props()

  const dayText = (unixDay: number) => unixDay ? formatTime(unixDay, 'd-m-Y') as string : ''
  const sortedLines = $derived([...lines].sort(byDueDateThenAmount))

  const columns: ITableColumn<IOpenLine>[] = [
    { header: 'Date|Fecha', headerCss: 'w-100', css: 'px-6',
      setCellCss: (line) => line.isOverdue ? 'text-red-fg' : undefined, getValue: (line) => dayText(line.date) },
    { header: 'Supplier / Client|Proveedor / Cliente', css: 'px-6', getValue: (line) => tr(counterpartyLabel(line)) },
    { header: 'Type|Tipo', headerCss: 'w-140', css: 'px-6', getValue: (line) => tr(LINE_TYPE_NAMES[lineTypeOf(line)] || '') },
    { header: 'Concept|Concepto', css: 'px-6', getValue: (line) => tr(line.label) },
    { header: 'Collect / Pay|Cobrar / Pagar', headerCss: 'w-110', css: 'px-6',
      setCellCss: (line) => line.direction < 0 ? 'text-red-fg' : 'text-green-fg',
      getValue: (line) => tr(line.direction < 0 ? 'To pay|Por pagar' : 'To collect|Por cobrar') },
    { header: 'Issued|Emisión', headerCss: 'w-100', css: 'px-6', getValue: (line) => dayText(line.documentDate) },
    { header: 'Days overdue|Días vencido', headerCss: 'w-110', css: 'px-6 text-right',
      setCellCss: (line) => line.hasDueDate ? 'text-red-fg' : 'text-amber-fg',
      getValue: (line) => line.hasDueDate ? (daysOverdueOf(line, today) || '') : tr('No due date|Sin vencimiento') },
    { header: 'Amount|Monto', headerCss: 'w-140', css: 'px-6 text-right',
      setCellCss: (line) => line.direction < 0 ? 'text-red-fg' : 'text-green-fg',
      getValue: (line) => formatCurrencyAmount(line.currencyType, line.direction * line.amount) },
  ]
</script>

<VTable {columns} data={sortedLines} {disableVirtualizer} estimateSize={38} css="w-full {css}" />
