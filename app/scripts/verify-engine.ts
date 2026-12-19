/**
 * Engine smoke check — run with:
 *   node --experimental-strip-types scripts/verify-engine.ts
 *
 * Asserts the properties the product promises: every must-do lands on the plan,
 * days respect the trip window, opening hours are honoured, pace caps hold, and
 * the scanner always resolves at least one candidate.
 */
import assert from 'node:assert/strict';

import { planTrip, scanImport, buildIcs, planAsText } from '../src/engine/engine.ts';
import {
  potShortfalls,
  settleUp,
  splitEqual,
  summarizeLedger,
  withdrawable,
  isValidAmount,
} from '../src/engine/ledger.ts';
import type { FundEntry, LedgerExpense } from '../src/engine/ledger.ts';
import { tripSpots, trip } from '../src/engine/seed.ts';
import {
  applyDecide,
  budgetCheck,
  dayMs,
  datesAwaiting,
  emptyDecide,
  rangeLabel,
  rankDates,
  sanitizeDecide,
  voteByState,
  DECIDE_LIMITS,
} from '../src/engine/decide.ts';
import type { DecideAction, TripDecide } from '../src/engine/decide.ts';
import type { Pace, PlanVisit } from '../src/types.ts';

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

let checks = 0;
const ok = (label: string, fn: () => void) => {
  fn();
  checks++;
  console.log('  ✓ ' + label);
};

console.log('\nplanTrip');
for (const pace of ['relaxed', 'balanced', 'packed'] as Pace[]) {
  const plan = planTrip(tripSpots, {
    days: 4,
    pace,
    startHour: trip.startHour,
    endHour: trip.endHour,
  });
  const visits = plan.days.flatMap((d) => d.items.filter((i): i is PlanVisit => i.type === 'visit'));

  ok(`${pace}: every must-do is placed`, () => {
    const musts = tripSpots.filter((s) => s.tier === 'must').map((s) => s.name);
    const placed = new Set(visits.map((v) => v.name));
    const missing = musts.filter((m) => !placed.has(m));
    assert.deepEqual(missing, [], 'unplaced must-dos: ' + missing.join(', '));
  });

  ok(`${pace}: no spot is scheduled twice`, () => {
    const names = visits.map((v) => v.name);
    assert.equal(new Set(names).size, names.length);
  });

  ok(`${pace}: every visit sits inside the ${trip.startHour}:00–${trip.endHour}:00 window`, () => {
    for (const v of visits) {
      assert.ok(toMin(v.start) >= trip.startHour * 60, `${v.name} starts at ${v.start}`);
      assert.ok(toMin(v.end) <= trip.endHour * 60, `${v.name} ends at ${v.end}`);
    }
  });

  ok(`${pace}: nothing is scheduled before it opens`, () => {
    for (const v of visits) {
      const src = tripSpots.find((s) => s.name === v.name);
      if (src?.open != null) {
        assert.ok(toMin(v.start) >= src.open * 60, `${v.name} starts ${v.start}, opens ${src.open}:00`);
      }
    }
  });

  ok(`${pace}: each day's times run strictly forward`, () => {
    for (const d of plan.days) {
      let cursor = -1;
      for (const it of d.items) {
        if (it.type !== 'visit') continue;
        assert.ok(toMin(it.start) >= cursor, `day ${d.day}: ${it.name} starts before the previous item ends`);
        assert.ok(toMin(it.end) >= toMin(it.start), `day ${d.day}: ${it.name} ends before it starts`);
        cursor = toMin(it.end);
      }
    }
  });

  ok(`${pace}: day cost sums match the visits on that day`, () => {
    for (const d of plan.days) {
      const sum = d.items.filter((i): i is PlanVisit => i.type === 'visit').reduce((a, v) => a + v.cost, 0);
      assert.equal(d.cost, sum, `day ${d.day} cost ${d.cost} != ${sum}`);
    }
    assert.equal(
      plan.totalCost,
      plan.days.reduce((a, d) => a + d.cost, 0)
    );
  });

  ok(`${pace}: hotels are excluded and day count is honoured`, () => {
    assert.equal(plan.days.length, 4);
    assert.equal(visits.filter((v) => v.category === 'hotel').length, 0);
  });
}

ok('a single day still produces a plan', () => {
  const plan = planTrip(tripSpots, { days: 1, pace: 'packed', startHour: 9, endHour: 21 });
  assert.equal(plan.days.length, 1);
  assert.ok(plan.days[0].items.length > 0);
});

