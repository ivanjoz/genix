<script lang="ts">
  import Page from '#domain/Page.svelte'
  import { tr } from '#core/store.svelte.ts'
  import { todayUnixDay } from '#libs/helpers.ts'
  import { WarehousesService } from '#routes/business/branches-warehouses/branches-warehouses.svelte.ts'
  import { cashFlowLanes, LANE_TOTAL } from '#routes/finance/cash-flow/cash-flow.ts'
  import { CashFlowEntriesService } from '#services/finance/cash-flow.svelte.ts'
  import PlannedEntriesTable from './PlannedEntriesTable.svelte'

  // The planned one-off movements the projected cash flow (finance/cash-flow) adds as its Planned row.
  const entriesService = new CashFlowEntriesService(true)
  const sitesService = new WarehousesService()
  const today = todayUnixDay()

  // An entry belongs to a site or to the company lane (no site), never to the whole-company total.
  const siteOptions = $derived(cashFlowLanes(sitesService.Sedes, false)
    .filter((lane) => lane.id !== LANE_TOTAL).map((lane) => ({ id: lane.id, name: tr(lane.name) })))
</script>

<Page title="Planned Movements|Movimientos Planificados">
  <PlannedEntriesTable {entriesService} {today} {siteOptions} />
</Page>
