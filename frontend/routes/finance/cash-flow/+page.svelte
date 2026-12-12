<script lang="ts">
  import { useUI } from '@genix/ui'
  import Page from '#domain/Page.svelte'
  import Button from '#components/buttons/Button.svelte'
  import SearchSelect from '#components/form/SearchSelect.svelte'
  import SelectBox from '#components/form/SelectBox.svelte'
  import Layer from '#components/layers/Layer.svelte'
  import VTable from '#components/vTable/VTable.svelte'
  import type { ITableColumn } from '#components/vTable/types.ts'
  import { tr } from '#core/store.svelte.ts'
  import { formatN, formatTime } from '#libs/helpers.ts'
  import { onDestroy } from 'svelte'
  import CashFlowCards from './CashFlowCards.svelte'
  import CashFlowCharts from './CashFlowCharts.svelte'
  import CashFlowTable from './CashFlowTable.svelte'
  import CashFlowWarnings from './CashFlowWarnings.svelte'
  import { CashFlowState } from './cash-flow.svelte.ts'
  import {
    buildCashFlowGrid, CASH_FLOW_DEFAULT_PERIOD_ID, CASH_FLOW_LAYER_NAMES, CASH_FLOW_PERIODS, CASH_FLOW_STREAMS, cashBanksByLane,
    CASH_BANK_TYPE_DETRACTIONS, cashFlowLanes, detractionsOpeningOf, foldGrid, LANE_TOTAL,
    payTaxesFromDetractions, type ICashFlowCell, type ICashFlowRow,
  } from './cash-flow.ts'
  import { averageSalesMargin, openDocumentTotals } from './cash-flow-insights.ts'
  import { pageWarnings, rankWarnings, usesDollars } from './cash-flow-warnings.ts'
  import { columnLabel } from './cash-flow.utils.ts'

  // The projected cash flow: today's cash rolled forward with what the company owes and is owed
  // (Known), what its rules will generate (Scheduled), what its history forecasts (Forecast) and what
  // it plans (finance/planned-movements). Over the period the user picks (by day, week or month); one lane at a time: a site, the
  // company lane (no site) or the whole company. The report shows the cards and the table, the charts
  // tab the same lane and period drawn. Nothing is drawn until the whole report is computed.
  const ui = useUI()
  const WARNINGS_LAYER_ID = 1
  const DRILLDOWN_LAYER_ID = 2
  const VIEW_REPORT = 1
  const VIEW_CHARTS = 2
  const cashFlow = new CashFlowState()
  onDestroy(() => cashFlow.destroy())

  let viewOptions = $state({ lane: LANE_TOTAL, periodID: CASH_FLOW_DEFAULT_PERIOD_ID })
  let drilldown = $state(null as { title: string, items: ICashFlowCell['items'], isLoading: boolean } | null)

  const period = $derived(CASH_FLOW_PERIODS.find((option) => option.id === viewOptions.periodID) || CASH_FLOW_PERIODS[0])
  const detractionsOpening = $derived(detractionsOpeningOf(cashFlow.cashBanksService.Cajas))
  const hasDetractionsAccount = $derived(cashFlow.cashBanksService.Cajas.some((cashBank) => cashBank.Type === CASH_BANK_TYPE_DETRACTIONS && cashBank.ss > 0))
  const lanes = $derived(cashFlowLanes(cashFlow.sitesService.Sedes, hasDetractionsAccount))
  const laneCashBanks = $derived(cashBanksByLane(cashFlow.cashBanksService.Cajas))
  // The detracciones account's balance pays the taxes first: that part leaves the available cash.
  const report = $derived(cashFlow.report)
  const shownCommitments = $derived(report
    ? payTaxesFromDetractions([...report.commitments, ...report.forecastCommitments], detractionsOpening) : [])
  // The period's days, then folded into its columns: the cards and the negative day read the days.
  const dailyGrid = $derived(buildCashFlowGrid({
    commitments: shownCommitments, entries: cashFlow.entriesService.records, cashBanks: laneCashBanks,
    lane: viewOptions.lane, today: cashFlow.today, horizonDays: period.days, usdSellRate: cashFlow.usdSellRate || 1000,
  }))
  const grid = $derived(foldGrid(dailyGrid, period.unit))
  const openTotals = $derived(openDocumentTotals(report?.commitments || [], viewOptions.lane, cashFlow.usdSellRate || 1000))
  const salesMargin = $derived(averageSalesMargin(report?.costOfSales || null))
  const columnTitle = (day: number) => period.unit === 'day' ? formatTime(day, 'd-m-Y') as string : columnLabel(day, period.unit)

  const warnings = $derived(rankWarnings([...(report?.warnings || []), ...pageWarnings({
    cashBanks: laneCashBanks, entries: cashFlow.entriesService.records, today: cashFlow.today,
    usdSellRate: cashFlow.usdSellRate,
    usesDollars: usesDollars([...(report?.commitments || []), ...cashFlow.cashBanksService.Cajas].map((record) => record.CurrencyType)),
  })]))
  const streamName = (streamID: number) => CASH_FLOW_STREAMS.find((stream) => stream.id === streamID)?.name || ''

  // A cell's frame items stand for documents: they are swapped for them once loaded. day is null for
  // the overdue column.
  const openDrilldown = async (row: ICashFlowRow, cell: ICashFlowCell, day: number | null) => {
    const items = cell.items
    const opened = { title: `${tr(streamName(row.streamID))} · ${day === null ? tr('Overdue|Atrasado') : columnTitle(day)}`, items, isLoading: true }
    drilldown = opened
    ui.openSideLayer(DRILLDOWN_LAYER_ID)
    try {
      const loadedItems = await cashFlow.drilldownItems(items, viewOptions.lane === LANE_TOTAL ? undefined : viewOptions.lane)
      if (drilldown?.title === opened.title) drilldown = { ...opened, items: loadedItems, isLoading: false }
    } catch (error) {
      console.error('[cash-flow] drill-down failed', error)
      if (drilldown?.title === opened.title) drilldown = { ...opened, isLoading: false }
    }
  }

  type IDrilldownItem = ICashFlowCell['items'][number]
  const drilldownColumns: ITableColumn<IDrilldownItem>[] = [
    { header: 'Record|Registro', css: 'px-6', getValue: (item) => tr(item.label) },
    { header: 'Date|Fecha', headerCss: 'w-110', css: 'px-6', getValue: (item) => formatTime(item.date, 'd-m-Y') as string },
    { header: 'Due|Vence', headerCss: 'w-110', css: 'px-6',
      getValue: (item) => item.dueDate ? formatTime(item.dueDate, 'd-m-Y') as string : '' },
    { header: 'Layer|Capa', headerCss: 'w-110', css: 'px-6', getValue: (item) => tr(CASH_FLOW_LAYER_NAMES[item.layer] || '') },
    { header: 'Amount S/|Monto S/', headerCss: 'w-120', css: 'px-6 text-right',
      setCellCss: (item) => item.amountPEN < 0 ? 'text-red-fg' : undefined,
      getValue: (item) => formatN(item.amountPEN / 100, 2) },
  ]
