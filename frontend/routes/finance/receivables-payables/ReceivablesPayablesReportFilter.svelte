<script lang="ts">
  import ButtonLayer from '#components/buttons/ButtonLayer.svelte'
  import DateInput from '#components/form/DateInput.svelte'
  import SearchSelect from '#components/form/SearchSelect.svelte'
  import KeyValueStrip from '#components/misc/KeyValueStrip.svelte'
  import { tr } from '#core/store.svelte.ts'
  import { formatTime } from '#libs/helpers.ts'
  import { LINE_STATE_NAMES, LINE_TYPE_NAMES, type IReportFilters } from './receivables-payables.ts'
  import { CURRENCY_SYMBOLS } from './receivables-payables.utils.ts'

  // The report tab's filters, in a popover behind a search button; next to it, a strip with the
  // filters that are set. Every filter applies as it changes: the lines are already in the browser.
  let { filters = $bindable(), counterpartyOptions }: {
    filters: IReportFilters, counterpartyOptions: { ID: number, Name: string }[],
  } = $props()

  const optionsOf = (names: Record<number, string>) => Object.entries(names).map(([id, name]) => ({ id: Number(id), name: tr(name) }))
  const directionOptions = [{ id: 1, name: tr('To collect|Por cobrar') }, { id: -1, name: tr('To pay|Por pagar') }]
  const lineTypeOptions = optionsOf(LINE_TYPE_NAMES)
  const lineStateOptions = optionsOf(LINE_STATE_NAMES)
  const currencyOptions = optionsOf(CURRENCY_SYMBOLS)

  const nameOf = (options: { id: number, name: string }[], id: number | string) => options.find((option) => option.id === Number(id))?.name || ''
  let isFilterOpen = $state(false)
</script>

<ButtonLayer buttonClass="bx-purple" bind:isOpen={isFilterOpen} horizontalOffset={0} useOutline={true}
  edgeMargin={0} buttonClassOnShow="bx-red" layerClass="w-600"
  icon="icon-[fa--search]" iconOnShow="icon-[fa--close]"
  label="Opens the receivables and payables report filter.|Abrir el filtro del reporte de por pagar y cobrar.">
  <div class="w-full grid grid-cols-24 gap-12 p-12">
    <DateInput label="Due from|Vence desde" css="col-span-12" bind:saveOn={filters} save="dueFrom" />
    <DateInput label="Due until|Vence hasta" css="col-span-12" bind:saveOn={filters} save="dueTo" />
    <SearchSelect label="Collect / Pay|Cobrar / Pagar" css="col-span-12" bind:saveOn={filters} save="direction"
      options={directionOptions} keyId="id" keyName="name" placeholder="All|Todos" />
    <SearchSelect label="Type|Tipo" css="col-span-12" bind:saveOn={filters} save="lineType"
      options={lineTypeOptions} keyId="id" keyName="name" placeholder="All|Todos" />
    <SearchSelect label="State|Estado" css="col-span-12" bind:saveOn={filters} save="lineState"
      options={lineStateOptions} keyId="id" keyName="name" placeholder="All|Todos" />
    <SearchSelect label="Currency|Moneda" css="col-span-12" bind:saveOn={filters} save="currencyType"
      options={currencyOptions} keyId="id" keyName="name" placeholder="All|Todos" />
    <SearchSelect label="Supplier / Client|Proveedor / Cliente" css="col-span-24" bind:saveOn={filters} save="counterpartyID"
      options={counterpartyOptions} keyId="ID" keyName="Name" placeholder="All|Todos" />
  </div>
</ButtonLayer>
<KeyValueStrip
  label1="Due from|Vence desde" value1={filters.dueFrom} getContent1={(day) => formatTime(day, 'd-m-Y') as string}
  label2="Due until|Vence hasta" value2={filters.dueTo} getContent2={(day) => formatTime(day, 'd-m-Y') as string}
  label3="Collect / Pay|Cobrar / Pagar" value3={filters.direction} getContent3={(id) => nameOf(directionOptions, id)}
  label4="Type|Tipo" value4={filters.lineType} getContent4={(id) => nameOf(lineTypeOptions, id)}
  label5="State|Estado" value5={filters.lineState} getContent5={(id) => nameOf(lineStateOptions, id)}
  label6="Currency|Moneda" value6={filters.currencyType} getContent6={(id) => nameOf(currencyOptions, id)}
  label7="Supplier / Client|Proveedor / Cliente" value7={filters.counterpartyID}
  getContent7={(counterpartyID) => counterpartyOptions.find((option) => option.ID === Number(counterpartyID))?.Name || `#${counterpartyID}`} />
