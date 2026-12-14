<script>
	import Percent from '#lib/Percent.svelte';
	import TriangleAlert from '@lucide/svelte/icons/triangle-exclamation-point';
	import Check from '@lucide/svelte/icons/check';
	import MoveLeft from '@lucide/svelte/icons/move-left';
	import MoveRight from '@lucide/svelte/icons/move-right';
	import { formatAmount, formatKr, parseAmount, PEOPLE, TAX_DEDUCTION } from '#lib/loan.js';
	import { typing } from '#lib/loan.svelte.js';

	// row: one month from compute(); entry: what the data file holds for that month
	// effective: the effective rate from this month on (effektiv rente), in percent
	let { row, entry, first, today, names, effective, onedit } = $props();

	// "2026 dec": the payment made on 1 December 2026
	const label = $derived(
		`${row.month.slice(0, 4)} ${new Date(`${row.month}-01T12:00:00`).toLocaleDateString('en', { month: 'short' }).toLowerCase()}`
	);

	// Saves a field when it loses focus. Text that isn't an amount puts the field back as it was.
	// key: a person ('cyan', 'mint'), 'interest', 'fee' or 'lo'
	const edited = (key) => (event) => {
		const input = event.currentTarget;
		const value = parseAmount(input.value);
		const keepsRate = key === 'interest' && first && value === null; // the first month must have a rate
		if (value === undefined || keepsRate) {
			input.value = key === 'interest' ? (entry.interest ?? '') : shown(key);
			return;
		}
		onedit(key, value);
	};

	// The debt one person repaid in money this month: kept per person
	const editedDebt = (p) => (event) => {
		const input = event.currentTarget;
		const value = parseAmount(input.value);
		if (value === undefined) {
			input.value = formatAmount(entry.debt?.[p]);
			return;
		}
		onedit('debt', value, p);
	};

	// The checkbox inside a paid field: checked when any amount is entered. Ticking stores today's
	// minimum, with anything overdue, as the amount paid; unticking clears it.
	const paidMinimum = (s) => s.typed;
	const toggleMinimum = (p) => onedit(p, paidMinimum(row.people[p]) ? null : row.people[p].owed / 100);

	// What a paid field shows: the amount typed
	const shown = (key) => formatAmount(entry[key]);
	// The fee without øre when it has none: 60, or 60,50
	const whole = (kr) => (kr == null || kr === '' ? '' : new Intl.NumberFormat('nb-NO', { maximumFractionDigits: 2 }).format(kr));

	// What the bank charges this month, and each person's part of it, of the principal and of the
	// interest, in percent: 56,25
	const sum = (key) => row.people.cyan[key] + row.people.mint[key];
	const bank = $derived(row.loan ? sum('min') : 0);
	// What a payment really costs: less the tax it saves on its interest and fees (rentefradrag)
	const actually = (s) => s.paid - Math.round(TAX_DEDUCTION * (s.interest + s.feePaid));

	// Swiping a row on a touch screen ticks or unticks a side: right for the left person, left for
	// the right one. Vertical scrolling stays with the browser (touch-action), which cancels the swipe.
	// Behind the row, the side's color and a check show as it slides; the side is kept after
	// release so the color stays while the row slides back.
	const SWIPE = 90; // px the finger must travel to tick or untick
	let startX = null;
	let dx = $state(0);
	let side = $state('cyan');
	const swipeStart = (e) => {
		if (e.pointerType !== 'mouse' && row.loan && e.target !== document.activeElement) startX = e.clientX;
	};
	const swipeMove = (e) => {
		if (startX === null) return;
		dx = e.clientX - startX;
		side = PEOPLE[dx > 0 ? 0 : 1];
	};
	const swipeEnd = (e) => {
		const p = PEOPLE[dx > 0 ? 0 : 1];
		if (e.type === 'pointerup' && Math.abs(dx) > SWIPE && row.people[p].owed) toggleMinimum(p);
		startX = null;
		dx = 0;
	};
</script>

<div class="swipe">
<span class="reveal {side}" style:--fill="{Math.min(100, (Math.abs(dx) / SWIPE) * 100)}%"><Check size={22} /></span>
<div
	class="row"
	class:now={row.month === today}
	class:swiping={dx}
	data-month={row.month}
	style:transform={dx ? `translateX(${Math.max(-80, Math.min(80, dx * 0.6))}px)` : null}
	onpointerdown={swipeStart}
	onpointermove={swipeMove}
	onpointerup={swipeEnd}
	onpointercancel={swipeEnd}
