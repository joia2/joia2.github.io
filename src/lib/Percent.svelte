<script>
	// A percentage as shown (rounded, 2 decimals): tapping it shows it to many decimals as well.
	// part and whole: the two amounts it comes from (in øre), for an exact value; or value, a
	// percentage as it is (the rate)
	import Pct from '#lib/Pct.svelte';
	import { exactPercent, formatPercent } from '#lib/loan.js';
	import { ui } from '#lib/ui.svelte.js';

	let { part, whole, value, prefix = '' } = $props();
	const percent = $derived(value ?? (whole ? (part / whole) * 100 : 0));
	const open = (e) => {
		e.stopPropagation();
		ui.precise = { rounded: `${prefix}${formatPercent(percent)}%`, precise: `${value ?? exactPercent(part, whole || 1)}`.replace('.', ',') + '%' };
	};
</script>

<button type="button" class="percent" onclick={open}>{prefix}{formatPercent(percent)}<Pct /></button>

<style>
	.percent {
		display: inline;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: none;
		font: inherit;
		color: inherit;
		text-decoration: underline dotted color-mix(in srgb, currentColor 40%, transparent);
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.percent:hover:not(:disabled) {
		background: none;
	}
</style>
