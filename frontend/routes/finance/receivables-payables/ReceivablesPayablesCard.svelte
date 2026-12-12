<script lang="ts">
  import { tr } from '#core/store.svelte.ts'
  import { CARD_SALE, CARD_SALES_GROUPED, type IDayCard } from './receivables-payables.ts'
  import { formatCurrencyTotals } from './receivables-payables.utils.ts'

  // A calendar card's content, inside the Calendar's colored card: its title, how many documents it
  // groups and what they add up to per currency. The whole card opens its documents.
  let { card, onOpen }: { card: IDayCard, onOpen: (card: IDayCard) => void } = $props()
</script>

<button type="button" class="block w-full min-w-0 text-left cursor-pointer hover:opacity-75" onclick={() => onOpen(card)}>
  <div class="flex items-center gap-4 text-sm font-semibold leading-tight">
    {#if card.hasOverdue}<i class="icon-[fa--clock-o] shrink-0"></i>{/if}
    {#if card.hasMissingDueDate}<i class="icon-[fa--exclamation-triangle] shrink-0" title={tr('A document has no due date|Un documento no tiene fecha de vencimiento')}></i>{/if}
    <span class="truncate">{tr(card.title)}</span>
  </div>
  <div class="text-sm leading-tight opacity-75 truncate">
    <!-- A sales card's title already says how many sales it holds. -->
    {#if card.cardKind !== CARD_SALE && card.cardKind !== CARD_SALES_GROUPED && card.lines.length > 1}{card.lines.length} docs · {/if}{formatCurrencyTotals(card.totals)}
  </div>
</button>
