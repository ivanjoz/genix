<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { canOpenRoute, getSessionMenuModule } from '#core/modules.svelte.ts';
  import { Core, tr } from '#core/store.svelte.ts';
  import MobileLayerVertical from '#components/layers/MobileLayerVertical.svelte';
  import OptionsStrip from '#components/navigation/OptionsStrip.svelte';
  import HeaderConfig, { headerConfigTab, headerConfigTabOptions, selectHeaderConfigTab } from '#domain/HeaderConfig.svelte';
  import ModuleSelector from '#domain/ModuleSelector.svelte';
  import ReloadPageButton from '#domain/ReloadPageButton.svelte';
  import { SideMenu, useUI, type MenuGroup } from '@genix/ui';
  import { untrack } from 'svelte';

  const ui = useUI();

  // Always one module's menus (db/modules.toml); on "/", those of the module the user came from.
  // Pages the session cannot open are hidden, and genix-ui drops a group left without options.
  const menuModel = $derived.by<MenuGroup[]>(() =>
    (getSessionMenuModule(page.url.pathname)?.menus || []).map((menuGroup) => ({
      id: menuGroup.id,
      name: menuGroup.name,
      minName: menuGroup.minName,
      options: menuGroup.pages.map((menuPage) => ({
        name: menuPage.name,
        route: menuPage.route,
        icon: menuPage.icon,
        disabled: menuPage.pending,
      })),
    })),
  );

  // HeaderConfig fetches credit usage on mount, so it mounts on the first open and then stays
  // mounted, which keeps the sheet's height stable while it slides closed.
  let settingsSheetOpen = $state(false);
  let settingsSheetMounted = $state(false);
  // Closing the menu closes the sheet too, or its backdrop would keep blocking taps on the page.
  $effect(() => { if (!ui.state.mobileMenuOpen) { untrack(() => { settingsSheetOpen = false; }); } });
</script>

<!-- Genix owns menu declaration, access policy, routing, branding, and agent visibility. -->
<div data-menu-root="true">
  <SideMenu
    model={menuModel}
    activePath={page.url.pathname}
    bind:open={ui.state.mobileMenuOpen}
    useTopMinimalMenu={ui.state.useTopMinimalMenu}
    canAccess={(menuItem) => canOpenRoute(menuItem.route || '')}
    translate={(value) => tr(value, Core.languaje)}
    onNavigate={(route) => goto(route)}
  >
    {#snippet header(isMobile)}<ModuleSelector {isMobile} />{/snippet}
    <!-- The module selector took the logo's place at the top, so the brand sits at the bottom. -->
    {#snippet desktopFooter()}
      <!-- pl-13 + the slot's 6px centers the 32px logo in the 70px collapsed menu. -->
      <div class="flex items-center pl-13">
        <img class="w-32 h-32 shrink-0" src="/images/genix_logo4.svg" alt="Genix" />
        <span class="side-menu-expanded-only ff-bold text-xl -ml-2 whitespace-nowrap">enix</span>
      </div>
    {/snippet}
    <!-- Mobile only: the header keeps just the info button there, so settings and reload live here.
         Settings open as a bottom sheet with its own open state: binding ui.state.headerSettingsOpen
         like the header's gear would let the hidden header instance's click-outside close it. -->
    {#snippet footer()}
      <div class="flex items-center justify-between gap-10">
        <img src="/images/genix_logo3.svg" alt="Genix" class="size-36" />
        <div class="flex items-center gap-10">
          <button class="w-40 h-40 rounded-full bg-surface-muted hover:bg-surface-strong flex items-center justify-center transition-colors shadow-sm"
            aria-label="Opens application settings and configuration panel."
            onclick={() => { settingsSheetOpen = true; settingsSheetMounted = true; }}>
            <i class="text-fg-soft text-lg icon-[fa--cog]"></i>
          </button>
          <MobileLayerVertical title="Settings|Configuración" closedHeightPx={0} fitContent
            show={settingsSheetOpen}
            onToggle={(nextState) => { settingsSheetOpen = nextState; }}>
            <!-- The tabs replace the sheet's title, spread over the full width (useMobileGrid). -->
            {#snippet header()}
              <OptionsStrip options={headerConfigTabOptions} keyId="id" keyName="name" useMobileGrid
                selected={headerConfigTab.selected} onSelect={(tab) => selectHeaderConfigTab(tab.id)} />
            {/snippet}
            {#if settingsSheetMounted}<div class="px-8 pt-8 pb-12"><HeaderConfig hideTabs /></div>{/if}
          </MobileLayerVertical>
          <ReloadPageButton css="flex bg-surface-muted hover:bg-surface-strong" iconCss="text-fg-soft" />
        </div>
      </div>
    {/snippet}
  </SideMenu>
</div>