>
	{@render tick('cyan')}
	{#each PEOPLE as p, i (p)}
		{#if i === 1}
			<div class="mid">
				{#if row.loan}
					<!-- The bank's total for the month; each person's part of it shows beside their field -->
					<span class="bank" title="what the bank charges this month">
						<MoveLeft size={12} />{formatKr(bank)}<MoveRight size={12} />
					</span>
				{/if}
				<span class="month">{label}</span>
				<!-- The rate and the fee on one line: (5.03%) (60 kr) -->
				<span class="rates">
				<span class="affix" class:changed={row.rateChanged}>
					<input
						class="suffixed"
						inputmode="decimal"
						value={entry.interest ?? ''}
						placeholder={String(row.rate)}
						aria-label="interest in percent"
						oninput={typing}
						onchange={edited('interest')}
					/>
					<span class="suffix" aria-hidden="true">%</span>
				</span>
				{#if row.loan}
					<span class="affix" class:changed={row.feeChanged}>
						<input
							class="suffixed"
							inputmode="decimal"
							value={whole(entry.fee)}
							placeholder={whole(row.fee / 100)}
							aria-label="fee in kroner"
							oninput={typing}
							onchange={edited('fee')}
						/>
						<span class="suffix" aria-hidden="true">kr</span>
					</span>
				{/if}
				</span>
				{#if effective != null}
					<!-- With the fees, as the bank shows it (effektiv rente) -->
					<span class="effective">effective <Percent value={effective} /></span>
				{/if}
			</div>
		{/if}

		<div class="side {p}">
			{#if row.loan}
				{@const s = row.people[p]}
				<span class="payline">
				<span class="affix">
					<button
						class="minimum {p}"
						role="checkbox"
						aria-checked={paidMinimum(s)}
						aria-label="{names[p]} paid"
						disabled={!s.owed}
						onclick={() => toggleMinimum(p)}
					>
						{#if paidMinimum(s)}<Check size={14} />{/if}
					</button>
					<input
						class="checkable"
						inputmode="decimal"
						value={shown(p)}
						placeholder={formatKr(s.owed)}
						aria-label="paid by {names[p]}"
						oninput={typing}
						onchange={edited(p)}
					/>
				</span>
				<span class="share" title="{names[p]}'s part of what the bank charges"><Percent part={row.people[p].min} whole={sum('min')} /></span>
				</span>
				<dl>
					<dt title="paid, less the 22% tax saved on its interest and fees">actually</dt>
					<dd>{formatKr(actually(s))}</dd>
					<dt>principal</dt>
					<dd>{formatKr(s.principal)}</dd>
					<dt><span class="long">interest</span><span class="short">intere.</span> (<Percent part={row.people[p].interest} whole={sum('interest')} />)</dt>
					<dd>{formatKr(s.interest)}</dd>
					{#if p === 'mint'}
						<!-- Iago's part of the LO fee: less 22%, by the principal left (3.9) -->
						<dt>LO (<Percent part={row.lo.part} whole={row.lo.whole} />)</dt>
						<dd>{formatKr(row.lo.owed)}</dd>
					{/if}
				</dl>
				{#if s.covered < 0}
					<p class="minus">−{formatKr(-s.covered)} kr</p>
				{:else if s.covered > 0}
					<p class="plus">+{formatKr(s.covered)} kr</p>
				{/if}
				{#if row.owing === p || entry.debt?.[p] != null}
					<!-- While this person owes the other, the debt can also be repaid in money (3.4.3).
					     An amount once typed always shows, so it can be seen and cleared. -->
					<span class="affix">
						<span class="prefix" aria-hidden="true">debt</span>
						<input
							class="prefixed debt"
							inputmode="decimal"
							value={formatAmount(entry.debt?.[p])}
							placeholder="0,00"
							aria-label="debt repaid in money by {names[p]}"
							oninput={typing}
							onchange={editedDebt(p)}
						/>
					</span>
					{#if row.debtSurplus[p]}
						<p class="warn">
							<TriangleAlert size={14} />{formatKr(row.debtSurplus[p])} kr {row.owing === p ? 'more than the debt' : 'but no debt to repay'}
						</p>
					{/if}
					{#if Math.sign(row.debt) === (p === 'cyan' ? 1 : -1)}
						<p class="minus">still owes {formatKr(Math.abs(row.debt))} kr</p>
					{/if}
				{/if}
				{#if p === 'cyan'}
					<!-- The LO fee as on the payslip (3.9) -->
					<span class="affix lo">
						<span class="prefix" aria-hidden="true">LO</span>
						<input
							class="prefixed suffixed"
							inputmode="decimal"
							value={formatAmount(entry.lo)}
							aria-label="LO fee in kroner"
							oninput={typing}
							onchange={edited('lo')}
						/>
						<span class="suffix" aria-hidden="true">kr</span>
					</span>
				{/if}
				{#if s.overdueIn}
					<!-- Paid first this month: what was overdue, with its late-payment interest -->
					<p class="minus">incl. {formatKr(s.overdueIn)} kr overdue (late interest {formatKr(s.late)})</p>
				{/if}
				{#if s.overdue}
					<p class="warn"><TriangleAlert size={14} />{formatKr(s.overdue)} kr overdue</p>
				{/if}
				{#if s.surplus}
					<p class="warn"><TriangleAlert size={14} />{formatKr(s.surplus)} kr more than owed</p>
				{/if}
			{:else if row.debtor === p}
				<input
					inputmode="decimal"
					value={formatAmount(entry[p])}
					placeholder="0,00"
					aria-label="paid by {names[p]}"
					oninput={typing}
					onchange={edited(p)}
				/>
				<dl>
					<dt>interest</dt>
					<dd>+{formatKr(row.debtInterest)}</dd>
				</dl>
				<p class="minus">−{formatKr(Math.abs(row.debt))} kr</p>
				{#if row.surplus}
					<p class="warn"><TriangleAlert size={14} />{formatKr(row.surplus)} kr more than owed</p>
				{/if}
			{:else}
				<p class="plus">+{formatKr(Math.abs(row.debt))} kr</p>
			{/if}
		</div>
	{/each}
	{@render tick('mint')}
</div>
</div>

<!-- On big screens, at each end of the row: tick or untick that side, like the swipe on a phone -->
{#snippet tick(p)}
	{@const s = row.loan ? row.people[p] : null}
	<button
		type="button"
		class="tick {p}"
		class:paid={s && paidMinimum(s)}
		disabled={!s?.owed}
		onclick={() => toggleMinimum(p)}
		aria-label="{names[p]} paid"
		aria-pressed={Boolean(s && paidMinimum(s))}
	>
		{#if s?.owed}<Check size={20} />{/if}
	</button>
{/snippet}

<style>
	.swipe {
		position: relative;
		overflow: hidden;
	}
	.reveal {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		padding-inline: 1.5rem;
		/* The side's color fills in with the swipe, full once far enough to count */
		background: color-mix(in srgb, var(--cyan) var(--fill), var(--bg));
		color: var(--bg);
	}
	.reveal.mint {
		background: color-mix(in srgb, var(--mint) var(--fill), var(--bg));
	}
	.swipe:has(.now) {
		border-radius: 14px;
	}
	.reveal.mint {
		justify-content: flex-end;
	}
	.row {
		position: relative;
		background: var(--bg);
		display: grid;
		/* The same space at both outer edges and between the columns keeps the fields narrow on
		   wide screens; it shrinks with the screen */
		--space: clamp(0.25rem, 4vw - 0.5rem, 2.5rem);
		grid-template-columns: 1fr 6.25rem 1fr;
		gap: 0.75rem max(0.75rem, var(--space));
		padding: 0.9rem var(--space);
		scroll-margin-top: 56px; /* lands below the top bar when jumped to */
		border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
		touch-action: pan-y;
		transition: transform 0.2s;
	}
	.tick {
		display: none;
	}
	/* Big screens with a mouse: the row gets a 50 px button at each end, as tall as the row */
	@media (min-width: 720px) and (hover: hover) {
		.row {
			--room: calc(max(0.75rem, var(--space)) - 0.4rem);
			grid-template-columns: 50px 1fr calc(6.25rem + 2 * var(--room)) 1fr 50px;
			column-gap: 0.4rem; /* the buttons close to the content */
			padding-inline: 0.4rem;
		}
		/* …while the middle keeps its usual room from the two sides */
		.mid {
			padding-inline: var(--room);
		}
		.tick {
			display: grid;
			place-items: center;
			align-self: stretch;
			margin-block: -0.5rem; /* most of the row's height, with a little room around */
			padding: 0;
			border: 0;
			border-radius: 12px;
			background: transparent;
			color: var(--muted);
		}
		.tick.cyan:hover:not(:disabled) {
			background: color-mix(in srgb, var(--cyan) 22%, transparent);
		}
		.tick.mint:hover:not(:disabled) {
			background: color-mix(in srgb, var(--mint) 22%, transparent);
		}
		/* Paid: the side's full color, as the swipe shows it */
		.tick.paid.cyan,
		.tick.paid.cyan:hover:not(:disabled) {
			background: color-mix(in srgb, var(--cyan) 70%, var(--muted)); /* softer than the swipe's */
			color: var(--bg);
		}
		.tick.paid.mint,
		.tick.paid.mint:hover:not(:disabled) {
			background: color-mix(in srgb, var(--mint) 70%, var(--muted)); /* softer than the swipe's */
			color: var(--bg);
		}
	}
	.row.swiping {
		transition: none;
	}
	/* No line between a row and a year's card after it */
	.swipe:has(+ :global(.summary)) .row {
		border-bottom: 0;
	}
	.row.now {
		background: color-mix(in srgb, var(--accent) 7%, var(--bg)); /* opaque: hides the reveal */
		border-radius: 14px;
	}
	.side,
	.mid {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		min-width: 0;
	}
	.side.mint {
		text-align: right;
	}
	.mid {
		text-align: center;
	}
	/* On the fields' line: as tall as they are, so the three line up */
	.bank {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.15rem;
		min-height: 1.6rem;
		font-size: 0.78rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.bank :global(svg) {
		flex: none;
		color: var(--muted);
	}
	/* The paid field and, on its inner side, this person's part of the bank's total */
	.payline {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}
	.side.mint .payline {
		flex-direction: row-reverse;
	}
	.payline .affix {
		flex: 1;
		min-width: 0;
	}
	.share {
		flex: none;
		font-size: 0.72rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.month {
		font-size: 0.82rem;
		font-weight: 600;
		line-height: 1;
		margin-bottom: 0.2rem;
		letter-spacing: -0.01em;
	}
	input {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
		font: inherit;
		font-size: 0.94rem;
		padding: 0.3rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: var(--surface);
		color: var(--text);
		text-align: inherit;
	}
	input:focus {
		outline: none;
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent);
	}
	input::placeholder {
		color: var(--muted);
		opacity: 0.8;
	}
	.mid input {
		background: transparent;
		border-color: color-mix(in srgb, var(--border) 50%, transparent);
		text-align: right;
		padding: 0.05rem 0.4rem;
		line-height: 1.25;
		border-radius: 8px;
		font-size: 0.75rem;
	}
	.mid input:focus {
		border-color: var(--accent);
	}
	.effective {
		font-size: 0.62rem;
		color: var(--muted);
		white-space: nowrap;
	}
	.rates {
		display: flex;
		gap: 0.2rem;
	}
	.rates .affix {
		flex: 1;
		min-width: 0;
	}
	/* The rate needs more room than the fee: 5.03 against 60 */
	.rates .affix:first-child {
		flex: 1.5;
	}
	.mid .rates input.suffixed {
		padding: 0.05rem 0.85rem 0.05rem 0.2rem;
		font-size: 0.7rem;
	}
	/* A rate or fee that differs from the month before */
	.rates .changed input {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent);
	}
	.rates .changed .suffix {
		color: var(--on-accent);
	}
	.rates .suffix {
		right: 0.3rem;
		font-size: 0.6rem;
	}
	/* A unit or name shown inside a field, not editable: "fee [ 50 ] kr", "[ 4.78 ] %" */
	.affix {
		position: relative;
		display: flex;
	}
	.prefix,
	.suffix {
		position: absolute;
		top: 50%;
		transform: translateY(-50%);
		font-size: 0.65rem;
		color: var(--muted);
		pointer-events: none;
	}
	.prefix {
		left: 0.45rem;
	}
	.suffix {
		right: 0.45rem;
	}
	/* The minimum checkbox, inside the paid field on the left. Centered with margins, not a
	   transform: the shared button press style changes transforms, which made the box jump down
	   under the pointer and lose the click. While pressed it grows in place instead. */
	.minimum {
		position: absolute;
		left: 0.5rem;
		top: 0;
		bottom: 0;
		margin: auto 0;
		display: grid;
		place-items: center;
		width: 1.05rem;
		height: 1.05rem;
		padding: 0;
		border: 1.5px solid var(--border);
		border-radius: 5px;
		background: transparent;
		color: #0b2a2e;
		transition: transform 0.15s ease-out;
	}
	.minimum:hover:not(:disabled) {
		border-color: var(--muted);
		background: transparent;
	}
	.minimum:active:not(:disabled) {
		transform: scale(1.35);
	}
	@media (prefers-reduced-motion: reduce) {
		.minimum {
			transition: none;
		}
	}
	.minimum[aria-checked='true'].cyan {
		border-color: var(--cyan);
		background: var(--cyan);
	}
	.minimum[aria-checked='true'].mint {
		border-color: var(--mint);
		background: var(--mint);
	}
	.minimum:disabled {
		opacity: 0.3;
	}
	/* The paid field: a little less tall than the others */
	input.checkable {
		padding-block: 0.22rem;
		padding-left: 2rem;
	}
	/* The LO fee: as small as the rate and fee fields in the middle */
	.lo {
		margin: 0.15rem 0.6rem 0;
	}
	.lo input {
		width: 100%;
		background: transparent;
		border-color: color-mix(in srgb, var(--border) 50%, transparent);
		text-align: right;
		padding: 0.05rem 1.25rem 0.05rem 1.6rem;
		line-height: 1.25;
		border-radius: 8px;
		font-size: 0.75rem;
	}
	.lo input:focus {
		border-color: var(--accent);
	}
	.lo .prefix {
		left: 0.45rem;
	}
	.mid input.prefixed {
		padding-left: 1.6rem;
	}
	/* The debt repaid in money: smaller than the payment field, like the middle ones */
	input.debt {
		padding: 0.1rem 0.5rem 0.1rem 2.2rem;
		font-size: 0.8rem;
		border-radius: 8px;
	}
	.side .prefix {
		left: 0.6rem;
	}
	.mid input.suffixed {
		padding-right: 1.25rem;
	}
	dl {
		display: grid;
		grid-template-columns: auto auto;
		justify-content: space-between;
		gap: 0 0.5rem;
		margin: 0;
		padding: 0 0.6rem;
		font-size: 0.78rem;
		line-height: 1.3;
	}
	dt {
		color: var(--muted);
		white-space: nowrap;
		text-align: left; /* also on mint's side, where the rest is right-aligned */
	}
	.short {
		display: none;
	}
	dd {
		margin: 0;
		color: var(--muted);
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	p {
		margin: 0;
		padding: 0 0.6rem;
		font-size: 0.82rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	.minus {
		color: var(--minus);
	}
	.plus {
		color: var(--plus);
	}
	.warn {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		color: var(--warn);
	}
	.side.mint .warn {
		justify-content: flex-end;
	}
	/* Phones: a narrower middle and smaller details keep each side on one line per value */
	@media (max-width: 480px) {
		.row {
			grid-template-columns: 1fr 5.5rem 1fr;
			gap: 0.4rem;
			padding-inline: 8px; /* the row reaches the edges, its content doesn't */
		}
		dl {
			gap: 0.1rem 0.25rem;
			padding: 0 0.3rem;
			font-size: 0.64rem;
		}
		.payline {
			gap: 0.15rem;
		}
		.share {
			font-size: 0.56rem;
		}
		input.checkable {
			padding-block: 0.18rem;
			padding-left: 1.55rem;
			padding-right: 0.35rem;
		}
		.minimum {
			left: 0.35rem;
			width: 0.95rem;
			height: 0.95rem;
		}
		.bank {
			gap: 0;
			font-size: 0.66rem;
		}
		/* "pri." and "int.": the whole words leave no room for the amount */
		.long {
			display: none;
		}
		.short {
			display: inline;
		}
		.side > p {
			padding-inline: 0.5rem;
		}
		input {
			font-size: 0.8rem;
			padding: 0.25rem 0.35rem;
		}
	}
</style>
