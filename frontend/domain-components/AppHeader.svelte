<script lang="ts">
import { fetchOnCourse } from '#core/store.svelte.ts';
import T from '#components/misc/T.svelte';
import { Agent } from '#components/agent/registry.ts';
import AgentChat from '#core/agent/AgentChat.svelte';
import { security } from '#libs/ui-runtime.svelte.ts';
import Button from '#components/buttons/Button.svelte';
import ButtonLayer from '#components/buttons/ButtonLayer.svelte';
import ButtonSelect from '#components/form/ButtonSelect.svelte';
import { pageHeader } from '#domain/page-header.svelte.ts';
import HeaderConfig from '#domain/HeaderConfig.svelte';
import HeaderRequestLogsModal from '#domain/HeaderRequestLogsModal.svelte';
import NotificationsButton from '#domain/NotificationsButton.svelte';
import ReloadPageButton from '#domain/ReloadPageButton.svelte';
import { useUI } from '@genix/ui';

	// Props
	const {
		showMenuButton = false
	}: {
		showMenuButton?: boolean;
	} = $props();
	const ui = useUI();

	const pageViewsID = ui.nextComponentId();

	$effect(() => {
		if (!ui.state.pageOptions?.length) { return; }
		return Agent.register({
			id: pageViewsID,
			type: 'PageViews',
			label: '',
			select: (...ids) => {
				if (ids.length === 0) { return; }
				// Options route through this handle with composite ids
				// "<pageViewsID>:<optionID>" — strip the prefix to get the option id.
				const raw = String(ids[0]);
				const colon = raw.lastIndexOf(':');
				const optID = Number(colon >= 0 ? raw.slice(colon + 1) : raw);
				const match = ui.state.pageOptions.find((opt) => opt.id === optID);
				if (match) { ui.state.pageOptionSelected = match.id; }
			},
		});
	});
</script>

<header	class="_1 fixed top-0 left-0 right-0 bg-gradient-to-r from-indigo-600 to-indigo-700
	shadow-md z-250 flex items-center px-6 md:px-16"
	class:useTopMinimalMenu={ui.state.useTopMinimalMenu}
	class:hidden-on-desktop={pageHeader.current.hiddenOnDesktop}
