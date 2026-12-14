<script>
	// The percentage tapped (Percent.svelte): as shown, and to many decimals
	import Sheet from '#lib/Sheet.svelte';
	import { ui } from '#lib/ui.svelte.js';
</script>

<Sheet title="precise value" bind:open={() => Boolean(ui.precise), (open) => !open && (ui.precise = null)}>
	{#if ui.precise}
		<dl>
			<dt>shown</dt>
			<dd>{ui.precise.rounded}</dd>
			<dt>precise</dt>
			<dd class="precise">{ui.precise.precise}</dd>
		</dl>
	{/if}
</Sheet>

<style>
	dl {
		margin: 0;
		padding: 0 1.5rem 1.5rem;
	}
	dt {
		font-size: 0.75rem;
		color: var(--muted);
	}
	dd {
		margin: 0 0 0.75rem;
		font-variant-numeric: tabular-nums;
	}
	.precise {
		overflow-wrap: anywhere;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.85rem;
	}
</style>
