<script lang="ts">
  import Page from '#domain/Page.svelte'
  import SalesPlanMaintainer from './SalesPlanMaintainer.svelte'
</script>

<!-- The owner's manual sales plan (base quantity × seasonality curve). Not to be confused with
     sales/sales-forecast, the statistical forecast computed from sales history. -->
<Page title="Sales Plan|Plan de Ventas">
  <SalesPlanMaintainer />
</Page>
