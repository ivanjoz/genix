<script lang="ts">
  import { useUI } from '@genix/ui'
  import { notifyFailure } from '@genix/ui/notify'
  import Page from '#domain/Page.svelte'
  import Button from '#components/buttons/Button.svelte'
  import Calendar from '#components/calendar/Calendar.svelte'
  import CalendarPeriodSelector from '#components/calendar/CalendarPeriodSelector.svelte'
  import { monthCodeOfDay, shiftWeekCode, weekCodeOfDay } from '#components/calendar/calendar.ts'
  import FilterInput from '#components/form/FilterInput.svelte'
  import SearchSelect from '#components/form/SearchSelect.svelte'
  import SelectBox from '#components/form/SelectBox.svelte'
  import Layer from '#components/layers/Layer.svelte'
  import SegmentedSwitch from '#components/navigation/SegmentedSwitch.svelte'
  import { tr } from '#core/store.svelte.ts'
  import { formatN, formatTime } from '#libs/helpers.ts'
  import { cashFlowLanes, LANE_TOTAL } from '#routes/finance/cash-flow/cash-flow.ts'
  import ReceivablesPayablesCard from './ReceivablesPayablesCard.svelte'
  import ReceivablesPayablesReportFilter from './ReceivablesPayablesReportFilter.svelte'
  import ReceivablesPayablesTable from './ReceivablesPayablesTable.svelte'
  import { ReceivablesPayablesState } from './receivables-payables.svelte.ts'
  import { exportReportToExcel } from './receivables-payables.excel.ts'
  import {
    counterpartyLabelOf, counterpartyOptionsOf, dayCardsOf, dayNetsOf, linesOfLane, overdueTotalsOf, REPORT_DAYS_AHEAD, reportLinesOf,
    type IDayCard, type IOpenLine, type IReportFilters,
  } from './receivables-payables.ts'
  import { formatCurrencyTotals, visibleDayRange, WEEKS_SHOWN } from './receivables-payables.utils.ts'

  // What the company has to collect and to pay, on the day each falls due (plan/RECEIVABLES_PAYABLES_CALENDAR_PLAN.md).
  // Calendar tab: a month, or WEEKS_SHOWN weeks side by side, for one cash flow lane. Overdue documents
  // stay on their own due date in red; the bar above sums them. A card opens its documents in a side layer.
  // Report tab: the same lines as a table, filtered from a popover in the toolbar and a text search.
  // The site selector is shared by both tabs.
  const ui = useUI()
  const TAB_CALENDAR = 1
  const TAB_REPORT = 2
  const CALENDAR_MONTH = 1
  const CALENDAR_WEEKS = 2
  const CALENDAR_MODE_OPTIONS = [
    { id: CALENDAR_MONTH, name: 'Month|Mes' }, { id: CALENDAR_WEEKS, name: `${WEEKS_SHOWN} weeks|${WEEKS_SHOWN} semanas` },
  ]
  const DOCUMENTS_LAYER_ID = 1
  const receivablesPayables = new ReceivablesPayablesState()
  const today = receivablesPayables.today

  let viewOptions = $state({ lane: LANE_TOTAL, calendarMode: CALENDAR_MONTH, monthCode: monthCodeOfDay(today), weekStartCode: weekCodeOfDay(today) })
  // The report opens with no date range: every open document shows, whatever its due date.
  let reportFilters = $state({ searchText: '' } as IReportFilters)
  let documentsLayer = $state(null as { title: string, lines: IOpenLine[] } | null)

  const isReportTab = $derived(ui.state.pageOptionSelected === TAB_REPORT)
  // On a phone the calendar toolbar stacks: mode and site side by side in the first row, the period below.
  const isMobileCalendar = $derived(ui.state.deviceType === 3 && !isReportTab)
  const mode = $derived(viewOptions.calendarMode === CALENDAR_WEEKS ? 'week' : 'month')
  const range = $derived(visibleDayRange(mode, viewOptions.monthCode, viewOptions.weekStartCode))
  const lanes = $derived(cashFlowLanes(receivablesPayables.sitesService.Sedes, false))

  const counterpartyName = (counterpartyID: number) => receivablesPayables.counterparties.get(counterpartyID)?.Name || ''
  const counterpartyLabel = (line: IOpenLine) => tr(counterpartyLabelOf(line, counterpartyName))

  // The commitments are dated up to the last day drawn; every document comes, whatever its date.
  const laneLines = $derived(linesOfLane(receivablesPayables.linesUntil(Math.max(range.lastDay, today)), viewOptions.lane))
  const cards = $derived(dayCardsOf({
    lines: laneLines.filter((line) => line.date >= range.firstDay && line.date <= range.lastDay),
    usdSellRate: receivablesPayables.usdSellRate || 1000,
    counterpartyName,
  }))
  const netByDay = $derived(dayNetsOf(cards))
  const overdueTotals = $derived(overdueTotalsOf(laneLines))
  const overdueLines = $derived(laneLines.filter((line) => line.isOverdue))
  const linesWithoutDueDate = $derived(laneLines.filter((line) => !line.hasDueDate))

  // Report tab: the lane's lines up to "due until" (or the default horizon when it is cleared).
  const reportLaneLines = $derived(isReportTab
    ? linesOfLane(receivablesPayables.linesUntil(reportFilters.dueTo || today + REPORT_DAYS_AHEAD), viewOptions.lane) : [])
  const reportLines = $derived(reportLinesOf(reportLaneLines, reportFilters, counterpartyLabel))
  const counterpartyOptions = $derived(counterpartyOptionsOf(reportLaneLines, counterpartyName))

  const openDocuments = (title: string, lines: IOpenLine[]) => {
    documentsLayer = { title, lines }
    ui.openSideLayer(DOCUMENTS_LAYER_ID)
  }
  // The Excel file holds exactly what the report table shows: same lane, filters and search.
  const downloadReport = async () => {
    if (!reportLines.length) {
      notifyFailure(tr('There is nothing to export.|No hay nada que exportar.'))
      return
    }
    await exportReportToExcel(reportLines, today, counterpartyLabel)
  }
  const openCard = (card: IDayCard) => openDocuments(`${tr(card.title)} · ${formatTime(card.date, 'd-m-Y')}`, card.lines)
