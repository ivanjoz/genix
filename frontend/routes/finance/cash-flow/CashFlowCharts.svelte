<script lang="ts">
  import Chart, { type IChartSeries } from '#components/charts/Chart.svelte'
  import { tr } from '#core/store.svelte.ts'
  import { formatN, formatTime } from '#libs/helpers.ts'
  import {
    CASH_FLOW_STREAM_ASSET_PAYABLE, CASH_FLOW_STREAM_FORECAST_ASSETS, CASH_FLOW_STREAM_FORECAST_MERCHANDISE,
    CASH_FLOW_STREAM_FORECAST_OTHER, CASH_FLOW_STREAM_FORECAST_SUPPLIES, CASH_FLOW_STREAM_FORECAST_TAXES,
    CASH_FLOW_STREAM_MERCHANDISE_PAYABLE, CASH_FLOW_STREAM_OTHER_PAYABLE, CASH_FLOW_STREAM_RECEIVABLE,
    CASH_FLOW_STREAM_SUPPLIES_PAYABLE, CASH_FLOW_STREAMS, firstNegativeDay, PLANNED_STREAM_ID, type CashFlowColumnUnit,
    type ICashFlowGrid,
  } from './cash-flow.ts'
  import { inflowsByColumn, outflowsByColumn, outflowsByRow, overdueByRow } from './cash-flow-insights.ts'
  import { columnLabel } from './cash-flow.utils.ts'

  // The charts tab, over the lane and the period the page shows: each column's outflows stacked by the
  // table's rows with the column's income as a line over them; below, the cash available at each
  // column's end against its inflows and outflows, and what is overdue by row.
  let { grid, dailyGrid, unit }: {
    grid: ICashFlowGrid
    /** The period's days, unfolded: the negative day is told by day whatever the columns. */
    dailyGrid: ICashFlowGrid
    unit: CashFlowColumnUnit
  } = $props()

  // A fixed color per outflow row, so a row keeps its color when another one is missing from the
  // period. The colors are Tableau 10 (the rows almost always present) and its Tableau 20 companions
  // (the rare ones): muted hues of matched weight, made to sit together in a chart. Green is left to
  // the income line.
  const OUTFLOW_STREAM_COLORS: Record<number, string> = {
    [CASH_FLOW_STREAM_FORECAST_MERCHANDISE]: '#4e79a7', [CASH_FLOW_STREAM_MERCHANDISE_PAYABLE]: '#a0cbe8',
    [CASH_FLOW_STREAM_FORECAST_SUPPLIES]: '#76b7b2', [CASH_FLOW_STREAM_SUPPLIES_PAYABLE]: '#f28e2b',
    [CASH_FLOW_STREAM_FORECAST_OTHER]: '#9c755f', [CASH_FLOW_STREAM_OTHER_PAYABLE]: '#d7b5a6',
    [CASH_FLOW_STREAM_ASSET_PAYABLE]: '#e15759', [CASH_FLOW_STREAM_FORECAST_ASSETS]: '#ff9d9a',
    5: '#edc948', // Recurring bills
    6: '#b07aa1', 8: '#ff9da7', // Payroll net pay, payroll contributions and CTS
    10: '#499894', 11: '#d37295', 12: '#b6992d', [CASH_FLOW_STREAM_FORECAST_TAXES]: '#d4a6c8', // IGV, renta, Nuevo RUS, forecast taxes
    9: '#79706e', // Loan installments
    [PLANNED_STREAM_ID]: '#bab0ac',
  }
  // Tableau 10's green: reads as money in, and no outflow row uses it. Its red and blue for the money
  // out and the cash available of the balance chart.
  const INCOME_COLOR = '#59a14f'
  const OUTFLOWS_COLOR = '#e15759'
  const BALANCE_COLOR = '#4e79a7'

  const streamName = (streamID: number) => tr(CASH_FLOW_STREAMS.find((stream) => stream.id === streamID)?.name || String(streamID))
  const toSoles = (cents: number) => cents / 100

  const outflowSeries = $derived(outflowsByRow(grid).map((row): IChartSeries => ({
    name: streamName(row.streamID), color: OUTFLOW_STREAM_COLORS[row.streamID], values: row.values.map(toSoles),
  })))
  const incomeLine = $derived<IChartSeries[]>([
    { name: tr('Income|Ingresos'), color: INCOME_COLOR, values: inflowsByColumn(grid).map(toSoles) },
  ])

  // The balance chart: income up and outflows down from zero, behind them the cash at each column's end.
  const flowSeries = $derived<IChartSeries[]>([
    { name: tr('Income|Ingresos'), color: INCOME_COLOR, values: inflowsByColumn(grid).map(toSoles) },
    { name: tr('Outflows|Egresos'), color: OUTFLOWS_COLOR, values: outflowsByColumn(grid).map((cents) => -toSoles(cents)) },
  ])
  const balanceArea = $derived<IChartSeries[]>([
    { name: tr('Cash available|Caja disponible'), color: BALANCE_COLOR, values: grid.closing.map(toSoles), area: true },
  ])

  // The overdue chart: one bar per row, its series holding a value only at its own label, so each
  // bar takes its row's color. Collections are green: money to come in; the rest keep their color.
  const overdueRows = $derived(overdueByRow(grid))
  const overdueSeries = $derived(overdueRows.map((row, rowIndex): IChartSeries => ({
    name: streamName(row.streamID),
    color: row.streamID === CASH_FLOW_STREAM_RECEIVABLE ? INCOME_COLOR : OUTFLOW_STREAM_COLORS[row.streamID],
    values: overdueRows.map((_, labelIndex) => labelIndex === rowIndex ? toSoles(row.amount) : null),
  })))

  const negativeDay = $derived(firstNegativeDay(dailyGrid))
  // About 16 labels on a full-width axis, 8 on a half-width one, whatever the number of columns.
  const labelEvery = $derived(Math.max(1, Math.ceil(grid.days.length / 16)))
  const halfWidthLabelEvery = $derived(Math.max(1, Math.ceil(grid.days.length / 8)))
  const formatColumn = (unixDay: string | number) => columnLabel(Number(unixDay), unit, true)
  const formatValue = (value: number) => formatN(value, 0)