ok('an empty shortlist produces empty days, not a crash', () => {
  const plan = planTrip([], { days: 3, pace: 'balanced', startHour: 9, endHour: 21 });
  assert.equal(plan.days.length, 3);
  assert.equal(plan.totalCost, 0);
  assert.deepEqual(plan.unplaced, []);
});

console.log('\nscanImport — never dead-ends');
const SCAN_CTX = { city: 'Tokyo', lat: 35.6762, lng: 139.7503 };
const inputs: [string, string][] = [
  ['exact gazetteer hit', 'you HAVE to try Afuri Ramen Ebisu it is unreal'],
  ['multiple exact hits', 'Afuri Ramen Ebisu then Nezu Museum then Tokyo Tower'],
  ['proper-noun mining', 'omg Blue Bottle Kiyosumi is the best coffee bar in the city'],
  ['url slug mining', 'https://example.com/guides/hidden-izakaya-alley'],
  ['bare tiktok url', 'https://www.tiktok.com/@someone/video/123456789'],
  ['emoji only', '🍜🍣🗼'],
  ['whitespace-ish', '...'],
  ['very long caption', 'day 3 '.repeat(200)],
];
for (const [label, text] of inputs) {
  ok(`${label}: resolves ≥1 candidate with a confidence score`, () => {
    const res = scanImport(text, SCAN_CTX);
    assert.ok(res.candidates.length >= 1, 'no candidates for: ' + label);
    assert.ok(res.candidates.length <= 4, 'more than 4 candidates');
    for (const c of res.candidates) {
      assert.ok(c.confidence > 0 && c.confidence <= 100, 'bad confidence ' + c.confidence);
      assert.ok(Number.isFinite(c.lat) && Number.isFinite(c.lng), 'bad coords for ' + c.name);
      assert.ok(c.name.length > 0);
    }
  });
}

ok('source detection reads the platform off the url', () => {
  assert.equal(scanImport('https://tiktok.com/x', SCAN_CTX).source, 'tiktok');
  assert.equal(scanImport('https://instagram.com/x', SCAN_CTX).source, 'instagram');
  assert.equal(scanImport('https://youtu.be/x', SCAN_CTX).source, 'youtube');
  assert.equal(scanImport('https://streeteasy.com/x', SCAN_CTX).source, 'listing');
  assert.equal(scanImport('https://resy.com/x', SCAN_CTX).source, 'dining');
  assert.equal(scanImport('https://example.com/x', SCAN_CTX).source, 'web');
  assert.equal(scanImport('just a note', SCAN_CTX).source, 'note');
});

ok('an exact hit scores 97 and keeps the real coordinates', () => {
  const res = scanImport('Nezu Museum', SCAN_CTX);
  const hit = res.candidates.find((c) => c.name === 'Nezu Museum');
  assert.ok(hit);
  assert.equal(hit.confidence, 97);
  assert.equal(hit.matched, 'exact');
  assert.equal(hit.lat, 35.6622);
});

console.log('\nexports');
const plan = planTrip(tripSpots, { days: 4, pace: 'balanced', startHour: 9, endHour: 21 });

ok('.ics is well-formed and event counts match the plan', () => {
  const ics = buildIcs(plan, trip);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  const begins = (ics.match(/BEGIN:VEVENT/g) || []).length;
  const ends = (ics.match(/END:VEVENT/g) || []).length;
  const visits = plan.days.flatMap((d) => d.items.filter((i) => i.type === 'visit')).length;
  assert.equal(begins, visits);
  assert.equal(ends, visits);
  assert.ok(/DTSTART:\d{8}T\d{6}/.test(ics), 'DTSTART is not a valid timestamp');
});

ok('.ics dates advance one day per plan day', () => {
  const ics = buildIcs(plan, trip);
  const days = [...new Set((ics.match(/DTSTART:(\d{8})/g) || []).map((s) => s.slice(8)))];
  assert.deepEqual(days, ['20260901', '20260902', '20260903', '20260904'].slice(0, days.length));
});

ok('text export lists every day', () => {
  const txt = planAsText(plan, trip);
  assert.ok(txt.startsWith('Tokyo Adventure'));
  for (const d of plan.days) assert.ok(txt.includes('Day ' + d.day), 'missing day ' + d.day);
});

