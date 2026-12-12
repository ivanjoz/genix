<script lang="ts">
  import StatCard from '#components/cards/StatCard.svelte'
  import { tr } from '#core/store.svelte.ts'
  import { formatN, formatTime } from '#libs/helpers.ts'
  import { firstNegativeDay, type ICashFlowGrid } from './cash-flow.ts'
  import { breakEvenPriceChange, lowestBalance, marginAfterPriceChange } from './cash-flow-insights.ts'
  import type { ICashFlowWarning } from './cash-flow-warnings.ts'

  // The report's cards, over the lane and the period the page shows: where the cash stands today,
  // what is owed both ways, when it runs out, the margin and how much it would have to rise to keep
  // the cash positive, and the forecast's warnings (the card opens them).
  let { dailyGrid, openTotals, salesMargin, warnings, onOpenWarnings }: {
    /** The period's days, unfolded: the cards answer by day whatever the table's columns. */
    dailyGrid: ICashFlowGrid
    openTotals: { receivable: number, payable: number }
    salesMargin: number | null
    warnings: ICashFlowWarning[]
    onOpenWarnings: () => void
  } = $props()

  const soles = (cents: number) => `S/ ${formatN(cents / 100, 0)}`
  const percent = (ratio: number) => `${formatN(ratio * 100, 1)}%`
  const dateOf = (unixDay: number) => formatTime(unixDay, 'd-m-Y') as string

  const negativeDay = $derived(firstNegativeDay(dailyGrid))
  const lowest = $derived(lowestBalance(dailyGrid))
  const breakEven = $derived(breakEvenPriceChange(dailyGrid))
  const highWarnings = $derived(warnings.filter((warning) => warning.severity === 'high').length)
  const mediumWarnings = $derived(warnings.filter((warning) => warning.severity === 'medium').length)

  // The break-even margin card: the margin at which the period's lowest balance is exactly zero. Above
  // today's margin (red) the cash goes negative and prices must rise; below it, the room prices have
  // to drop. The change only reaches what the forecast sales collect. Its tooltip is one short
  // sentence (the card's tooltip holds 2 lines) that carries the price change.
  const breakEvenMargin = $derived.by((): { value: string, tooltip: string, isAlert: boolean } => {
    if (breakEven.status === 'unreachable') {
      return { value: tr('Not enough|No alcanza'), isAlert: true,
        tooltip: `${tr('Negative on|Negativa el')} ${dateOf(breakEven.day)}, ${tr('before any forecast sale is collected.|antes de cobrar ventas pronosticadas.')}` }
    }
    if (breakEven.status === 'without-sales') {
      return { value: tr('Any|Cualquiera'), isAlert: false,
        tooltip: tr('The cash stays at or above zero even if the forecast sales collect nothing.|La caja se mantiene en cero o más aunque las ventas pronosticadas no cobren nada.') }
    }
    const isRise = breakEven.rate > 0
    const tooltip = isRise
      ? `${tr('Raising forecast sale prices|Subir precios de las ventas pronosticadas')} ${percent(breakEven.rate)} ${tr('brings the lowest balance to zero.|lleva el saldo mínimo a cero.')}`
      : `${tr('Forecast sale prices can drop|Los precios de las ventas pronosticadas pueden bajar')} ${percent(-breakEven.rate)} ${tr('before the cash goes below zero.|antes de que la caja baje de cero.')}`
    if (salesMargin === null) {
      return { value: `${tr('Prices|Precios')} ${isRise ? '+' : '−'}${percent(Math.abs(breakEven.rate))}`, tooltip, isAlert: isRise }
    }
    const margin = marginAfterPriceChange(salesMargin, breakEven.rate)
    const marginGap = (margin - salesMargin) * 100
    return { value: `${percent(margin)} (${marginGap > 0 ? '+' : '−'}${formatN(Math.abs(marginGap), 1)} pp)`, tooltip, isAlert: isRise }
  })
</script>

<!-- Title and value only; the tooltip (2 lines at most) carries the explanation and, where it adds
     something, the card's specifics (the day, the price rise, the warnings by severity). -->
<div class="grid grid-cols-2 xl:grid-cols-4 gap-10 mb-12" aria-label="Cash flow summary">
  <StatCard title="Opening cash|Saldo inicial" value={soles(dailyGrid.opening)} valueCss={dailyGrid.opening < 0 ? 'text-red-fg' : ''}
    tooltip="Cash today in the registers and banks of this view.|Dinero hoy en las cajas y bancos de esta vista." />
  <StatCard title="Accounts receivable|Cuentas por cobrar" value={soles(openTotals.receivable)}
    tooltip="Credit sales not collected yet, whatever their due date.|Ventas al crédito aún no cobradas, sea cual sea su vencimiento." />
  <StatCard title="Accounts payable|Cuentas por pagar" value={soles(openTotals.payable)}
    tooltip="Purchases and bills registered and not paid yet, whatever their due date.|Compras y gastos registrados aún no pagados, sea cual sea su vencimiento." />
  <StatCard title="Cash runs out on|La caja se acaba el" value={negativeDay ? dateOf(negativeDay) : tr('Does not run out|No se acaba')}
    valueCss={negativeDay ? 'text-red-fg' : 'text-green-fg'}
    tooltip="The first day the balance goes below zero in the period shown.|El primer día en que el saldo baja de cero en el periodo mostrado." />

  <StatCard title="Average sales margin|Margen promedio de venta" value={salesMargin === null ? '—' : percent(salesMargin)}
    tooltip="What each sol sold (without IGV) leaves over its cost at today's average cost (last 12 months).|Lo que deja cada sol vendido (sin IGV) sobre su costo al costo promedio de hoy (últimos 12 meses)." />
  <StatCard title="Break-even margin|Margen para punto equilibrio" value={breakEvenMargin.value} valueCss={breakEvenMargin.isAlert ? 'text-red-fg' : ''}
    tooltip={breakEvenMargin.tooltip} />
  <StatCard title="Lowest balance|Saldo mínimo" value={soles(lowest.amount)} valueCss={lowest.amount < 0 ? 'text-red-fg' : ''}
    tooltip={`${tr('On|El')} ${dateOf(lowest.day)}: ${tr('the lowest closing balance of the period.|el saldo de cierre más bajo del periodo.')}`} />
  <StatCard title="Warnings|Alertas" valueCss={highWarnings ? 'text-red-fg' : ''} onClick={onOpenWarnings}
    tooltip={`${highWarnings} ${tr('high|altas')} · ${mediumWarnings} ${tr('medium|medias')}. ${tr('What the forecast had to assume; click to open.|Lo que la proyección tuvo que asumir; clic para verlas.')}`}>
    <span class="icon-[fa--exclamation-triangle] mr-6 align-[-2px]"></span>{warnings.length}
  </StatCard>
</div>
