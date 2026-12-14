// Loan math for joia2. Two people own an apartment 50/50 and share one bank loan, paid on the 1st
// of every month. The data file holds kroner; everything here works in øre (whole numbers), so
// amounts round the way the bank's do.
//
// Each person has their own internal part of the loan: their half of the apartment minus their
// egenkapital. The bank's monthly payment stays fixed, rounded up to whole kroner; each person's is
// their exact part of it, to the øre, so the two always add up to the bank's. Interest for the actual
// days of the month only changes how much of it is principal, and the last payment settles what is left. The payment is worked out again when the rate or the mortgage's
// length changes, or after an extra payment. A month paid short (and not covered by the other) is
// overdue, as at the bank: it bears late-payment interest and is paid first the next month.
//
// The mortgage's length (`term` in a month's entry: months from the first payment, 360 until set)
// carries forward like the rate. An extra lowers the next payments; the end stays.

export const PEOPLE = ['cyan', 'mint'];
export const TERM = 360; // 30 years
export const TAX_DEDUCTION = 0.22; // rentefradrag: interest and fees lower the tax by 22 %
// Forsinkelsesrente, set by the state twice a year (12,25 % since 1 July 2026); the bank's terms:
// never less than the loan's own rate
export const LATE_RATE = 12.25;
const LIMIT = TERM + 1200; // stops a debt that is never repaid from producing rows forever

export const other = (person) => (person === 'cyan' ? 'mint' : 'cyan');
export const toOre = (kr) => Math.round(Number(kr) * 100);

// Kroner always with øre, Norwegian style: 1 000,00
const amountFormat = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatKr = (ore) => amountFormat.format(ore / 100);
// The same for an amount in kroner as the data file holds it; empty stays empty
export const formatAmount = (kr) => (kr === undefined || kr === null || kr === '' ? '' : amountFormat.format(Number(kr)));
// A percentage the same way: 43,87
export const formatPercent = (value) => amountFormat.format(value);

// part ÷ whole as a percentage, exactly, to many decimals ("43,966841042678251980577562..."):
// from whole numbers (amounts in øre), with no rounding on the way. Anything else: as precise as
// the number itself is.
export function exactPercent(part, whole, decimals = 30) {
	if (!Number.isInteger(part) || !Number.isInteger(whole) || !whole) return String(whole ? (part / whole) * 100 : part).replace('.', ',');
	const sign = part < 0 !== whole < 0 && part !== 0 ? '-' : '';
	const scaled = (BigInt(Math.abs(part)) * 100n * 10n ** BigInt(decimals)) / BigInt(Math.abs(whole));
	const digits = scaled.toString().padStart(decimals + 1, '0');
	const fraction = digits.slice(-decimals).replace(/0+$/, '').padEnd(2, '0'); // an exact end without its zeros
	return `${sign}${digits.slice(0, -decimals)},${fraction}`;
}