</script>

<Page title="Projected Cash Flow|Flujo de Caja Proyectado" fixedFullHeight={true} options={[
  { id: VIEW_REPORT, name: 'Report|Reporte' }, { id: VIEW_CHARTS, name: 'Charts|Gráficos' },
]}>
  <div class="flex flex-wrap items-center gap-10 mb-10">
    <SearchSelect bind:saveOn={viewOptions} save="lane" options={lanes.map((lane) => ({ ...lane, name: tr(lane.name) }))}
      keyId="id" keyName="name" css="w-260" notEmpty={true} label="" placeholder="Site|Sede" />
    <SelectBox options={CASH_FLOW_PERIODS} keyId="id" keyName="name" css="w-230" columns={1}
      selected={viewOptions.periodID} onChange={(option) => { if (option) viewOptions.periodID = option.id }} />
    <Button mode="subtle" icon="icon-[fa--refresh]" label="Recomputes the commitments and the forecast.|Recalcular los compromisos y la proyección." onClick={() => cashFlow.load()} />
    {#if report && cashFlow.isLoading}
      <span class="text-fg-muted">{tr('Updating...|Actualizando...')}</span>
    {/if}
    {#if cashFlow.loadError}
      <span class="text-red-fg">{cashFlow.loadError}</span>
    {/if}
  </div>
  {#if !report}
    <!-- Every source and the forecast model first: a partial report would show wrong balances. -->
    {#if !cashFlow.loadError}
      <div class="text-fg-muted mt-16">{tr('Loading...|Cargando...')}</div>
    {/if}
  {:else if ui.state.pageOptionSelected === VIEW_CHARTS}
    <CashFlowCharts {grid} {dailyGrid} unit={period.unit} />
  {:else}
    <CashFlowCards {dailyGrid} {openTotals} {salesMargin} {warnings} onOpenWarnings={() => ui.openSideLayer(WARNINGS_LAYER_ID)} />
    <CashFlowTable {grid} unit={period.unit} onCellClick={openDrilldown} />
  {/if}

  <Layer type="side" id={WARNINGS_LAYER_ID} width={640} title={tr('Forecast warnings|Alertas del pronóstico')} titleCss="h2 ff-bold">
    <CashFlowWarnings {warnings} />
  </Layer>

  <Layer type="side" id={DRILLDOWN_LAYER_ID} width={820} titleCss="h2 ff-bold" title={drilldown?.title || ''}
    onClose={() => { drilldown = null }}>
    {#if drilldown}
      {#if drilldown.isLoading}
        <div class="text-fg-muted mt-8">{tr('Loading the documents...|Cargando los documentos...')}</div>
      {/if}
      <VTable columns={drilldownColumns} data={drilldown.items} disableVirtualizer={true}
        estimateSize={38} css="w-full mt-8" />
    {/if}
  </Layer>
</Page>
