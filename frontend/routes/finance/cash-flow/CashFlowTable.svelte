<script lang="ts">
  import VTable from '#components/vTable/VTable.svelte'
  import type { ITableColumn } from '#components/vTable/types.ts'
  import { tr } from '#core/store.svelte.ts'
  import { formatN } from '#libs/helpers.ts'
  import { CASH_FLOW_STREAMS, type CashFlowColumnUnit, type ICashFlowCell, type ICashFlowGrid, type ICashFlowRow } from './cash-flow.ts'
  import { columnLabel } from './cash-flow.utils.ts'

  // The lane's grid: one row per stream (income first), then the closing balance.
  // Columns: the total, the overdue (due before today, settled first) and one per day, week or month. A
  // stream's cell opens its records (onCellClick, day null for the overdue); a row name's tooltip says
  // what the row holds, and its arrow whether the money comes in (green, up) or goes out (red, down).
  let { grid, unit, onCellClick }: {
    grid: ICashFlowGrid
    unit: CashFlowColumnUnit
    onCellClick: (row: ICashFlowRow, cell: ICashFlowCell, day: number | null) => void
  } = $props()

  interface ITableRow {
    label: string
    description: string
    overdue: number
    amounts: number[]
    total: number | null
    stream?: ICashFlowRow
  }

  const streamByID = new Map(CASH_FLOW_STREAMS.map((stream) => [stream.id, stream]))
  const formatAmount = (cents: number) => cents ? formatN(cents / 100, 0) : ''

  // The opening cash is on the summary cards, not here. The closing balance rolls left to right: in
  // the overdue column it is the opening once the overdue is settled.
  const tableRows = $derived.by((): ITableRow[] => [
    ...grid.rows.map((row): ITableRow => ({
      label: streamByID.get(row.streamID)?.name || String(row.streamID), description: streamByID.get(row.streamID)?.description || '',
      overdue: row.overdue.amount, amounts: row.cells.map((cell) => cell.amount), total: row.total, stream: row,
    })),
    { label: 'Closing balance|Saldo final', description: 'The cash left at the end of each column.|El dinero que queda al cierre de cada columna.',
      overdue: grid.afterOverdue, amounts: grid.closing, total: null },
  ])

  // A stream's direction comes from its total: the planned row mixes both, and in the detracciones
  // lane a tax row can turn either way, so no stream has a fixed one.
  const directionArrow = (row: ITableRow) => {
    if (!row.stream || !row.total) return ''
    return row.total > 0
      ? '<span class="icon-[fa--arrow-up] text-green-fg mr-6 align-[-1px]" aria-label="Ingreso"></span>'
      : '<span class="icon-[fa--arrow-down] text-red-fg mr-6 align-[-1px]" aria-label="Egreso"></span>'
  }

  // An amount cell: bold on the balance rows, clickable on a stream's, red when negative.
  const amountCellCss = (row: ITableRow, amount: number) => [
    row.stream ? 'cursor-pointer' : 'ff-bold',
    amount < 0 ? 'text-red-fg' : '',
  ].join(' ')

  const columns = $derived.by((): ITableColumn<ITableRow>[] => [
    { id: 'label', header: 'Concept|Concepto', headerCss: 'w-280', css: 'px-6 whitespace-nowrap',
      setCellCss: (row) => row.stream ? undefined : 'ff-bold',
      // The native title is the tooltip: the descriptions are constants without quotes or markup.
      render: (row) => `${directionArrow(row)}<span title="${tr(row.description)}" class="cursor-help border-b border-dotted border-current">${tr(row.label)}</span>` },
    { id: 'total', header: 'Total|Total', headerCss: 'w-110', css: 'px-6 text-right ff-bold',
      getValue: (row) => row.total === null ? '' : formatAmount(row.total) },
    { id: 'overdue', header: 'Overdue|Atrasado', headerCss: 'w-110 whitespace-nowrap', css: 'px-6 text-right',
      getValue: (row) => formatAmount(row.overdue),
      setCellCss: (row) => amountCellCss(row, row.overdue),
      showHoverEffect: true,
      onCellClick: (row) => { if (row.stream && row.overdue) onCellClick(row.stream, row.stream.overdue, null) },
    },
    ...grid.days.map((unixDay, dayIndex): ITableColumn<ITableRow> => ({
      id: `day-${dayIndex}`, header: columnLabel(unixDay, unit), headerCss: `${unit === 'day' ? 'w-96' : 'w-120'} whitespace-nowrap`,
      css: 'px-6 text-right',
      getValue: (row) => formatAmount(row.amounts[dayIndex]),
      setCellCss: (row) => amountCellCss(row, row.amounts[dayIndex]),
      showHoverEffect: true,
      onCellClick: (row) => { if (row.stream && row.amounts[dayIndex]) onCellClick(row.stream, row.stream.cells[dayIndex], unixDay) },
    })),
  ])
</script>

<div class="overflow-x-auto" aria-label="Cash flow by day">
  <VTable {columns} data={tableRows} disableVirtualizer={true} estimateSize={36} css="min-w-max"
    emptyMessage="No flows in the window.|Sin movimientos en el periodo." />
</div>