export function addMonths(month, n) {
	const [y, m] = month.split('-').map(Number);
	const date = new Date(Date.UTC(y, m - 1 + n, 1));
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function currentMonth(date = new Date()) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// The days in the month before: what a payment on the 1st settles interest for
function monthDays(month) {
	const [y, m] = month.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
}

// A payment on the 1st settles the interest for every day of the month before; the first one only
// from the day the loan was paid out ('YYYY-MM-DD')
function interestDays(month, from) {
	const [y, m] = month.split('-').map(Number);
	const days = from ? Math.round((Date.UTC(y, m - 1, 1) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) : 0;
	return days > 0 ? days : monthDays(month);
}

// Interest on an amount for some days, at a yearly rate in percent; like the bank's, a day is a
// 366th of the year in a leap year
const interestFor = (amount, rate, days, yearDays = 365) => Math.round((amount * rate * days) / (yearDays * 100));

// The days in the year the interest for a payment on the 1st built up in (the month before)
function yearDays(month) {
	const y = Number(addMonths(month, -1).slice(0, 4));
	return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
}

// The monthly payment (annuity) that repays a balance in some months, not rounded
function annuity(balance, rate, months) {
	const r = rate / 1200;
	return r === 0 ? balance / months : (balance * r) / (1 - (1 + r) ** -months);
}

// Each person's monthly payment for their part: the bank rounds the payment for the whole loan up to
// whole kroner, and each pays their exact part of that, to the øre (the second takes the rest).
// `kept`: one person's payment that stays as it is, when only the other's is worked out again.
function instalments(balance, rate, months, kept = {}) {
	const exact = { cyan: annuity(balance.cyan, rate, months), mint: annuity(balance.mint, rate, months) };
	const bank = Math.ceil((exact.cyan + exact.mint) / 100) * 100;
	for (const p of PEOPLE) if (kept[p] != null && balance[p]) return { [p]: kept[p], [other(p)]: Math.max(0, bank - kept[p]) };
	const cyan = bank ? Math.round((bank * exact.cyan) / (exact.cyan + exact.mint)) : 0;
	return { cyan, mint: bank - cyan };
}

// The bank's interest on the whole loan, split by part: together exactly what the bank charges
function interests(balance, rate, days, yearDays) {
	const bank = interestFor(balance.cyan + balance.mint, rate, days, yearDays);
	const cyan = balance.mint ? interestFor(balance.cyan, rate, days, yearDays) : bank;
	return { cyan, mint: bank - cyan };
}

const isEntered = (value) => value !== undefined && value !== null && value !== '';

// Works through every month from the first entry in data.payments until the loan, and any debt
// between the two, is repaid. Months without an entered payment count as paid at the minimum.
// Returns null until the apartment price and the first month are set. `today` ('YYYY-MM') is the
// month whose state the bar and the banner show; payments entered for later months count too.
export function compute(data, today = currentMonth()) {
	const payments = data?.payments ?? {};
	const months = Object.keys(payments).sort();
	const total = toOre(data?.total ?? 0);
	if (!months.length || !(total > 0)) return null;

	const half = { cyan: Math.floor(total / 2), mint: total - Math.floor(total / 2) };
	const own = { ...half }; // each person's 50 % of the apartment's cost
	let fresh = 0; // debt created last month: free of interest if repaid in money this month (3.4.2)
	const equity = { cyan: toOre(data.egenkapital?.cyan ?? 0), mint: toOre(data.egenkapital?.mint ?? 0) };
	const end = { cyan: TERM - 1, mint: TERM - 1 }; // index of each person's last scheduled month
	const payment = { cyan: null, mint: null }; // each person's fixed monthly payment; null: work it out
	let debt = 0; // between the two, with its interest: above 0, cyan owes mint; below 0, mint owes cyan
	let accrued = 0; // the part of the debt that is interest: it bears no interest itself
	// Adds to the debt (signed like it); an amount the other way is set off, interest first
	const addDebt = (amount) => {
		if (Math.sign(amount) !== Math.sign(debt)) accrued = Math.max(0, accrued - Math.abs(amount));
		debt += amount;
	};
	const interestPaid = {}; // per year: the interest and fees each person paid, for the tax return
	const yearEnd = {}; // per year: what each person owes on 31 December, for the tax return's wealth part
	let rate = 0;
	let fee = 0;
	let term = TERM;
	const firstPayment = { cyan: 0, mint: 0 }; // each one's instalment for the original 30 years, without the fee

	const balance = (p) => Math.max(0, own[p] - equity[p]);
	// Overdue from months paid short: its principal (still part of the balance), the interest and fees
	// not paid, and the late-payment interest on those two (none on itself)
	const overdue = { cyan: { principal: 0, unpaid: 0, late: 0 }, mint: { principal: 0, unpaid: 0, late: 0 } };
	const overdueTotal = (p) => overdue[p].principal + overdue[p].unpaid + overdue[p].late;
	// The part on schedule: the balance without its overdue principal
	const scheduled = (p) => balance(p) - overdue[p].principal;

	// Each cost's payments and transfers count from their month on (earlier ones from the first month)
	const costs = (data.costs ?? [])
		.flatMap((c) => (c.entries ?? []).map((e) => ({ ...e, kind: c.kind, month: e.date.slice(0, 7) })))
		.sort((a, b) => (a.month < b.month ? -1 : 1));
	let costsApplied = 0;
	const covered = { cyan: 0, mint: 0 }; // in total: above 0, paid for the other; below 0, paid by the other
	const costsPaid = { cyan: { maintenance: 0, improvement: 0, object: 0 }, mint: { maintenance: 0, improvement: 0, object: 0 } };
	function applyCosts(month) {
		for (; costsApplied < costs.length && !(costs[costsApplied].month > month); costsApplied++) {
			const e = costs[costsApplied];
			if (e.who) costsPaid[e.who][e.kind] += toOre(e.amount);
			else (costsPaid[e.from][e.kind] += toOre(e.amount)), (costsPaid[e.to][e.kind] -= toOre(e.amount));
		}
	}
	const lastEntered = months.filter((m) => PEOPLE.some((p) => isEntered(payments[m][p]))).pop();
	const until = lastEntered > today ? lastEntered : today;
	const snapshot = () => ({
		own: { ...own },
		equity: { ...equity },
		balance: { cyan: balance('cyan'), mint: balance('mint') },
		// interest, fees and late-payment interest overdue (its principal is in the balance)
		overdue: { cyan: overdue.cyan.unpaid + overdue.cyan.late, mint: overdue.mint.unpaid + overdue.mint.late },
		costs: { cyan: { ...costsPaid.cyan }, mint: { ...costsPaid.mint } },
		covered: { ...covered },
		debt
	});

	function loanMonth(k, month, entry, days) {
		const active = PEOPLE.filter((p) => scheduled(p) > 0);
		const people = {};
		const left = { cyan: scheduled('cyan'), mint: scheduled('mint') };
		const monthInterest = interests(left, rate, days, yearDays(month));
		const whole = k === 0 ? interests(left, rate, monthDays(month), yearDays(month)) : monthInterest;
		// Both payments are worked out together, so they add up to the bank's
		// One off schedule: only that one's changes, and the two still add up to the bank's.
		if (active.some((p) => payment[p] === null)) Object.assign(payment, instalments(left, rate, Math.max(1, end.cyan - k + 1), payment));
		if (k === 0) Object.assign(firstPayment, instalments(left, rate, TERM)); // as first set: 30 years

		// The last payment settles whatever is left, so the part ends at exactly 0
		// A first month shorter than a whole one: the bank charges interest for the days only, and
		// takes the principal as if the month were whole, so the first payment is smaller
		const dues = {};
		for (const p of PEOPLE) {
			const b = left[p];
			const fewer = whole[p] - monthInterest[p];
			const last = end[p] - k + 1 <= 1;
			dues[p] = !b ? 0 : last ? b + monthInterest[p] : Math.min(payment[p] - Math.max(0, fewer), b + monthInterest[p]);
		}
		// The bank asks for whole kroner: the amount rounded down, the last one up. It still counts
		// interest and principal to the øre, so the rounding is only in what is asked (and paid), and
		// goes to the first one still paying.
		const settles = active.some((p) => dues[p] === left[p] + monthInterest[p]);
		const exact = dues.cyan + dues.mint;
		const rounding = { cyan: 0, mint: 0 };
		if (active.length) rounding[active[0]] = (settles ? Math.ceil : Math.floor)(exact / 100) * 100 - exact;

		for (const p of PEOPLE) {
			const b = left[p];
			const i = active.indexOf(p);
			const feeShare = i < 0 ? 0 : i === 0 ? Math.ceil(fee / active.length) : Math.floor(fee / active.length);
			const interest = monthInterest[p];
			const monthsLeft = Math.max(1, end[p] - k + 1);
			// What is overdue bears late-payment interest for the month
			const o = overdue[p];
			const late = interestFor(o.principal + o.unpaid, Math.max(LATE_RATE, rate), days, yearDays(month));
			o.late += late;
			const due = dues[p];
			const min = due + feeShare + rounding[p];
			const overdueIn = overdueTotal(p);
			const owed = min + overdueIn; // this month's minimum and what is overdue
			const typed = isEntered(entry[p]);
			const paid = typed ? toOre(entry[p]) : owed;
			people[p] = {
				balance: balance(p), // the part at the start of the month (with any overdue principal)
				scheduled: b, // the same without it
				monthsLeft,
				min,
				owed,
				overdueIn, // overdue from earlier months, with this month's late-payment interest
				late,
				paid,
				typed,
				due, // the bank's part of the minimum, without the fee
				feeDue: feeShare,
				interestDue: interest,
				principalDue: due - interest,
				rounding: rounding[p], // in the minimum: what the bank asks beyond the exact amount (below 0: less)
				short: Math.max(0, owed - paid),
				extra: Math.max(0, paid - owed),
				covered: 0, // below 0: covered by the other; above 0: covered for the other
				principal: 0,
				interest: 0,
				overduePaid: 0, // overdue interest, fees and late-payment interest paid
				overdue: 0, // overdue after this month
				surplus: 0 // paid beyond everything this person owed: not applied anywhere
			};
		}

		// What one is short, the other's extra covers first
		for (const p of PEOPLE) {
			const s = people[p];
			const o = people[other(p)];
			const covered = Math.min(s.short, o.extra);
			if (!covered) continue;
			o.extra -= covered;
			s.covered = -covered;
			o.covered = covered;
		}

		let created = 0; // debt created this month, signed like `debt`
		for (const p of PEOPLE) {
			const s = people[p];
			const o = overdue[p];
			// A covered amount counts as paid by the one it was paid for (3.4.1): what is overdue first,
			// then the month's fee, interest and principal, then any extra
			let rest = s.paid - s.covered - s.rounding;
			const take = (amount) => {
				const x = Math.min(rest, amount);
				rest -= x;
				return x;
			};
			const latePaid = take(o.late);
			const unpaidPaid = take(o.unpaid);
			const overduePrincipal = take(o.principal);
			o.late -= latePaid;
			o.unpaid -= unpaidPaid;
			o.principal -= overduePrincipal;
			s.overduePaid = latePaid + unpaidPaid;
			s.feePaid = take(s.feeDue);
			s.interest = take(s.interestDue);
			const principal = take(s.principalDue);
			const extra = take(s.scheduled - s.principalDue);
			s.surplus = rest;
			s.principal = overduePrincipal + principal + extra;
			equity[p] += s.principal;
			// Not paid now: overdue, paid first next month
			o.unpaid += s.feeDue - s.feePaid + (s.interestDue - s.interest);
			o.principal += s.principalDue - principal;
			s.overdue = overdueTotal(p);

			// ...and becomes their personal debt to the one who paid it
			if (s.covered < 0) {
				covered[p] += s.covered;
				covered[other(p)] -= s.covered;
				created += (p === 'cyan' ? 1 : -1) * -s.covered;
			}

			// An extra: the payment is worked out again, same end
			if (extra > 0 && scheduled(p) > 0) payment[p] = null;
		}

		// Interest counts in the year it built up (påløpt), as the tax return wants, paid on time or
		// not: a payment on 1 January is December's, so it belongs to the year before. Fees and
		// late-payment interest are deductible as well.
		const year = addMonths(month, -1).slice(0, 4);
		const paid = (interestPaid[year] ??= { cyan: 0, mint: 0, estimate: false });
		for (const p of PEOPLE) {
			paid[p] += people[p].interestDue + people[p].feeDue + people[p].late;
			// Not entered yet, so counted at the minimum: the year's numbers are an estimate
			if (!people[p].typed && people[p].owed > 0) paid.estimate = true;
		}

		addDebt(created);
		fresh = created;
		return { people };
	}

	function debtMonth(entry) {
		const debtor = debt > 0 ? 'cyan' : 'mint';
		const typed = isEntered(entry[debtor]);
		const paid = typed ? toOre(entry[debtor]) : 0;
		const repaid = Math.min(paid, Math.abs(debt));
		addDebt(-Math.sign(debt) * repaid);
		return { debtor, paid: typed ? paid : null, surplus: paid - repaid };
	}

	const rows = [];
	let state = snapshot();
	for (let k = 0, month = months[0]; k < LIMIT; k++, month = addMonths(month, 1)) {
		const entry = payments[month] ?? {};
		applyCosts(month);
		// Whether the rate or the fee differs from the month before (not in the first month)
		const rateChanged = k > 0 && isEntered(entry.interest) && Number(entry.interest) !== rate;
		const feeChanged = k > 0 && isEntered(entry.fee) && toOre(entry.fee) !== fee;
		if (isEntered(entry.interest) && Number(entry.interest) !== rate) {
			rate = Number(entry.interest);
			payment.cyan = payment.mint = null; // a new rate means new payments, same end
		}
		if (isEntered(entry.fee)) fee = toOre(entry.fee);
		if (isEntered(entry.term) && Number(entry.term) !== term) {
			term = Number(entry.term);
			end.cyan = end.mint = term - 1; // past the end already: the rest is due now
			payment.cyan = payment.mint = null;
		}
		const days = interestDays(month, k === 0 && data.takeover);
		const loan = balance('cyan') + balance('mint') + overdueTotal('cyan') + overdueTotal('mint') > 0;
		if (!loan && (debt === 0 || month > until)) break;

		// The debt between the two bears interest at the mortgage's rate, on the amounts covered only
		// (3.4.3). Last month's new debt is free of it when repaid in full in money now, within 40 days
		// of being paid (3.4.2).
		const owing = debt > 0 ? 'cyan' : debt < 0 ? 'mint' : null;
		const cash = (p) => (isEntered(entry.debt?.[p]) ? toOre(entry.debt[p]) : 0);
		const recent = Math.sign(fresh) === Math.sign(debt) ? Math.min(Math.abs(fresh), Math.abs(debt)) : 0;
		const free = owing && cash(owing) >= recent ? recent : 0;
		const debtInterest = interestFor(Math.abs(debt) - accrued - free, rate, days, yearDays(month));
		debt += Math.sign(debt) * debtInterest;
		accrued += debtInterest;
		fresh = 0;

		// Money repays last month's new debt first when that frees it of interest, then interest
		const debtRepaid = owing ? Math.min(cash(owing), Math.abs(debt)) : 0;
		debt -= Math.sign(debt) * debtRepaid;
		accrued = Math.max(0, accrued - Math.max(0, debtRepaid - free));
		// What each typed beyond the debt they owed (all of it, for the one who owed nothing)
		const debtSurplus = { cyan: cash('cyan'), mint: cash('mint') };
		if (owing) debtSurplus[owing] -= debtRepaid;

		const row = {
			month,
			rate,
			rateChanged,
			feeChanged,
			fee,
			days,
			yearDays: yearDays(month),
			loan,
			debtInterest,
			owing, // who owes the other at the start of the month, if anyone
			debtRepaid, // repaid in money this month
			debtSurplus, // per person, typed beyond the debt they owed: not applied anywhere
			...(loan ? loanMonth(k, month, entry, days) : debtMonth(entry))
		};
		row.debt = debt;
		if (loan) {
			// LO (3.9): the fee cyan entered, less 22 %, times mint's part of the principal left
			const left = { cyan: balance('cyan'), mint: balance('mint') };
			const sum = left.cyan + left.mint;
			const share = sum ? left.mint / sum : 0;
			const fee = toOre(entry.lo ?? 0);
			row.lo = { fee, share, part: left.mint, whole: sum, owed: Math.round(fee * (1 - TAX_DEDUCTION) * share) };
		}
		rows.push(row);
		// After the December payment the balances stand until 1 January: they are the debt on 31 December
		if (month.endsWith('-12')) {
			// (with what is overdue: owed to the bank as well)
			yearEnd[month.slice(0, 4)] = { loan: { cyan: balance('cyan') + overdue.cyan.unpaid + overdue.cyan.late, mint: balance('mint') + overdue.mint.unpaid + overdue.mint.late }, debt };
		}
		if (month <= until) state = snapshot();
	}

	// Costs dated after the last row still count once their month has come
	if (costsApplied < costs.length) {
		applyCosts(until);
		state = snapshot();
	}

	// The loan's set-up costs (etablering, depot), paid out of it on the take-over day: inside the total
	// price, so half each, and deductible like interest that year
	const setup = toOre(data.setupCosts ?? 0);
	if (setup && data.takeover) {
		const paid = (interestPaid[data.takeover.slice(0, 4)] ??= { cyan: 0, mint: 0, estimate: false });
		paid.cyan += Math.ceil(setup / 2);
		paid.mint += Math.floor(setup / 2);
	}

	return { half, rows, state, interestPaid, yearEnd, firstPayment };
}

// How many months one person still pays from `today`, at the instalment they started with
// (result.firstPayment) plus whatever they pay above that month's minimum (less, below it): a ticked
// month counts as the first instalment, an extra shortens the time. From their part at the start of
// this month, with each month's real interest days, as in the rows (a twelfth of the yearly rate past
// them); the first month, often shorter, takes less, as the bank's does. The other's payments never
// change it. null: never repaid.
export function monthsLeft(data, result, today, p) {
	const rows = new Map(result.rows.filter((r) => r.loan && r.month >= today).map((r) => [r.month, r]));
	const first = rows.values().next().value;
	if (!first) return 0;
	const start = result.rows[0].month; // the loan's first payment
	let left = first.people[p].scheduled; // what is overdue is paid on its own, not over the years
	let rate = first.rate;
	let n = 0;
	for (let month = first.month; left > 0; month = addMonths(month, 1), n++) {
		if (n >= LIMIT) return null;
		const row = rows.get(month);
		if (row) rate = row.rate;
		const interest = row ? interestFor(left, rate, row.days, row.yearDays) : Math.round((left * rate) / 1200);
		const fewer = month === start ? interestFor(left, rate, monthDays(month), yearDays(month)) - interest : 0;
		// The minimum with half the fee: what it would be whatever the other has paid off
		const half = row && (p === 'cyan' ? Math.ceil(row.fee / 2) : Math.floor(row.fee / 2));
		// Only an extra shortens it: a short month is overdue, not more time, and an amount the other
		// covered counts as paid by this one (3.4.1)
		const s = row?.people[p];
		const beyond = s?.typed ? Math.max(0, s.paid - s.covered - (s.owed - s.feeDue + half)) : 0;
		const paid = result.firstPayment[p] - Math.max(0, fewer) + beyond;
		if (!beyond && paid <= interest) return null; // the instalment doesn't even cover the interest
		left += interest - paid;
	}
	return n;
}

// What each person gets if the apartment is sold or bought out (samboerkontrakt 4.2, 7.8 and 7.9),
// from compute()'s state, all in øre. Each gets half of the price less the costs of sale, less their
// own loan left (their Settlement Amount); the debt between the two is then set off against it.
export function saleSplit(state, price, costs) {
	const owes = (p) => state.balance[p] + (state.overdue?.[p] ?? 0); // with what is overdue at the bank
	const loanLeft = owes('cyan') + owes('mint');
	const net = price - costs - loanLeft;
	const half = { cyan: Math.floor((price - costs) / 2) };
	half.mint = price - costs - half.cyan;
	const proceeds = { cyan: half.cyan - owes('cyan'), mint: half.mint - owes('mint') };
	// Above 0, cyan owes mint
	const settled = { cyan: -state.debt, mint: state.debt };
	const gets = { cyan: proceeds.cyan + settled.cyan, mint: proceeds.mint + settled.mint };
	return { loanLeft, net, half, proceeds, settled, gets };
}

// The effective rate (effektiv rente) from a month on: the yearly rate at which what is still owed
// then equals every payment asked from that month on (fees included, at the rates entered, as the
// bank's own figure takes announced changes into account), counted by days. From the first month,
// the loan's set-up costs too. In percent, or null.
export function effectiveRate(result, data, month) {
	const rows = result.rows.filter((r) => r.loan);
	const k = rows.findIndex((r) => r.month === month);
	if (k < 0) return null;
	const day = (m) => Date.parse(`${m}-01`);
	const start = k === 0 ? Date.parse(data.takeover ?? `${addMonths(rows[0].month, -1)}-01`) : day(rows[k - 1].month);
	const owed = rows[k].people.cyan.balance + rows[k].people.mint.balance - (k === 0 ? toOre(data.setupCosts ?? 0) : 0);
	const flows = rows.slice(k).map((r) => [(day(r.month) - start) / 864e5 / 365, r.people.cyan.min + r.people.mint.min]);
	const worth = (i) => flows.reduce((sum, [t, amount]) => sum + amount * (1 + i) ** -t, 0) - owed;
	let low = 0;
	let high = 1;
	for (let n = 0; n < 60; n++) {
		const mid = (low + high) / 2;
		if (worth(mid) > 0) low = mid;
		else high = mid;
	}
	return low * 100;
}

// A month's instalment per person (samboerkontrakt 3.2), with the rate, fee or parts changed: what
// the calculator shows. Unchanged values give the row's own numbers. Amounts in øre.
export function instalmentFor(row, { balance, rate, fee }) {
	const active = PEOPLE.filter((p) => balance[p] > 0);
	const people = {};
	const same = PEOPLE.every((p) => balance[p] === row.people[p].balance) && rate === row.rate;
	const payment = instalments(balance, rate, row.people.cyan.monthsLeft);
	const monthInterest = interests(balance, rate, row.days, row.yearDays);
	for (const p of PEOPLE) {
		const s = row.people[p];
		const b = balance[p];
		const i = active.indexOf(p);
		const feeShare = i < 0 ? 0 : i === 0 ? Math.ceil(fee / active.length) : Math.floor(fee / active.length);
		const interest = same ? s.interestDue : monthInterest[p];
		const due = same ? s.due : !b ? 0 : s.monthsLeft === 1 ? b + interest : Math.min(payment[p], b + interest);
		const rounding = same ? s.rounding : 0; // the bank asks for whole kroner (row's own month only)
		people[p] = { interest, principal: due - interest, fee: feeShare, rounding, total: due + feeShare + rounding };
	}
	return { people, total: people.cyan.total + people.mint.total };
}

// Each person's share of the bank interest paid in a year, in percent: what to enter in the
// skattemelding when splitting the joint loan's interest (rentefradrag). The year shown is the last
// finished one with payments, which is the one filed in spring; before that, the current year.
export function taxShares(result, today = currentMonth()) {
	const thisYear = Number(today.slice(0, 4));
	const years = Object.keys(result.interestPaid).map(Number);
	const year = years.includes(thisYear - 1) ? thisYear - 1 : years.includes(thisYear) ? thisYear : null;
	if (year === null) return null;
	const paid = result.interestPaid[year];
	const sum = paid.cyan + paid.mint;
	if (!sum) return null;
	return { year, estimate: paid.estimate, cyan: (paid.cyan / sum) * 100, mint: (paid.mint / sum) * 100 };
}

// A cost's total and what each has paid of it in the end (øre): their payments to the store or
// provider ({ who }), plus what they gave the other, less what they got ({ from, to })
export function costSplit(entries) {
	const split = { total: 0, cyan: 0, mint: 0 };
	for (const e of entries) {
		const ore = toOre(e.amount);
		if (e.who) (split.total += ore), (split[e.who] += ore);
		else (split[e.from] += ore), (split[e.to] -= ore);
	}
	return split;
}

// Changes one value in the data file. Empty values are removed, so the file only holds what was
// typed; `interest`, `fee` and `term` carry forward to the following months.
export function setValue(data, month, key, value, person) {
	const payments = (data.payments ??= {});
	const entry = { ...payments[month] };
	if (key === 'debt') {
		// Kept per person: the debt repaid in money
		const values = { ...entry.debt };
		if (value !== null) values[person] = value;
		else delete values[person];
		if (Object.keys(values).length) entry[key] = values;
		else delete entry[key];
	} else if (value === null) {
		delete entry[key];
	} else {
		entry[key] = value;
	}
	const first = Object.keys(payments).sort()[0];
	if (Object.keys(entry).length || month === first) payments[month] = entry;
	else delete payments[month];
}

// "12 345,50", "12.345,50" or "12345.5" → 12345.5; an empty field → null; anything else → undefined
export function parseAmount(text) {
	let clean = String(text).replace(/[\s\u00a0\u202f]/g, '');
	if (clean.includes(',')) clean = clean.replace(/\./g, '').replace(',', '.'); // comma decimals, dots group
	if (clean === '') return null;
	const value = Number(clean);
	return Number.isFinite(value) && value >= 0 ? value : undefined;
}