console.log('\nledger — pot + envelopes + splitting');
{
  const ids = [1, 2, 3];
  const fund: FundEntry[] = [
    { id: 1, memberId: 1, kind: 'contribution', amount: 200, at: '' },
    { id: 2, memberId: 2, kind: 'contribution', amount: 150, at: '' },
  ];
  const legacy: LedgerExpense[] = [{ id: 1, amount: 100 }]; // no payer/split → owner, everyone

  ok('splitEqual always adds up to the cent', () => {
    for (const [amt, n] of [[100, 3], [0.01, 2], [10, 7], [1234.56, 5]] as const) {
      const shares = splitEqual(amt, n);
      assert.equal(shares.length, n);
      assert.equal(Math.round(shares.reduce((a, b) => a + b, 0) * 100), Math.round(amt * 100));
      assert.ok(Math.max(...shares) - Math.min(...shares) <= 0.01 + 1e-9);
    }
    assert.deepEqual(splitEqual(100, 3), [33.34, 33.33, 33.33]);
    assert.deepEqual(splitEqual(5, 0), []);
  });

  ok('isValidAmount rejects junk, negatives, >2 decimals and huge values', () => {
    for (const bad of [0, -1, NaN, Infinity, '5', 1.005, 1e9, null]) assert.equal(isValidAmount(bad), false, String(bad));
    for (const good of [0.01, 5, 26.67, 999999.99]) assert.equal(isValidAmount(good), true, String(good));
  });

  ok('envelopes track each member’s own money and sum to the pot', () => {
    const l = summarizeLedger(ids, legacy, fund, 1);
    assert.equal(l.pot, 350);
    assert.deepEqual(l.envelopes, { 1: 200, 2: 150, 3: 0 });
    assert.equal(Object.values(l.envelopes).reduce((a, b) => a + b, 0), l.pot);
  });

  ok('withdrawable is capped at what you put in — never others’ money', () => {
    assert.equal(withdrawable(1, ids, legacy, fund, 1), 200);
    assert.equal(withdrawable(3, ids, legacy, fund, 1), 0);
    const after = [...fund, { id: 3, memberId: 1, kind: 'withdrawal' as const, amount: 200, at: '' }];
    assert.equal(withdrawable(1, ids, legacy, after, 1), 0);
    assert.equal(withdrawable(2, ids, legacy, after, 1), 150);
  });

  ok('pot refuses to pay a bill any participant cannot cover', () => {
    const dinner: LedgerExpense = { id: 9, amount: 300, paidBy: 'pot' };
    assert.deepEqual(potShortfalls(dinner, ids, legacy, fund, 1), [{ memberId: 3, short: 100 }]);
    const twoWay: LedgerExpense = { id: 9, amount: 300, paidBy: 'pot', splitWith: [1, 2] };
    assert.deepEqual(potShortfalls(twoWay, ids, legacy, fund, 1), []);
    const tooBig: LedgerExpense = { id: 9, amount: 500, paidBy: 'pot', splitWith: [1, 2] };
    assert.deepEqual(potShortfalls(tooBig, ids, legacy, fund, 1), [{ memberId: 1, short: 50 }, { memberId: 2, short: 100 }]);
  });

  ok('a pot-paid bill charges each participant’s envelope and creates no IOUs', () => {
    const l = summarizeLedger(ids, [{ id: 9, amount: 300, paidBy: 'pot', splitWith: [1, 2] }], fund, 1);
    assert.deepEqual(l.envelopes, { 1: 50, 2: 0, 3: 0 });
    assert.equal(l.pot, 50);
    assert.deepEqual(l.balances, { 1: 0, 2: 0, 3: 0 });
    assert.deepEqual(l.transfers, []);
  });

  ok('legacy rows default to the owner paying, split with everyone', () => {
    const l = summarizeLedger(ids, legacy, [], 1);
    assert.deepEqual(l.balances, { 1: 66.66, 2: -33.33, 3: -33.33 });
  });

  ok('balances net to zero and settle-up clears them in ≤ n−1 transfers', () => {
    const exps: LedgerExpense[] = [
      { id: 1, amount: 90, paidBy: 1 },
      { id: 2, amount: 45.5, paidBy: 2, splitWith: [2, 3] },
      { id: 3, amount: 12.34, paidBy: 3, splitWith: [1] },
    ];
    const l = summarizeLedger(ids, exps, [], 1);
    const net = Object.values(l.balances).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(net) < 1e-9, 'balances must net to zero');
    assert.ok(l.transfers.length <= ids.length - 1);
    const bal = { ...l.balances };
    for (const t of l.transfers) {
      bal[String(t.from)] = Math.round((bal[String(t.from)] + t.amount) * 100) / 100;
      bal[String(t.to)] = Math.round((bal[String(t.to)] - t.amount) * 100) / 100;
    }
    for (const v of Object.values(bal)) assert.equal(v, 0);
  });

  ok('recording a settlement as a transfer expense nets both sides', () => {
    const base: LedgerExpense[] = [{ id: 1, amount: 90, paidBy: 1 }];
    const [t] = summarizeLedger(ids, base, [], 1).transfers;
    const settled = [...base, { id: 2, amount: t.amount, paidBy: t.from, splitWith: [t.to] }];
    const l = summarizeLedger(ids, settled, [], 1);
    assert.equal(l.balances[String(t.from)], 0);
    assert.equal(l.transfers.length, 1);
  });

  ok('a voided expense counts for nothing — envelopes and balances recover', () => {
    const potBill: LedgerExpense = { id: 9, amount: 300, paidBy: 'pot', splitWith: [1, 2] };
    assert.equal(summarizeLedger(ids, [potBill], fund, 1).pot, 50);
    assert.equal(summarizeLedger(ids, [{ ...potBill, voidedAt: '2026-09-14T00:00:00Z' }], fund, 1).pot, 350);
    const iou: LedgerExpense = { id: 10, amount: 90, paidBy: 1 };
    assert.equal(summarizeLedger(ids, [{ ...iou, voidedAt: 'x' }], [], 1).transfers.length, 0);
  });

  ok('unknown members and empty books are harmless', () => {
    const l = summarizeLedger(ids, [{ id: 1, amount: 50, paidBy: 99, splitWith: [98] }], [{ id: 1, memberId: 42, kind: 'contribution', amount: 5, at: '' }], 1);
    assert.equal(l.pot, 0);
    assert.deepEqual(l.transfers, []);
    assert.deepEqual(settleUp({}), []);
    assert.deepEqual(summarizeLedger([], [], [], 1).envelopes, {});
  });
}