</script>

<!-- Thinner lines and points than chartist's defaults (4px line, 10px point): the columns are dense. -->
<div class="rounded-[10px] border border-line bg-surface p-12 [--ct-line-width:2px] [--ct-point-size:7px]" aria-label="Outflows and income chart">
  <div class="text-[16px] ff-bold mb-6">{tr('Outflows by concept and income|Egresos por concepto e ingresos')}</div>
  <Chart type="bar" stacked={true} series={outflowSeries} lines={incomeLine} labels={grid.days} height={360} {labelEvery}
    formatLabel={formatColumn} {formatValue} />
</div>

<div class="grid grid-cols-1 lg:grid-cols-2 gap-12 mt-12 mb-8">
  <div class="rounded-[10px] border border-line bg-surface p-12 [--ct-line-width:2px] [--ct-point-size:7px]" aria-label="Cash available chart">
    <div class="flex flex-wrap items-baseline justify-between gap-10 mb-6">
      <div class="text-[16px] ff-bold">{tr('Cash available, income and outflows|Caja disponible, ingresos y egresos')}</div>
      {#if negativeDay}
        <div class="text-red-fg ff-bold">
          <span class="icon-[fa--exclamation-triangle] mr-6 align-[-2px]"></span>{tr('Cash goes negative on|La caja se vuelve negativa el')} {formatTime(negativeDay, 'd-m-Y')}
        </div>
      {:else}
        <div class="text-green-fg">{tr('Cash stays positive in the period|La caja se mantiene positiva en el periodo')}</div>
      {/if}
    </div>
    <Chart type="bar" stacked={true} series={flowSeries} lines={balanceArea} labels={grid.days} height={280}
      labelEvery={halfWidthLabelEvery} formatLabel={formatColumn} {formatValue} />
  </div>

  <div class="rounded-[10px] border border-line bg-surface p-12" aria-label="Overdue by concept chart">
    <div class="text-[16px] ff-bold mb-6">{tr('Overdue by concept|Atrasado por concepto')}</div>
    {#if overdueSeries.length === 0}
      <div class="text-fg-muted">{tr('Nothing overdue.|No hay nada atrasado.')}</div>
    {:else}
      <!-- The legend names the bars: the concepts are too long for the axis. -->
      <Chart type="bar" stacked={true} series={overdueSeries} labels={overdueRows.map((row) => row.streamID)} height={280}
        formatLabel={() => ''} formatTooltipLabel={(streamID) => streamName(Number(streamID))} {formatValue} />
    {/if}
  </div>
</div>