</script>

{#snippet siteSelector(css: string)}
  <SearchSelect bind:saveOn={viewOptions} save="lane" options={lanes.map((lane) => ({ ...lane, name: tr(lane.name) }))}
    keyId="id" keyName="name" {css} notEmpty={true} label="" placeholder="Site|Sede" />
{/snippet}

<!-- The page is fixed to the viewport height: the toolbar stays, the calendar scrolls under it. -->
<Page title="Receivables & Payables|Por Pagar y Cobrar" fixedFullHeight={true} containerCss="flex flex-col" options={[
  { id: TAB_CALENDAR, name: 'Calendar|Calendario' }, { id: TAB_REPORT, name: 'Report|Reporte' },
]}>
  <div class="shrink-0 flex flex-wrap items-center gap-10 mb-10">
    {#if isReportTab}
      <ReceivablesPayablesReportFilter bind:filters={reportFilters} {counterpartyOptions} />
    {:else if isMobileCalendar}
      <div class="w-full grid grid-cols-2 gap-8">
        <SelectBox options={CALENDAR_MODE_OPTIONS} keyId="id" keyName="name" css="min-w-0"
          selected={viewOptions.calendarMode} onChange={(option) => { if (option) viewOptions.calendarMode = option.id }} />
        {@render siteSelector('min-w-0')}
      </div>
      <CalendarPeriodSelector {mode} bind:month={viewOptions.monthCode} bind:weekStart={viewOptions.weekStartCode} weeksShown={WEEKS_SHOWN} />
    {:else}
      <SegmentedSwitch isLight={true} selected={viewOptions.calendarMode} onSelect={(option) => { viewOptions.calendarMode = option.id }}
        options={CALENDAR_MODE_OPTIONS} keyId="id" keyName="name" />
      <CalendarPeriodSelector {mode} bind:month={viewOptions.monthCode} bind:weekStart={viewOptions.weekStartCode} weeksShown={WEEKS_SHOWN} />
    {/if}
    {#if receivablesPayables.isLoading}
      <span class="text-fg-muted">{tr('Updating...|Actualizando...')}</span>
    {/if}
    {#if receivablesPayables.loadError}
      <span class="text-red-fg">{receivablesPayables.loadError}</span>
    {/if}
    <!-- The right end of the toolbar: the report's text search, and the site selector shared by both tabs
         (on a phone's calendar it already sits in the first row). -->
    {#if !isMobileCalendar}
      <div class="ml-auto flex items-center gap-10">
        {#if isReportTab}
          <FilterInput bind:value={reportFilters.searchText} placeholder={tr('Search|Buscar')} css="w-200" />
        {/if}
        {@render siteSelector('w-260')}
        {#if isReportTab}
          <Button color="purple" icon="icon-[fa--download]" css="w-40"
            label="Downloads the report's rows, as filtered, as an Excel file.|Descargar las filas del reporte, tal como están filtradas, en Excel."
            onClick={downloadReport} />
        {/if}
      </div>
    {/if}
  </div>

  {#if isReportTab}
    <ReceivablesPayablesTable lines={reportLines} {today} {counterpartyLabel} css="mb-12" />
  {:else}
  <!-- The only scrolling area of the calendar tab: the overdue bar and the calendar. -->
  <div class="flex-1 min-h-0 overflow-y-auto">
  {#if overdueLines.length || linesWithoutDueDate.length}
    <div class="flex flex-wrap items-center gap-10 mb-10">
      {#if overdueLines.length}
        <button type="button" class="flex flex-wrap items-center gap-8 px-10 py-6 rounded-[4px] border-l-3 bg-red-bg border-red-solid text-red-fg cursor-pointer hover:opacity-75"
          onclick={() => openDocuments(tr('Overdue|Vencido'), overdueLines)}>
          <i class="icon-[fa--clock-o]"></i>
          <span class="font-semibold">{tr('Overdue|Vencido')}</span>
          {#if overdueTotals.receivable.size}<span>{tr('to collect|por cobrar')} {formatCurrencyTotals(overdueTotals.receivable)}</span>{/if}
          {#if overdueTotals.receivable.size && overdueTotals.payable.size}<span>·</span>{/if}
          {#if overdueTotals.payable.size}<span>{tr('to pay|por pagar')} {formatCurrencyTotals(overdueTotals.payable)}</span>{/if}
        </button>
      {/if}
      {#if linesWithoutDueDate.length}
        <button type="button" class="flex items-center gap-8 px-10 py-6 rounded-[4px] border-l-3 bg-amber-bg border-amber-solid text-amber-fg cursor-pointer hover:opacity-75"
          onclick={() => openDocuments(tr('Documents without a due date|Documentos sin fecha de vencimiento'), linesWithoutDueDate)}>
          <i class="icon-[fa--exclamation-triangle]"></i>
          <span>{linesWithoutDueDate.length} {tr('documents without a due date, shown on their issue date|documentos sin fecha de vencimiento, mostrados en su fecha de emisión')}</span>
        </button>
      {/if}
    </div>
  {/if}

  <Calendar {mode} month={viewOptions.monthCode} weekStart={viewOptions.weekStartCode}
    weekEnd={shiftWeekCode(viewOptions.weekStartCode, WEEKS_SHOWN - 1)} activities={cards} css="mb-12">
    {#snippet activityRender(card: IDayCard)}
      <ReceivablesPayablesCard {card} onOpen={openCard} />
    {/snippet}
    {#snippet dayHeaderRender(unixDay: number)}
      {@const net = netByDay.get(unixDay) || 0}
      {#if net !== 0}
        <span class="text-sm leading-none truncate {net > 0 ? 'text-green-fg' : 'text-red-fg'}"
          title={tr('Day net: collected less paid, S/|Neto del día: cobros menos pagos, S/')}>
          {net > 0 ? '+' : ''}{formatN(net / 100, 0)}
        </span>
      {/if}
    {/snippet}
  </Calendar>
  </div>
  {/if}

  <Layer type="side" id={DOCUMENTS_LAYER_ID} width={1100} titleCss="h2 ff-bold" title={documentsLayer?.title || ''}
    onClose={() => { documentsLayer = null }}>
    {#if documentsLayer}
      <ReceivablesPayablesTable lines={documentsLayer.lines} {today} {counterpartyLabel} disableVirtualizer={true} css="mt-8" />
    {/if}
  </Layer>
</Page>