console.log('\ndecide — dates, per-person budget, vote by');
{
  const NOW = new Date('2026-12-17T15:00:00Z');
  let n = 0;
  const run = (st: TripDecide, a: DecideAction, actor: string | number) => applyDecide(st, a, actor, { newId: 'd' + ++n, now: NOW });
  const must = (r: ReturnType<typeof applyDecide>) => {
    if ('error' in r) throw new Error('unexpected ' + r.error);
    return r.decide;
  };

  ok('proposing dates adds an option the proposer can make; dupes and limits refused', () => {
    const a = must(run(emptyDecide(), { type: 'propose_dates', start: '2027-03-01', end: '2027-03-05' }, 1));
    assert.equal(a.dates.length, 1);
    assert.deepEqual(a.dateVotes[a.dates[0].id], ['1']);
    assert.equal((run(a, { type: 'propose_dates', start: '2027-03-01', end: '2027-03-05' }, 2) as { error: string }).error, 'duplicate_dates');
    let st = a;
    for (let i = 2; i <= 6; i++) st = must(run(st, { type: 'propose_dates', start: `2027-04-0${i}`, end: `2027-04-0${i}` }, 1));
    assert.equal((run(st, { type: 'propose_dates', start: '2027-05-01', end: '2027-05-02' }, 1) as { error: string }).error, 'date_limit');
  });

  ok('bad, past, reversed, too-long and impossible dates are refused', () => {
    const e = (a: DecideAction) => (run(emptyDecide(), a, 1) as { error?: string }).error;
    assert.equal(e({ type: 'propose_dates', start: '2027-02-31', end: '2027-03-02' }), 'invalid_dates');
    assert.equal(e({ type: 'propose_dates', start: '2027-03-05', end: '2027-03-01' }), 'invalid_dates');
    assert.equal(e({ type: 'propose_dates', start: '2026-12-01', end: '2026-12-03' }), 'dates_out_of_range');
    assert.equal(e({ type: 'propose_dates', start: '2027-01-01', end: '2027-04-01' }), 'dates_too_long');
    assert.equal(e({ type: 'propose_dates', start: '2035-01-01', end: '2035-01-02' }), 'dates_out_of_range');
    assert.equal(e({ type: 'propose_dates', start: '<b>', end: '1' } as DecideAction), 'invalid_dates');
    assert.equal(e({ type: 'nope' } as unknown as DecideAction), 'invalid_action');
    assert.equal(e({ type: 'propose_dates', start: '2026-12-17', end: '2026-12-17' }), undefined, 'today is fine');
    assert.equal(e({ type: 'propose_dates', start: '2026-12-16', end: '2026-12-18' }), undefined, 'yesterday in UTC is still today west of UTC');
    assert.equal(e({ type: 'propose_dates', start: '2026-12-15', end: '2026-12-18' }), 'dates_out_of_range');
  });

  ok('reserved option ids are dropped; a full option refuses a new voter instead of silently ignoring them', () => {
    const s = sanitizeDecide({ dates: [{ id: '__proto__', start: '2027-01-01', end: '2027-01-02', by: '1' }, { id: 'constructor', start: '2027-01-03', end: '2027-01-04', by: '1' }] });
    assert.equal(s.dates.length, 0);
    assert.equal((applyDecide(emptyDecide(), { type: 'propose_dates', start: '2027-01-01', end: '2027-01-02' }, 1, { newId: '__proto__', now: NOW }) as { error: string }).error, 'invalid_option_id');
    let st = must(run(emptyDecide(), { type: 'propose_dates', start: '2027-03-01', end: '2027-03-05' }, 0));
    const id = st.dates[0].id;
    st = { ...st, dateVotes: { [id]: Array.from({ length: DECIDE_LIMITS.maxVotersPerOption }, (_, i) => String(i)) } };
    const full = run(st, { type: 'toggle_date', id }, 'late') as { error: string; status: number };
    assert.equal(full.error, 'voter_limit');
    assert.equal(full.status, 409);
    assert.equal(must(run(st, { type: 'toggle_date', id }, '5')).dateVotes[id].length, DECIDE_LIMITS.maxVotersPerOption - 1, 'leaving still works when full');
  });

  ok('availability toggles per member; only the proposer withdraws an option', () => {
    let st = must(run(emptyDecide(), { type: 'propose_dates', start: '2027-03-01', end: '2027-03-05' }, 1));
    const id = st.dates[0].id;
    st = must(run(st, { type: 'toggle_date', id }, 2));
    st = must(run(st, { type: 'toggle_date', id }, 'invite-x'));
    assert.deepEqual(st.dateVotes[id], ['1', '2', 'invite-x']);
    st = must(run(st, { type: 'toggle_date', id }, 2));
    assert.deepEqual(st.dateVotes[id], ['1', 'invite-x']);
    assert.equal((run(st, { type: 'withdraw_dates', id }, 2) as { status: number }).status, 403);
    assert.equal((run(st, { type: 'toggle_date', id: 'missing' }, 2) as { status: number }).status, 404);
    const gone = must(run(st, { type: 'withdraw_dates', id }, 1));
    assert.equal(gone.dates.length, 0);
    assert.deepEqual(gone.dateVotes, {});
  });

  ok('actions never mutate their input', () => {
    const st = must(run(emptyDecide(), { type: 'propose_dates', start: '2027-03-01', end: '2027-03-05' }, 1));
    const frozen = JSON.stringify(st);
    run(st, { type: 'toggle_date', id: st.dates[0].id }, 2);
    run(st, { type: 'set_budget', amount: 500 }, 2);
    assert.equal(JSON.stringify(st), frozen);
  });

  ok('ranking: most available first, then earliest; only current members count', () => {
    let st = emptyDecide();
    st = must(run(st, { type: 'propose_dates', start: '2027-05-10', end: '2027-05-12' }, 1));
    st = must(run(st, { type: 'propose_dates', start: '2027-05-01', end: '2027-05-03' }, 2));
    const [late, early] = st.dates;
    st = must(run(st, { type: 'toggle_date', id: late.id }, 3));
    st = must(run(st, { type: 'toggle_date', id: early.id }, 'gone'));
    const r = rankDates(st, [1, 2, 3]);
    assert.equal(r[0].id, late.id);
    assert.deepEqual(r[0].yes, ['1', '3']);
    assert.deepEqual(r[1].yes, ['2'], 'a departed member no longer counts');
    st = must(run(st, { type: 'toggle_date', id: late.id }, 2));
    assert.equal(rankDates(st, [1, 2, 3])[0].everyone, true);
    assert.equal(datesAwaiting(st, 3), 1);
    assert.equal(datesAwaiting(st, 99), 2);
  });

  ok('per-person budget: whole dollars only; options over it flagged; must-dos totalled', () => {
    assert.equal(must(run(emptyDecide(), { type: 'set_budget', amount: 600 }, 1)).budgetPerPerson, 600);
    for (const bad of [0, -5, 12.5, NaN, 1e9, '600' as unknown as number]) {
      assert.equal((run(emptyDecide(), { type: 'set_budget', amount: bad }, 1) as { error: string }).error, 'invalid_budget');
    }
    assert.equal(must(run({ ...emptyDecide(), budgetPerPerson: 9 }, { type: 'set_budget', amount: null }, 1)).budgetPerPerson, null);
    const spots = [
      { id: 1, cost: 40, tier: 'must' },
      { id: 2, cost: 250, tier: 'maybe' },
      { id: 3, cost: 120, tier: 'must' },
      { id: 4, cost: NaN, tier: 'must' },
    ];
    assert.deepEqual(budgetCheck(spots, 100), { overIds: [2, 3], mustTotal: 160, mustOver: true });
    assert.deepEqual(budgetCheck(spots, null), { overIds: [], mustTotal: 160, mustOver: false });
    const seeded = budgetCheck(tripSpots.map((s, i) => ({ id: i + 1, cost: s.cost, tier: 'must' })), 1_000_000);
    assert.equal(seeded.overIds.length, 0);
  });

  ok('vote-by: future or today only; reminders count whole days', () => {
    assert.equal((run(emptyDecide(), { type: 'set_vote_by', date: '2026-12-15' }, 1) as { error: string }).error, 'deadline_out_of_range');
    assert.equal(must(run(emptyDecide(), { type: 'set_vote_by', date: '2026-12-16' }, 1)).voteBy, '2026-12-16', 'one day of time-zone slack');
    assert.equal((run(emptyDecide(), { type: 'set_vote_by', date: 'soon' }, 1) as { error: string }).error, 'invalid_deadline');
    assert.equal(must(run(emptyDecide(), { type: 'set_vote_by', date: '2026-12-20' }, 1)).voteBy, '2026-12-20');
    assert.deepEqual(voteByState('2026-12-17', NOW), { daysLeft: 0, closed: false, label: 'Voting closes today' });
    assert.equal(voteByState('2026-12-18', NOW)?.label, 'Voting closes tomorrow');
    assert.equal(voteByState('2026-12-20', NOW)?.label, 'Voting closes in 3 days');
    assert.equal(voteByState('2026-12-01', NOW)?.closed, true);
    assert.equal(voteByState(null, NOW), null);
    assert.equal(voteByState('2026-12-17', NOW, '2026-12-16')?.label, 'Voting closes tomorrow', "the member's own calendar day wins");
  });

  ok('sanitize salvages valid parts of damaged state and never throws', () => {
    const s = sanitizeDecide({
      dates: [
        { id: 'a', start: '2027-01-01', end: '2027-01-03', by: 1 },
        { id: 'a', start: '2027-02-01', end: '2027-02-03', by: 1 },
        { id: 'bad id!', start: '2027-01-01', end: '2027-01-03' },
        { id: 'b', start: '2027-01-05', end: '2027-01-01' },
        null,
      ],
      dateVotes: { a: [1, '1', 2, {}], ghost: [1] },
      budgetPerPerson: 12.5,
      voteBy: '2027-13-01',
    });
    assert.deepEqual(s, { dates: [{ id: 'a', start: '2027-01-01', end: '2027-01-03', by: '1' }], dateVotes: { a: ['1', '2'] }, budgetPerPerson: null, voteBy: null });
    for (const g of [null, 1, 'x', [], { dates: 'no' }]) assert.deepEqual(sanitizeDecide(g), emptyDecide());
    assert.ok(Number.isNaN(dayMs('2026-02-29')) && Number.isFinite(dayMs('2028-02-29')));
  });

  ok('labels read naturally', () => {
    assert.equal(rangeLabel('2027-09-01', '2027-09-05'), 'Sep 1 – 5');
    assert.equal(rangeLabel('2027-08-30', '2027-09-02'), 'Aug 30 – Sep 2');
    assert.equal(rangeLabel('2026-12-30', '2027-01-02'), 'Dec 30, 2026 – Jan 2, 2027');
    assert.equal(rangeLabel('2027-09-01', '2027-09-01'), 'Sep 1');
  });
}

console.log(`\n${checks} checks passed.\n`);