>

	<!-- Logo Section (Desktop) -->
	{#if !ui.state.useTopMinimalMenu}
		<div class="hidden md:flex items-center justify-center h-full w-56 mr-12">
			<div class="h-40 w-40 bg-black/20 rounded-lg flex items-center justify-center">
				<img src="/images/genix_logo4.svg" alt="Genix Logo" class="w-full h-full p-1" />
			</div>
		</div>
	{/if}

	<!-- Mobile Menu Button: the same 44px footprint as the info button on the other edge. -->
	{#if showMenuButton}
		<button type="button"
			class="md:hidden w-44 h-44 shrink-0 flex items-center justify-center hover:bg-white/10 rounded-lg transition-colors mr-8 cursor-pointer"
			aria-label="Toggle menu"
			onclick={() => { ui.state.mobileMenuOpen = !ui.state.mobileMenuOpen }}
		>
			<i class="text-white text-2xl icon-[fa--bars]"></i>
		</button>
	{/if}

	<!-- Tabs, a search box or the page's own content take the title's place: screen readers and the
	     agent still read which page this is. -->
	{#if pageHeader.current.content || pageHeader.current.menuSearchBox || ui.state.pageOptions?.length > 0}
		<T css="sr-only" text={ui.state.pageTitle} />
	{/if}

	<!-- Title — reserve a stable slot so the agent pill's position doesn't
	     jump as tabs come and go. On a phone there is no pill: the slot takes the free width. -->
	<div class="flex-1 md:flex-none flex items-center min-w-0 md:min-w-[200px] md:shrink-0"
		data-id={!pageHeader.current.content && ui.state.pageOptions?.length > 0 ? `PageViews:${pageViewsID}` : undefined}
	>
		<!-- Page's header props (domain-components/page-header.svelte.ts): its own content, or its
		     options drawn as a search box, take the place of the title / tabs. -->
		{#if pageHeader.current.content}
			{@render pageHeader.current.content()}
		{:else if pageHeader.current.menuSearchBox}
			{@const menuSearchBox = pageHeader.current.menuSearchBox}
			<!-- Until an option is chosen the box shows the page title. -->
			<ButtonSelect options={menuSearchBox.options} keyId="id" keyName="name" selected={menuSearchBox.selectedOption}
				label={ui.state.pageTitle} placeholder={ui.state.pageTitle} color="on-solid" css="w-full md:w-360" layerCss="w-full md:w-466"
				onChange={(pageOption) => menuSearchBox.onSelectOption?.(pageOption.id)} />
		{:else if ui.state.pageOptions?.length > 0}
			{#each ui.state.pageOptions as opt }
			{@const selected = ui.state.pageOptionSelected == opt.id}
				<!-- Long names wrap to two lines inside a capped width, then end in "…". -->
				<button class="_2 max-w-170 px-10" class:_3={selected} aria-label={opt.name}
					data-id="Option:{pageViewsID}:{opt.id}"
					data-selected={selected ? "true" : undefined}
					onclick={() => {
						ui.state.pageOptionSelected = opt.id
					}}><span class="line-clamp-2 break-words"><T text={opt.name} /></span>
				</button>
			{/each}
		{:else}
			<div class="flex items-center gap-10 min-w-0">
				{#if pageHeader.current.onBack}
					<Button icon="icon-[fa--arrow-left]" label="Goes back.|Regresa."
						css="w-40 h-40 shrink-0 flex items-center justify-center rounded-full text-white bg-white/10 hover:bg-white/20 cursor-pointer"
						onClick={pageHeader.current.onBack} />
				{/if}
				<!-- With a subtitle the two lines sit 3px higher to look centered in the bar. -->
				<div class="min-w-0 leading-tight {pageHeader.current.subtitle ? '-mt-3' : ''}">
					<div class="h1 text-white text-lg font-semibold tracking-wide truncate">
						<T text={ui.state.pageTitle} />
					</div>
					{#if pageHeader.current.subtitle}
						<div class="text-[14px] text-white opacity-80 truncate"><T text={pageHeader.current.subtitle} /></div>
					{/if}
				</div>
			</div>
		{/if}
	</div>

	<!-- Agent Chat Widget — pill input centered in the header, desktop only (on a phone it is the
	     info layer's Agent tab). Only rendered while the user is logged in; mount triggers nothing
	     (the stream opens lazily on first user interaction inside the widget). -->
	{#if security.isLogged()}
		<div class="md:flex-1 flex justify-center md:px-16 min-w-0">
			<AgentChat />
		</div>
	{:else}
		<div class="md:flex-1"></div>
	{/if}

	<!-- Right Actions -->
	<div class="flex items-center gap-8 h-full relative">
		<!-- Loading indicator: absolute so it never displaces the settings/reload buttons -->
		{#if fetchOnCourse.size > 0}
			<div class="pm-loading">
				<div class="bg"></div>
				<span>{"Cargando..."}</span>
			</div>
		{/if}

		<!-- Notifications & running processes — always present. On mobile it is the only button:
		     settings and reload move to the side menu footer (SideMenu.svelte). -->
		<NotificationsButton />

		<!-- Settings Dropdown. A Tailwind class on ButtonLayer's wrapper loses to its scoped
		     display, hence this div. -->
		<div class="relative hidden md:flex">
			<!-- Bind the floating settings layer state so nested actions can close it explicitly. -->
			<ButtonLayer layerClass="md:w-640 md:h-460 px-8 py-6"
				bind:isOpen={ui.state.headerSettingsOpen}
				buttonClass="w-40 h-40 rounded-full bg-white/10 hover:bg-white/20
					flex items-center justify-center transition-colors shadow-sm"
				contentCss="px-4 pb-8 md:px-8 md:py-8"
				label="Opens application settings and configuration panel."
			>
				{#snippet button()}
					<span class="text-white text-lg icon-[fa--cog]"></span>
				{/snippet}
				<HeaderConfig />
			</ButtonLayer>
		</div>

		<ReloadPageButton css="hidden md:flex bg-white/10 hover:bg-white/20" iconCss="text-white" />
	</div>
</header>

<HeaderRequestLogsModal />

<style>
	._1 {
		height: var(--header-height);
	}

	@media (min-width: 751px) {
		._1.useTopMinimalMenu {
			margin-left: var(--menu-max-width);
		}
		/* Page's `hideHeader`. Mobile keeps the bar: it holds the side menu button. */
		._1.hidden-on-desktop {
			display: none;
		}
	}

	/* LOADING: absolute so it sits in the reserved gap to the left of the
	   right-actions cluster and never shifts the settings/reload buttons. */
	.pm-loading {
		height: calc(100% - 7px);
		width: 10rem;
		text-align: left;
		position: absolute;
		right: 100%;
		top: 50%;
		transform: translateY(-50%);
		margin-right: 8px;
		line-height: 1;
		display: flex;
		z-index: 210;
		padding: 0.6px 8px 0.6px 1.8rem;
		color: #ffffff;
		overflow: hidden;
		align-items: center;
		border-radius: 7px;
		pointer-events: none;
	}
	/*
	.pm-loading > .pm-counter {
		height: calc(100% - 8px);
		background-color: black;
		color: #fff324;
		width: 1.4rem;
		display: flex;
		align-items: center;
		justify-content: center;
		position: absolute;
		left: 4px;
	}
	*/
	.pm-loading > .bg {
		position: absolute;
		left: -46px;
		right: 0;
		top: 0;
		bottom: 0;
		z-index: -1;
		background: repeating-linear-gradient(-55deg,#000000 1px,#323538 2px,	#393d42 11px,#292827 12px,#000000 20px);
		animation-name: MOVE-BG;
		animation-duration: 0.4s;
		animation-timing-function: linear;
		animation-iteration-count: infinite;
	}

	._2 {
		color: white;
    min-width: 150px;
    background-color: rgba(0, 0, 0, 0.123);
    height: calc(var(--header-height) - 6px);
    margin-top: 6px;
    margin-right: 8px;
    border-radius: 8px 8px 0 0;
    border-bottom: 2px solid transparent;
    padding-top: 2px;
    opacity: 0.7;
    line-height: 1.1;
    cursor: pointer;
    text-underline-offset: 4px;
	}
	._2:not(._3):hover {
		text-decoration: underline;
		opacity: 0.9;
	}
	._2._3 {
		background-color: rgba(0, 0, 0, 0.2);
    border-bottom: 2px solid white;
    border-bottom-color: #00000080;
    font-family: semibold;
    opacity: 1;
	}
	/* On a phone the tabs split the free width evenly (2 tabs → 50% each), whatever their text length. */
	@media (max-width: 750px) {
		._2 {
			flex: 1 1 0;
			min-width: 0;
			max-width: none;
			/* Tight insets so three tabs still fit a word like "Calendario" on a 412px phone. */
			padding-inline: 4px;
			margin-right: 6px;
		}
	}
	/* The dark translucent underline disappears against the dark page below the header. */
	:global(body.dark) ._2._3 {
		border-bottom-color: #db952d;
	}

	/* LOADING BAR */
	@keyframes MOVE-BG {
		from {
			transform: translateX(0);
		}

		to {
			transform: translateX(46px);
		}
	}
</style>
