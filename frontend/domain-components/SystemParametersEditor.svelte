<script lang="ts">
import { hideLoading, showLoading } from '@genix/ui/notify';
import { systemParameters } from '#services/system-paremeters.ts';
import { saveSystemParameters, type ISystemParameter } from '#services/services/system-parameters.svelte.ts';
import { companyGlobalInfo } from '#services/config/company-global-info.svelte.ts';

    import SearchCard from '#components/cards/SearchCard.svelte';
    import Checkbox from '#components/form/Checkbox.svelte';
    import { untrack } from 'svelte';
    import CheckboxOptions from '#components/form/CheckboxOptions.svelte';

	companyGlobalInfo.fetch();

	// We use an object where keys are ParameterID and values are the record data
	// This allows us to use the saveOn={form[id]} pattern
	let form = $state({} as Record<number, ISystemParameter>);

	// Initialize form when records are loaded or changed
	$effect(() => {		
		if(!companyGlobalInfo.isReady){ return }
		untrack(() => {
			const newForm = { ...form };
			for (const config of systemParameters) {
				const record = companyGlobalInfo.systemParametersMap.get(config.id);
				if (record) {
					newForm[config.id] = { ...record };
				} else if (!newForm[config.id]) {
					newForm[config.id] = {
						ID: config.id,
						ValueText: "",
						ValueInts: [],
						Value: 0,
						Updated: 0,
						UpdatedBy: 0
					} as ISystemParameter;
				}
			}
			form = newForm;
		})
	});

	async function save() {
		showLoading("Guardando...");
		const toSave = Object.values(form);

		try {
			await saveSystemParameters(toSave);
		} catch (e) {
			console.error("Error saving parameters", e);
		} finally {
			hideLoading();
		}
	}
</script>

<div class="p-24 space-y-24 max-w-600 bg-surface rounded-xl shadow-sm border border-line-soft">
	<div class="flex items-center justify-between mb-24 pb-16 border-b border-line-soft">
		<div>
			<h2 class="text-xl font-bold text-fg">Configuración de Ventas</h2>
			<p class="text-sm text-fg-muted mt-2">Personaliza el comportamiento del módulo de ventas</p>
		</div>
		<button class="bx-blue py-10 px-20 flex items-center gap-8 shadow-sm hover:shadow-md transition-all" onclick={save}>
			<span>Guardar</span>
			<i class="icon-[fa--floppy-o]"></i>
		</button>
	</div>

	<div class="space-y-20">
		{#each systemParameters as param}
			{#if form[param.id]}
				<div class="bg-surface-soft/50 p-20 rounded-xl border border-line-soft hover:border-blue-border transition-colors group">
					<div class="pl-4">
						{#if param.type === 'multiselect'}
							<div class="mb-4">{param.name}</div>
							<CheckboxOptions 
								options={param.options || []}
								keyId="id" type="multiple"
								keyName="name"
								bind:saveOn={form[param.id]}
								save="ValueInts"
							/>
						{:else if param.type === 'checkbox'}
							<Checkbox useNumber
								label={param.name}
								bind:saveOn={form[param.id]}
								save="Value"
								css="py-8 font-bold text-fg-soft"
							/>
						{/if}
					</div>
				</div>
			{/if}
		{/each}
	</div>
</div>
